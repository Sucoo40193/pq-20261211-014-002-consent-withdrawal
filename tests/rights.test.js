import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {artKey} from '../archives/art.js';
import {api, directory, submission} from './helpers.js';

async function rightsPost(origin, path, body, key) {
  const response = await fetch(origin + path, {
    method: 'POST',
    headers: {'content-type': 'application/json', 'x-edit': key},
    body: JSON.stringify(body),
  });
  return {status: response.status, data: await response.json()};
}

test('withdrawing only the image turns a signed image card into a labelled text card everywhere', async t => {
  const {origin, get, getJson} = await api(t);
  const key = artKey('north-gate');
  const before = await get(`/api/art/${key}/tile.png`);
  assert.equal(before.status, 200);
  const etag = before.headers.get('etag');

  const done = await rightsPost(origin, '/api/rights/withdraw-image', {id: 'north-gate'}, 'rights-image-0001');
  assert.equal(done.status, 201);
  assert.equal(done.data.rights.imageRevoked, true);
  assert.equal(done.data.rights.withdrawn, false);

  // 同一办理编号复用原结果，不重复落库
  const replay = await rightsPost(origin, '/api/rights/withdraw-image', {id: 'north-gate'}, 'rights-image-0001');
  assert.equal(replay.status, 200);
  assert.equal(replay.data.replay, true);
  assert.deepEqual(replay.data.rights, done.data.rights);
  const clash = await rightsPost(origin, '/api/rights/withdraw-all', {id: 'north-gate'}, 'rights-image-0001');
  assert.equal(clash.status, 409);
  assert.equal(clash.data.code, 'duplicate_request');

  const section = await getJson('/api/volumes/1/stands');
  const card = section.data.cards.find(item => item.id === 'north-gate');
  assert.equal(card.mode, 'text');
  assert.equal(card.tile, null);
  assert.match(card.notice, /撤图/);
  assert.equal(Object.hasOwn(card, 'story'), false);

  const detail = await getJson('/api/volumes/1/stands/north-gate');
  assert.equal(detail.status, 200);
  assert.match(detail.data.story, /把比分带到门口/);
  assert.equal(detail.data.artwork, null);
  assert.equal(detail.data.nickname, '木铃');
  assert.match(detail.data.notice, /撤图/);

  for (const quality of ['tile', 'detail']) {
    const missing = await getJson(`/api/art/${key}/${quality}.png`);
    assert.equal(missing.status, 404);
    assert.equal(missing.data.code, 'image_hidden');
    const conditional = await get(`/api/art/${key}/${quality}.png`, {'if-none-match': etag});
    assert.equal(conditional.status, 404, '匹配的 If-None-Match 也不得得到 304');
  }

  const index = await getJson('/api/index/1?section=stands');
  assert.deepEqual(index.data.tally, {all: 1, text: 1, image: 0});
  assert.equal(index.data.rows[0].mode, 'text');

  const printed = await get('/api/volumes/1.txt');
  const text = Buffer.from(await printed.arrayBuffer()).toString('utf8');
  assert.match(text, /北门的报分声 · 木铃/);
  assert.match(text, /展签形式 · 文字/);
  assert.match(text, /撤图说明/);
  assert.equal((text.match(/北门[\s\S]*?展签形式 · 文字/) || []).length, 1);
});

