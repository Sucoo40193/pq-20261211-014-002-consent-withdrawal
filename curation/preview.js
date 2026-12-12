import {areas, publishedCard} from '../archives/collection.js';
import {canDisplay, known} from './rules.js';
import {describeIssue, presentCard} from './rights.js';

function position(sequence) {
  return new Map(sequence.map((entry, i) => [entry.id, {...entry, order: i + 1}]));
}

export function contrast(state, published, posts, id, rights = new Map()) {
  const section = known(id);
  const previous = published.sections.find(item => item.id === id);
  const before = position(previous.cards);
  const next = position(state.slots[id]);
  const draftRows = [...next.values()].map(pick => {
    const post = posts.get(pick.id);
    const original = before.get(pick.id);
    // 权益撤权后这里不再抛错中断核对，而是在行上标注需要改排或移出。
    const allowed = canDisplay(post, pick.mode);
    const issue = allowed ? null : describeIssue(pick, rights.get(pick.id), post);
    const {story, artwork, ...row} = publishedCard(post ?? {id: pick.id, title: pick.id,
      story: '', nickname: pick.id, consent: 'none', artwork: null}, pick.mode);
    const change = !original ? 'added' : original.mode !== pick.mode ? 'format' :
      original.order === pick.order ? 'same' : 'moved';
    return {...row, change, order: pick.order, was: original?.order ?? null, before: original?.mode ?? null,
      blocked: !allowed, issue};
  });
  const dropped = [...before.values()].filter(old => !next.has(old.id)).map(({id, title, order}) => ({id, title, order}));
  const issues = draftRows.filter(row => row.blocked).map(row => ({
    id: row.id, title: row.title, order: row.order, mode: row.mode, ...row.issue,
  }));
  return {id, area: section.title, capacity: section.limit, before: published.version, revision: state.revision,
    draft: draftRows, dropped, issues, blockedCount: issues.length};
}

export function readiness(state, posts, rights = new Map()) {
  const all = [];
  for (const section of areas) {
    const current = state.slots[section.id];
    const issues = [];
    current.forEach((pick, index) => {
      const post = posts.get(pick.id);
      if (!canDisplay(post, pick.mode)) {
        issues.push({id: pick.id, order: index + 1, mode: pick.mode,
          title: post?.title ?? pick.id, ...describeIssue(pick, rights.get(pick.id), post)});
      }
    });
    const access = current.map(entry => canDisplay(posts.get(entry.id), entry.mode));
    all.push({
      id: section.id,
      count: current.length,
      limit: section.limit,
      staged: current.map(pick => pick.id),
      state: !current.length ? 'empty' : issues.length ? 'blocked' : 'ready',
      issues,
    });
  }
  return {revision: state.revision, sections: all, ready: all.every(section => section.state === 'ready')};
}

export function proof(record, rights = new Map()) {
  const lines = [record.name, '展刊 ' + record.version, '来源工作稿 ' + record.from, '签发 ' + record.at];
  for (const area of record.sections) {
    lines.push('', area.title + ' · ' + area.era, area.line);
    for (const [index, stored] of area.cards.entries()) {
      const card = presentCard(stored, rights);
      if (card.mode === 'withdrawn') {
        lines.push((index + 1) + '. （撤展占位 · ' + card.id + '）', card.notice);
        continue;
      }
      lines.push((index + 1) + '. ' + card.title + ' · ' + card.nickname,
        card.story ?? '', card.mode === 'image' ? '展签形式 · 图文' : '展签形式 · 文字');
      if (card.imageWithdrawn && card.notice) lines.push(card.notice);
    }
  }
  return lines.join('\n') + '\n';
}
