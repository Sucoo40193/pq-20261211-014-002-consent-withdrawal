import {actions, box, button, element, heading, p, photo, mediaSlot} from './ui.js';

export function largeCard(host, card, close) {
  if (card.mode === 'withdrawn') {
    const view = box(
      heading(3, '撤展说明'),
      p(card.notice, {class: 'rights-notice', 'data-card-title': card.id, 'data-rights-notice': card.id}),
      mediaSlot('该明信片已停止公开展示', {class: 'media-slot--withdrawn'}),
      actions(button('收起撤展说明', close, {class: 'alt'})));
    host.replaceChildren(view);
    return;
  }
  const view = box(heading(3, card.title), p('第 ' + card.version + ' 刊 · ' + card.nickname,
    {class: 'note', 'data-card-title': card.id}), p(card.story));
  if (card.notice) {
    view.append(p(card.notice, {class: 'rights-note', 'data-rights-notice': card.id}));
    if (!card.artwork) view.append(mediaSlot('图样已撤回', {class: 'media-slot--revoked'}));
  }
  if (card.artwork) {
    const caption = element('figcaption', {class: 'note'}, '合成图样');
    view.append(element('figure', {}, photo(card.artwork, true), caption));
  }
  view.append(actions(button('收起明信片', close, {class: 'alt'})));
  host.replaceChildren(view);
}