test('anonymizing the public byline replaces it in every reading surface while keeping the image right', async t => {
  const {origin, get, getJson} = await api(t);
  const done = await rightsPost(origin, '/api/rights', {id: 'north-gate', change: 'anonymize', alias: '看台匿名者'},
    'rights-anon-0001');
  assert.equal(done.status, 201, JSON.stringify(done.data));
  assert.equal(done.data.rights.anonymous, true);
  assert.equal(done.data.rights.alias, '看台匿名者');

  const section = await getJson('/api/volumes/1/stands');
  assert.equal(section.data.cards[0].nickname, '看台匿名者');
  assert.equal(section.data.cards[0].mode, 'image');
  assert.ok(section.data.cards[0].tile.endsWith('/tile.png'));

  const detail = await getJson('/api/volumes/1/stands/north-gate');
  assert.equal(detail.data.nickname, '看台匿名者');
  assert.match(detail.data.artwork, /detail\.png$/u);

  assert.equal((await getJson('/api/index/1?q=' + encodeURIComponent('木铃'))).data.rows.length, 0);
  const found = await getJson('/api/index/1?q=' + encodeURIComponent('看台匿名'));
  assert.deepEqual(found.data.rows.map(row => row.id), ['north-gate']);

  const printedResponse = await get('/api/volumes/1.txt');
  const printed = Buffer.from(await printedResponse.arrayBuffer()).toString('utf8');
  assert.match(printed, /北门的报分声 · 看台匿名者/);
  assert.doesNotMatch(printed, /木铃/u);

  // 不提供代称时使用含“匿名”的默认代称
  const fallback = await rightsPost(origin, '/api/rights/anonymize', {id: 'rounds'}, 'rights-anon-rounds');
  assert.equal(fallback.status, 201);
  const loopCard = await getJson('/api/volumes/1/loop/rounds');
  assert.match(loopCard.data.nickname, /匿名/);
  assert.ok(loopCard.data.artwork);
});

test('full withdrawal keeps the historical section and issue order with a private-free placeholder', async t => {
  const {origin, get, getJson} = await api(t);
  const done = await rightsPost(origin, '/api/draft/rights', {id: 'dusk', action: 'withdraw-all'},
    'rights-all-dusk-01');
  assert.equal(done.status, 201, JSON.stringify(done.data));
  assert.equal(done.data.rights.withdrawn, true);

  const lights = await getJson('/api/volumes/1/lights');
  assert.equal(lights.status, 200);
  assert.equal(lights.data.cards.length, 1, '唯一卡片撤展后展段仍保留展位');
  const placeholder = lights.data.cards[0];
  assert.equal(placeholder.mode, 'withdrawn');
  assert.equal(placeholder.withdrawn, true);
  assert.equal(placeholder.title, null);
  assert.equal(placeholder.nickname, null);
  assert.equal(placeholder.tile, null);
  assert.match(placeholder.notice, /撤展/);

  const detail = await getJson('/api/volumes/1/lights/dusk');
  assert.equal(detail.status, 200);
  assert.equal(detail.data.mode, 'withdrawn');
  assert.equal(detail.data.story, null);
  assert.equal(detail.data.artwork, null);
  assert.match(detail.data.notice, /撤展说明/);

  const key = artKey('dusk');
  const art = await get(`/api/art/${key}/tile.png`, {'if-none-match': '"stale"'});
  assert.equal(art.status, 404);

  const index = await getJson('/api/index/1?section=lights');
  assert.equal(index.data.rows.length, 0);
  assert.deepEqual(index.data.tally, {all: 0, text: 0, image: 0, withdrawn: 1});

  const printedResponse = await get('/api/volumes/1.txt');
  const text = Buffer.from(await printedResponse.arrayBuffer()).toString('utf8');
  assert.match(text, /撤展占位/);
  assert.match(text, /撤展说明/);
  assert.doesNotMatch(text, /排队投明信片的时候天色暗了/u);
  assert.doesNotMatch(text, /白砚/u);

  const volumes = await getJson('/api/volumes');
  assert.deepEqual(volumes.data.map(v => v.version), [1]);
  assert.deepEqual(volumes.data[0].sections.map(s => [s.id, s.count]), [
    ['stands', 1], ['loop', 1], ['lights', 1],
  ]);
  assert.equal((await getJson('/api/volumes/1')).status, 200);
});

