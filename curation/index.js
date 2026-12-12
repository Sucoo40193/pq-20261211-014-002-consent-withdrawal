import {requireRule} from './rules.js';
import {presentCard} from './rights.js';

function normal(value) {
  return value.normalize('NFKC').toLowerCase();
}

export function indexOf(record, query, rights) {
  const term = query.get('q')?.trim() ?? '';
  const section = query.get('section') ?? 'all';
  const mode = query.get('mode') ?? 'all';
  requireRule(term.length <= 48, 'bad_filter', '检索词限 48 个字符', 422);
  requireRule(section === 'all' || record.sections.some(area => area.id === section),
    'bad_area', '没有这个展段', 422);
  requireRule(['all', 'image', 'text'].includes(mode), 'bad_filter', '展示类型不正确', 422);
  const rows = [];
  const pattern = normal(term);
  const tally = {all: 0, text: 0, image: 0};
  let withdrawn = 0;
  for (const area of record.sections) {
    if (section !== 'all' && section !== area.id) continue;
    for (const [i, stored] of area.cards.entries()) {
      const card = presentCard(stored, rights);
      // 整卡撤展后只保留占位说明，没有可检索的题名、署名或正文。
      if (card.mode === 'withdrawn') {
        withdrawn++;
        continue;
      }
      if (!normal(card.title).includes(pattern) && !normal(card.nickname).includes(pattern)) continue;
      tally.all++;
      tally[card.mode]++;
      if (mode !== 'all' && card.mode !== mode) continue;
      rows.push({id: card.id, title: card.title, nickname: card.nickname,
        mode: card.mode, area: area.id, areaName: area.title, order: i + 1});
    }
  }
  const result = {version: record.version, name: record.name, section, mode, term, tally, rows};
  // 仅在确有撤展占位时附带统计，保持无权益变更时的原有响应形状。
  if (withdrawn > 0) {
    result.tally.withdrawn = withdrawn;
    result.withdrawn = withdrawn;
  }
  return result;
}
