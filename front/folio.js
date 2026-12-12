import {request} from './api.js';
import {actions, button, element, heading, p, photo, mediaSlot} from './ui.js';

function preview(item, open) {
  // 整卡撤回公开展出：只保留撤展占位说明，不渲染题名、正文、署名、图样或打开入口。
  if (item.mode === 'withdrawn') {
    return element('li', {class: 'frame rights-placeholder', 'data-withdrawn-card': item.id},
      mediaSlot('该展位已撤展', {class: 'media-slot--withdrawn'}),
      p(item.notice, {class: 'rights-notice', 'data-rights-notice': item.id}));
  }
  let media;
  if (item.tile) {
    media = photo(item.tile);
  } else if (item.notice) {
    // 原图文卡撤回配图：保留与缩略图同比例的稳定槽位和撤图说明，不发起任何图片请求。
    media = mediaSlot('图样已撤回', {class: 'media-slot--revoked', 'data-revoked-slot': item.id});
  } else {
    media = p('文字展签', {class: 'note'});
  }
  const children = [media, heading(3, item.title), p(item.nickname)];
  if (item.notice) children.push(p(item.notice, {class: 'rights-note', 'data-rights-notice': item.id}));
  children.push(actions(button('阅读明信片', () => open(item.id), {'data-card': item.id})));
  return element('li', {class: 'frame', 'data-card-frame': item.id}, ...children);
}

export async function folio(host, version, section, signal, focused) {
  const overview = await request('volumes/' + version + '/' + section, {signal});
  if (signal.aborted) return;
  const panel = element('div', {class: 'cover', 'aria-live': 'polite'});
  let current;
  async function open(id) {
    current?.abort();
    current = new AbortController();
    const wanted = AbortSignal.any([current.signal, signal]);
    panel.replaceChildren(p('正在打开明信片…'));
    try {
      const [data, {largeCard}] = await Promise.all([
        request('volumes/' + version + '/' + section + '/' + id, {signal: wanted}),
        import('./large-card.js'),
      ]);
      if (!wanted.aborted) largeCard(panel, data, () => panel.replaceChildren());
    } catch (error) {
      if (!wanted.aborted) panel.replaceChildren(p(error.message, {class: 'error'}));
    }
  }
  const cards = element('ol', {class: 'cards'}, ...overview.cards.map(item => preview(item, open)));
  host.replaceChildren(heading(2, overview.title), p(overview.era + ' · 第 ' + overview.version + ' 刊', {class: 'note'}),
    p(overview.line), cards, panel);
  if (focused) await open(focused);
}