test('rights operations require a numbered key and validate card, kind and alias', async t => {
  const {origin} = await api(t);
  const noKey = await fetch(origin + '/api/rights', {
    method: 'POST', headers: {'content-type': 'application/json'},
    body: JSON.stringify({id: 'chalk', change: 'anonymize'}),
  });
  assert.equal(noKey.status, 400);
  assert.equal((await noKey.json()).code, 'missing_key');

  const badKind = await rightsPost(origin, '/api/rights/bogus-change', {id: 'chalk'}, 'rights-bad-kind-01');
  assert.equal(badKind.status, 422);
  assert.equal(badKind.data.code, 'bad_rights_change');

  const missingCard = await rightsPost(origin, '/api/rights/anonymize', {id: 'ghost-card'}, 'rights-bad-card-01');
  assert.equal(missingCard.status, 404);
  assert.equal(missingCard.data.code, 'missing_card');

  const longAlias = await rightsPost(origin, '/api/rights/anonymize', {id: 'chalk', alias: '匿'.repeat(25)},
    'rights-bad-alias-01');
  assert.equal(longAlias.status, 422);

  const list = await (await fetch(origin + '/api/rights')).json();
  assert.ok(list.items.length >= 10);
  const north = list.items.find(item => item.id === 'north-gate');
  assert.equal(north.consent, 'image');
  assert.ok(north.exhibited.some(place => place.version === 1 && place.section === 'stands' && place.mode === 'image'));
  const chalk = list.items.find(item => item.id === 'chalk');
  assert.equal(chalk.rights.withdrawn, false);
  assert.deepEqual(chalk.exhibited, []);
});

test('revoked staged booths keep proof and comparison readable but block publication until rearranged', async t => {
  const {origin, post, getJson} = await api(t);
  await rightsPost(origin, '/api/rights/withdraw-image', {id: 'north-gate'}, 'rights-draft-image-01');
  await rightsPost(origin, '/api/rights/withdraw-all', {id: 'dusk'}, 'rights-draft-all-0001');

  const readiness = await getJson('/api/proof');
  assert.equal(readiness.data.ready, false);
  const stands = readiness.data.sections.find(s => s.id === 'stands');
  const lights = readiness.data.sections.find(s => s.id === 'lights');
  assert.equal(stands.state, 'blocked');
  assert.equal(stands.issues[0].reason, 'image_rights_withdrawn');
  assert.match(stands.issues[0].fix, /文字/);
  assert.equal(lights.state, 'blocked');
  assert.equal(lights.issues[0].reason, 'card_withdrawn');
  assert.match(lights.issues[0].fix, /移出/);

  // 单段比较必须正常返回，并逐行指出问题展位，而不是 409 中断
  const compare = await getJson('/api/proof/stands');
  assert.equal(compare.status, 200);
  const row = compare.data.draft.find(item => item.id === 'north-gate');
  assert.equal(row.blocked, true);
  assert.equal(row.issue.code, 'image_rights_withdrawn');
  assert.equal(compare.data.blockedCount, 1);

  // 工作稿仍停在 revision 0（权益办理不改版次），先由另一窗口调整 loop 产生 revision 1
  const loopEdit = await post('layout', {revision: 0, area: 'loop',
    picks: [{id: 'rounds', mode: 'image'}, {id: 'bench', mode: 'text'}]}, 'concurrent-loop-edit-01');
  assert.equal(loopEdit.status, 201);

  const blocked = await post('publish', {revision: 1, name: '带撤权卡的新刊'}, 'publish-must-block-01');
  assert.equal(blocked.status, 409);
  assert.equal(blocked.content.code, 'permission');
  assert.equal(blocked.content.details.area, 'stands');
  assert.equal(blocked.content.details.reason, 'image_rights_withdrawn');
  assert.equal((await getJson('/api/volumes')).data.length, 1);

  // 合规整改：stands 改纯文字（rev 1->2），lights 用 ribbon 替换撤展卡（rev 2->3）
  const fixStands = await post('layout', {revision: 1, area: 'stands',
    picks: [{id: 'north-gate', mode: 'text'}]}, 'fix-stands-text-001');
  assert.equal(fixStands.status, 201);
  const blockedLights = await post('publish', {revision: 2, name: '仍含撤展卡'}, 'publish-must-block-02');
  assert.equal(blockedLights.status, 409);
  assert.equal(blockedLights.content.details.area, 'lights');
  assert.equal(blockedLights.content.details.reason, 'card_withdrawn');
  const fixLights = await post('layout', {revision: 2, area: 'lights',
    picks: [{id: 'ribbon', mode: 'text'}]}, 'fix-lights-ribbon-01');
  assert.equal(fixLights.status, 201);
  assert.equal((await getJson('/api/proof')).data.ready, true);

  const published = await post('publish', {revision: 3, name: '整改后新刊'}, 'publish-compliant-001');
  assert.equal(published.status, 201, JSON.stringify(published.content));
  assert.equal(published.content.volume.version, 2);
  const v2Stands = await getJson('/api/volumes/2/stands');
  assert.equal(v2Stands.data.cards[0].mode, 'text');
  assert.equal(v2Stands.data.cards[0].tile, null);
  const v1Lights = await getJson('/api/volumes/1/lights');
  assert.equal(v1Lights.data.cards[0].mode, 'withdrawn');
});

