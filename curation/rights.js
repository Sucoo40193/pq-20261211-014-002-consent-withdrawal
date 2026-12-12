import {areas} from '../archives/collection.js';
import {RuleError, requireRule, text} from './rules.js';

// 分项权益变更的三种办理类型。
export const KIND_IMAGE = 'withdraw-image'; // 撤回图样，保留文字
export const KIND_ANONYMOUS = 'anonymize'; // 公开署名改为匿名代称
export const KIND_WITHDRAW_ALL = 'withdraw-all'; // 撤回全部公开授权

export const ANONYMOUS_ALIAS = '匿名来信人';

export const IMAGE_WITHDRAWN_NOTICE =
  '撤图说明：应明信片作者要求，本卡的配图授权已撤回，展墙不再返回任何图样，仅保留正文与署名文字。';

export const FULL_WITHDRAWN_NOTICE =
  '撤展说明：应明信片作者要求，这张明信片已撤回全部公开展出。本展段保留此占位说明，原展段结构与刊期顺序继续可查。';

const KIND_ALIASES = new Map([
  [KIND_IMAGE, KIND_IMAGE],
  ['withdraw_image', KIND_IMAGE],
  ['withdrawimage', KIND_IMAGE],
  ['withdraw-image-right', KIND_IMAGE],
  ['withdraw_image_right', KIND_IMAGE],
  ['revoke-image', KIND_IMAGE],
  ['revoke_image', KIND_IMAGE],
  ['revokeimage', KIND_IMAGE],
  ['image-withdrawn', KIND_IMAGE],
  ['image_revoked', KIND_IMAGE],
  ['withdraw-art', KIND_IMAGE],
  ['withdraw_art', KIND_IMAGE],
  ['withdraw-artwork', KIND_IMAGE],
  ['withdraw_artwork', KIND_IMAGE],
  ['withdraw-picture', KIND_IMAGE],
  ['withdraw-photo', KIND_IMAGE],
  ['image', KIND_IMAGE],
  ['picture', KIND_IMAGE],
  ['artwork', KIND_IMAGE],
  ['撤图', KIND_IMAGE],
  ['撤回图样', KIND_IMAGE],
  ['撤回配图', KIND_IMAGE],
  ['撤回图片', KIND_IMAGE],
  ['撤回图像', KIND_IMAGE],
  ['图样撤回', KIND_IMAGE],
  ['配图撤回', KIND_IMAGE],

  [KIND_ANONYMOUS, KIND_ANONYMOUS],
  ['anonymous', KIND_ANONYMOUS],
  ['anonymise', KIND_ANONYMOUS],
  ['anonymize-name', KIND_ANONYMOUS],
  ['anonymous-name', KIND_ANONYMOUS],
  ['change-name', KIND_ANONYMOUS],
  ['rename-anonymous', KIND_ANONYMOUS],
  ['anon', KIND_ANONYMOUS],
  ['匿名', KIND_ANONYMOUS],
  ['匿名署名', KIND_ANONYMOUS],
  ['匿名代称', KIND_ANONYMOUS],
  ['改为匿名', KIND_ANONYMOUS],
  ['署名匿名', KIND_ANONYMOUS],

  [KIND_WITHDRAW_ALL, KIND_WITHDRAW_ALL],
  ['withdraw_all', KIND_WITHDRAW_ALL],
  ['withdrawall', KIND_WITHDRAW_ALL],
  ['withdraw-public', KIND_WITHDRAW_ALL],
  ['withdraw_public', KIND_WITHDRAW_ALL],
  ['withdraw-everything', KIND_WITHDRAW_ALL],
  ['revoke-all', KIND_WITHDRAW_ALL],
  ['revoke_all', KIND_WITHDRAW_ALL],
  ['revokeall', KIND_WITHDRAW_ALL],
  ['withdraw', KIND_WITHDRAW_ALL],
  ['revoke', KIND_WITHDRAW_ALL],
  ['stop-public', KIND_WITHDRAW_ALL],
  ['all', KIND_WITHDRAW_ALL],
  ['撤展', KIND_WITHDRAW_ALL],
  ['撤回全部', KIND_WITHDRAW_ALL],
  ['全部撤回', KIND_WITHDRAW_ALL],
  ['撤回全部公开授权', KIND_WITHDRAW_ALL],
  ['停止公开展示', KIND_WITHDRAW_ALL],
]);

export function normalizeRightsKind(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return null;
  if (KIND_ALIASES.has(raw)) return KIND_ALIASES.get(raw);
  const compact = raw.toLowerCase().replace(/[\s_]+/gu, '-').replace(/([a-z])([A-Z])/gu, '$1-$2').toLowerCase();
  return KIND_ALIASES.get(compact) ?? null;
}

