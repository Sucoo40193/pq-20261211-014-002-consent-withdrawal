import {DatabaseSync} from 'node:sqlite';
import {examples, areas, abstract} from '../archives/collection.js';
import {artKey} from '../archives/art.js';
import {collect} from '../curation/contribute.js';
import {listIntake, inspectIntake} from '../curation/register.js';
import {contrast, readiness} from '../curation/preview.js';
import {arrange, known, release, listOf, requireRule, canFetchArtwork} from '../curation/rules.js';
import {
  KIND_ANONYMOUS, KIND_IMAGE, KIND_WITHDRAW_ALL, aliasOf, assertOperationKey,
  cardIdOf, effectivePosts, rightsFromRow, rightsSnapshot, requireRightsKind,
} from '../curation/rights.js';

const decode = row => row === undefined ? null : JSON.parse(row.value);
const setup = Object.fromEntries(areas.map(section => [section.id, []]));
const first = {revision: 0, slots: setup};
const examplesById = new Map(examples.map(item => [item.id, {...item, artwork: artKey(item.id)}]));

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
}

export function editions(path, clock = () => new Date()) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=2000;
    CREATE TABLE IF NOT EXISTS staging (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS issue (version INTEGER PRIMARY KEY, revision INTEGER UNIQUE NOT NULL, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS letters (id TEXT PRIMARY KEY, area TEXT NOT NULL, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS operations (key TEXT PRIMARY KEY, input TEXT NOT NULL, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS rights_state (
      id TEXT PRIMARY KEY,
      image_off INTEGER NOT NULL DEFAULT 0,
      anonymous INTEGER NOT NULL DEFAULT 0,
      alias TEXT,
      withdrawn INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
  `);
  const staging = db.prepare('SELECT value FROM staging WHERE id=1');
  const stage = db.prepare('INSERT INTO staging VALUES (1,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value');
  const current = db.prepare('SELECT value FROM issue ORDER BY version DESC LIMIT 1');
  const selected = db.prepare('SELECT value FROM issue WHERE version=?');
  const issues = db.prepare('SELECT value FROM issue ORDER BY version DESC');
  const insert = db.prepare('INSERT INTO issue VALUES (?,?,?)');
  const received = db.prepare('SELECT input,value FROM operations WHERE key=?');
  const save = db.prepare('INSERT INTO operations VALUES (?,?,?)');

  const receivedLetters = db.prepare('SELECT value FROM letters ORDER BY rowid');
  const receive = db.prepare('INSERT INTO letters VALUES (?,?,?)');
  const rightsRows = db.prepare('SELECT * FROM rights_state');
  const rightsRow = db.prepare('SELECT * FROM rights_state WHERE id=?');
  const upsertRight = db.prepare(`INSERT INTO rights_state
      (id, image_off, anonymous, alias, withdrawn, updated_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET image_off=excluded.image_off, anonymous=excluded.anonymous,
      alias=excluded.alias, withdrawn=excluded.withdrawn, updated_at=excluded.updated_at`);
  function allPosts() {
    const all = new Map(examplesById);
    for (const row of receivedLetters.all()) {
      const letter = decode(row);
      all.set(letter.id, letter);
    }
    return all;
  }

  function bootstrap() {
    const state = {
      revision: 0,
      slots: {stands: [{id: 'north-gate', mode: 'image'}], loop: [{id: 'rounds', mode: 'image'}],
        lights: [{id: 'dusk', mode: 'image'}]},
    };
    const seed = release(state, examplesById, '初刊 · 走进体育场', 1, '2026-12-11T00:00:00.000Z');
    insert.run(1, seed.from, JSON.stringify(seed));
    stage.run(JSON.stringify(state));
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!current.get()) bootstrap();
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    db.close();
    throw error;
  }

  function loadRights() {
    const map = new Map();
    for (const row of rightsRows.all()) map.set(row.id, rightsFromRow(row));
    return map;
  }

  function rightsObject(rights = loadRights()) {
    return Object.fromEntries([...rights.values()].map(state => [state.id, rightsSnapshot(state)]));
  }

  function draft() {
    const state = decode(staging.get()) ?? first;
    const published = decode(current.get());
    const rights = loadRights();
    const posts = effectivePosts(allPosts(), rights);
    return {...state, latest: listOf(published), areas, rights: rightsObject(rights),
      check: readiness(state, posts, rights)};
  }

  function catalogue(id) {
    known(id);
    const state = draft();
    const rights = loadRights();
    const items = [...effectivePosts(allPosts(), rights).values()]
      .filter(item => item.area === id)
      .map(post => ({...abstract(post), rights: rights.get(post.id) ? rightsSnapshot(rights.get(post.id)) : null}));
    return {id, entries: items, picks: state.slots[id], revision: state.revision};
  }

  function volume(version) {
    const published = decode(version === null ? current.get() : selected.get(version));
    requireRule(published, 'missing_volume', '没有这个展刊', 404);
    return published;
  }

  function bibliography() {
    return issues.all().map(row => listOf(decode(row)));
  }

  function rightsPlacements(id) {
    const placements = [];
    for (const row of issues.all()) {
      const record = decode(row);
      for (const section of record.sections) {
        const hit = section.cards.find(card => card.id === id);
        if (hit) placements.push({version: record.version, section: section.id, sectionName: section.title, mode: hit.mode});
      }
    }
    return placements;
  }

  function rightsList() {
    const rights = loadRights();
    return {items: allPosts().values().toArray().map(post => ({
      id: post.id, area: post.area, areaName: areas.find(item => item.id === post.area)?.title ?? post.area,
      title: post.title, nickname: post.nickname, consent: post.consent,
      hasArtwork: Boolean(post.artwork), receivedAt: post.receivedAt ?? null,
      rights: rights.get(post.id) ? rightsSnapshot(rights.get(post.id)) : rightsSnapshot(emptyRightState(post.id)),
      exhibited: rightsPlacements(post.id),
    }))};
  }

  function rightsDetail(id) {
    const post = allPosts().get(id);
    requireRule(post, 'missing_card', '找不到这张明信片', 404);
    const state = rightsRow.get(id);
    return {id, area: post.area, areaName: areas.find(item => item.id === post.area)?.title ?? post.area,
      title: post.title, nickname: post.nickname, consent: post.consent, hasArtwork: Boolean(post.artwork),
      rights: state ? rightsSnapshot(rightsFromRow(state)) : rightsSnapshot(emptyRightState(id)),
      exhibited: rightsPlacements(id)};
  }

  function artwork(key) {
    const rights = loadRights();
    return issues.all().some(row => canFetchArtwork(decode(row), key, rights));
  }

  function rightsChange(kindValue, key, input) {
    assertOperationKey(key);
    const kind = requireRightsKind(kindValue ?? input?.change ?? input?.kind ?? input?.type ?? input?.action);
    requireRule(input && typeof input === 'object' && !Array.isArray(input), 'bad_json', '请提交权益变更对象', 400);
    const id = cardIdOf(input);
    let alias = null;
    if (kind === KIND_ANONYMOUS) alias = aliasOf(input);
    const normalizedInput = {id, ...(kind === KIND_ANONYMOUS ? {alias} : {})};
    const canonicalInput = JSON.stringify(canonical({action: 'rights:' + kind, input: normalizedInput}));
    db.exec('BEGIN IMMEDIATE');
    try {
      const already = received.get(key);
      if (already) {
        requireRule(already.input === canonicalInput, 'duplicate_request', '原编号已用于不同内容');
        db.exec('COMMIT');
        return {...decode(already), replay: true};
      }
      const posts = allPosts();
      requireRule(posts.has(id), 'missing_card', '找不到这张明信片，无法办理权益变更', 404);
      const rights = loadRights();
      const before = rights.get(id) ?? {...emptyRightState(id), at: null};
      const next = {...before};
      const at = clock().toISOString();
      if (kind === KIND_IMAGE) next.imageOff = true;
      if (kind === KIND_ANONYMOUS) {
        next.anonymous = true;
        next.alias = alias;
      }
      if (kind === KIND_WITHDRAW_ALL) next.withdrawn = true;
      next.at = at;
      upsertRight.run(next.id, next.imageOff ? 1 : 0, next.anonymous ? 1 : 0,
        next.alias, next.withdrawn ? 1 : 0, next.at);
      const output = {kind, rights: rightsSnapshot(next), volume: null};
      save.run(key, canonicalInput, JSON.stringify(output));
      db.exec('COMMIT');
      return {...output, replay: false};
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function commit(action, key, input) {
    // 权益变更与排版/收信/签发共用幂等办理编号通道，但不依赖工作稿版次。
    if (action === 'rights') {
      const kind = input?.change ?? input?.kind ?? input?.type ?? input?.action ?? input?.op;
      return rightsChange(kind, key, input);
    }
    requireRule(typeof key === 'string' && /^[\w-]{8,80}$/u.test(key), 'missing_key', '需要办理编号', 400);
    requireRule(Number.isSafeInteger(input.revision), 'bad_revision', '缺少工作稿版次', 400);
    const canonicalInput = JSON.stringify(canonical({action, input}));
    db.exec('BEGIN IMMEDIATE');
    try {
      const already = received.get(key);
      if (already) {
        requireRule(already.input === canonicalInput, 'duplicate_request', '原编号已用于不同内容');
        db.exec('COMMIT');
        return {...decode(already), replay: true};
      }
      const state = decode(staging.get()) ?? first;
      requireRule(state.revision === input.revision, 'stale_draft', '工作稿已改变，请刷新', 409,
        {revision: state.revision});
      let next = state;
      let offered = null;
      let letter = null;
      const rights = loadRights();
      const posts = effectivePosts(allPosts(), rights);
      if (action === 'layout') {
        next = arrange(state, posts, input.area, input.picks);
        stage.run(JSON.stringify(next));
      } else if (action === 'contribute') {
        letter = collect(input, clock().toISOString());
        receive.run(letter.id, letter.area, JSON.stringify(letter));
        next = {...state, revision: state.revision + 1};
        stage.run(JSON.stringify(next));
      } else {
        requireRule(action === 'publish', 'unknown_action', '未知办理入口', 404);
        const past = decode(current.get());
        requireRule(past.from !== state.revision, 'already_published', '这个工作版已经签发');
        offered = release(state, posts, input.name, past.version + 1, clock().toISOString(), rights);
        insert.run(offered.version, offered.from, JSON.stringify(offered));
      }
      const output = {revision: next.revision, volume: offered ? listOf(offered) : null, letter: letter?.id ?? null};
      save.run(key, canonicalInput, JSON.stringify(output));
      db.exec('COMMIT');
      return {...output, replay: false};
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function proof(section) {
    const current = draft();
    const rights = loadRights();
    const posts = effectivePosts(allPosts(), rights);
    return section
      ? contrast(current, volume(current.latest.version), posts, section, rights)
      : readiness(current, posts, rights);
  }

  return {draft, catalogue, volume, bibliography, artwork, proof, commit, rightsChange, changeRights: rightsChange,
    rightsList, rightsDetail, rightsMap: loadRights,
    intake: query => listIntake(allPosts(), draft(), query),
    letter: (area, key) => inspectIntake(allPosts(), draft(), area, key),
    close: () => db.close()};
}

function emptyRightState(id) {
  return {id, imageOff: false, anonymous: false, alias: null, withdrawn: false, at: null};
}