test('rights decisions and operation receipts survive reopening the SQLite ledger', async t => {
  const file = join(await directory(t), 'rights.sqlite');
  const {editions} = await import('../wall/editions.js');
  const first = editions(file);
  try {
    const out = first.rightsChange('withdraw-image', 'persist-rights-key-1', {id: 'steps'});
    assert.equal(out.replay, false);
    assert.equal(first.artwork(artKey('steps')), false); // steps 尚未刊出，本来也不可取
  } finally {
    first.close();
  }
  const reopened = editions(file);
  t.after(() => reopened.close());
  const replay = reopened.rightsChange('withdraw-image', 'persist-rights-key-1', {id: 'steps'});
  assert.equal(replay.replay, true);
  assert.equal(replay.rights.imageRevoked, true);
  const list = reopened.rightsList();
  assert.equal(list.items.find(item => item.id === 'steps').rights.imageRevoked, true);
});

test('rights operations accept the draft-channel alias and ledger commit entry', async t => {
  const {origin, ledger} = await api(t);
  const viaDraftPath = await rightsPost(origin, '/api/draft/rights/withdraw-image', {id: 'steps'},
    'compat-draft-path-key-1');
  assert.equal(viaDraftPath.status, 201);
  assert.equal(viaDraftPath.data.rights.imageRevoked, true);

  const viaCommit = ledger.commit('rights', 'compat-ledger-commit-key-1',
    {id: 'stride', change: 'anonymize', alias: '跑道匿名'});
  assert.equal(viaCommit.replay, false);
  assert.equal(viaCommit.rights.anonymous, true);
  const detail = await (await fetch(origin + '/api/rights/stride')).json();
  assert.equal(detail.rights.alias, '跑道匿名');

  const viaTopAlias = await rightsPost(origin, '/api/rights-change',
    {id: 'bench', type: 'withdraw-all'}, 'compat-top-alias-key-01');
  assert.equal(viaTopAlias.status, 201);
  assert.equal(viaTopAlias.data.rights.withdrawn, true);
});

test('a contributed letter can be anonymized and fully withdrawn like sample cards', async t => {
  const {origin, post, getJson} = await api(t);
  const entered = await post('contribute', submission({title: '廊下风铃旧事', nickname: '白羽', consent: 'text'}));
  assert.equal(entered.status, 201);
  const letter = entered.content.letter;
  await post('layout', {revision: 1, area: 'stands', picks: [{id: letter, mode: 'text'}, {id: 'chalk', mode: 'text'}]});
  await post('publish', {revision: 2, name: '来信专刊'});
  const before = await getJson('/api/volumes/2/stands/' + letter);
  assert.match(before.data.story, /秋风|风铃/u);

  await rightsPost(origin, '/api/rights/anonymize', {id: letter, alias: '廊下匿名观众'}, 'letter-anon-key-01');
  const afterAnon = await getJson('/api/volumes/2/stands/' + letter);
  assert.equal(afterAnon.data.nickname, '廊下匿名观众');

  await rightsPost(origin, '/api/rights/withdraw-all', {id: letter}, 'letter-withdraw-key-01');
  const section = await getJson('/api/volumes/2/stands');
  const row = section.data.cards.find(item => item.id === letter);
  assert.equal(row.mode, 'withdrawn');
  assert.match(row.notice, /撤展/);
  const detail = await getJson('/api/volumes/2/stands/' + letter);
  assert.equal(detail.data.story, null);
  const index = await getJson('/api/index/2?q=' + encodeURIComponent('风铃'));
  assert.equal(index.data.rows.some(row => row.id === letter), false);
});