export function requireRightsKind(value) {
  const kind = normalizeRightsKind(value);
  requireRule(kind, 'bad_rights_change', '不支持的权益变更类型', 422);
  return kind;
}

export function cardIdOf(input) {
  const id = input?.id ?? input?.cardId ?? input?.postId ?? input?.card ?? input?.postcardId;
  requireRule(typeof id === 'string' && /^[a-z0-9-]{1,64}$/u.test(id), 'bad_card', '请指定要办理权益变更的明信片', 422);
  return id;
}

export function aliasOf(input) {
  const raw = input?.alias ?? input?.anonymousAlias ?? input?.nickname ?? input?.name;
  if (raw === undefined || raw === null || String(raw).trim() === '') return ANONYMOUS_ALIAS;
  return text(raw, '匿名代称', 24);
}

export function emptyRights(id) {
  return {id, imageOff: false, anonymous: false, alias: null, withdrawn: false, at: null};
}

export function rightsFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    imageOff: Boolean(row.image_off),
    anonymous: Boolean(row.anonymous),
    alias: row.alias ?? null,
    withdrawn: Boolean(row.withdrawn),
    at: row.updated_at,
  };
}

export function rightsSnapshot(state) {
  return {
    id: state.id,
    imageRevoked: state.imageOff,
    anonymous: state.anonymous,
    alias: state.alias,
    withdrawn: state.withdrawn,
    updatedAt: state.at,
  };
}

/**
 * 把一张已签刊里的原始展签按当前权益状态折算成公开呈现。
 * 返回的 artwork 仍是图样键（未拼 URL）；mode 可能为 image/text/withdrawn。
 */
export function presentCard(card, rights = new Map()) {
  const state = rights.get(card.id);
  if (state?.withdrawn) {
    return {
      id: card.id, mode: 'withdrawn', withdrawn: true,
      title: null, story: null, nickname: null, artwork: null,
      notice: FULL_WITHDRAWN_NOTICE, imageWithdrawn: false, anonymous: false,
    };
  }
  const imageRevoked = Boolean(state?.imageOff);
  const anonymized = Boolean(state?.anonymous);
  const storedImage = card.mode === 'image' && Boolean(card.artwork);
  const showImage = storedImage && !imageRevoked;
  const occurrenceImageRevoked = storedImage && imageRevoked;
  const nickname = anonymized ? (state.alias || ANONYMOUS_ALIAS) : card.nickname;
  return {
    id: card.id,
    title: card.title,
    story: card.story ?? null,
    nickname,
    mode: showImage ? 'image' : 'text',
    artwork: showImage ? card.artwork : null,
    imageWithdrawn: occurrenceImageRevoked,
    anonymous: anonymized,
    notice: occurrenceImageRevoked ? IMAGE_WITHDRAWN_NOTICE : null,
  };
}

/** 供排版/签发校验使用：按权益折算投稿的有效公开授权。 */
export function effectivePosts(posts, rights = new Map()) {
  const next = new Map();
  for (const [id, post] of posts) {
    const state = rights.get(id);
    if (!state) {
      next.set(id, post);
      continue;
    }
    let consent = post.consent;
    if (state.withdrawn) consent = 'none';
    else if (state.imageOff && consent === 'image') consent = 'text';
    next.set(id, {...post, consent});
  }
  return next;
}

export function describeIssue(pick, state, post) {
  if (state?.withdrawn) {
    return {code: 'card_withdrawn', reason: 'card_withdrawn', message: '该明信片已撤回全部公开展出', fix: '请把这个展位移出工作稿'};
  }
  if (pick.mode === 'image' && state?.imageOff) {
    return {code: 'image_rights_withdrawn', reason: 'image_rights_withdrawn',
      message: '作者已撤回这张卡的配图授权', fix: '请改排为纯文字展签，或把该位移出'};
  }
  if (post && !['image', 'text', 'none'].includes(post.consent)) {
    return {code: 'permission', reason: 'permission', message: '投稿没有有效的展示许可', fix: '请改排为已授权的展示方式，或移出该展位'};
  }
  if (pick.mode === 'image') {
    return {code: 'permission', reason: 'permission', message: '这张卡没有图文展示授权', fix: '请改排为纯文字展签，或把该位移出'};
  }
  return {code: 'permission', reason: 'permission', message: '这张卡没有文字公开授权', fix: '请把该位移出工作稿'};
}

export function areaName(id) {
  return areas.find(section => section.id === id)?.title ?? id;
}

export function assertOperationKey(key) {
  requireRule(typeof key === 'string' && /^[\w-]{8,80}$/u.test(key), 'missing_key', '需要办理编号', 400);
  return key;
}

export function rightsError(kind) {
  return new RuleError('bad_rights_change', '不支持的权益变更类型：' + String(kind), 422);
}
