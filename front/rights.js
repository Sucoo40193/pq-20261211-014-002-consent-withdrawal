import {commandAt, request, RequestFailure} from './api.js';
import {actions, button, element, heading, p} from './ui.js';

const KIND_PATH = {
  'withdraw-image': 'rights/withdraw-image',
  anonymize: 'rights/anonymize',
  'withdraw-all': 'rights/withdraw-all',
};

const KIND_LABEL = {
  'withdraw-image': '撤回图样授权（保留文字）',
  anonymize: '改为匿名代称',
  'withdraw-all': '撤回全部公开授权',
};

function rightsBadges(rights) {
  const badges = [];
  if (rights.withdrawn) badges.push('已撤回全部公开');
  else {
    if (rights.imageRevoked) badges.push('图样已撤回');
    if (rights.anonymous) badges.push('署名匿名' + (rights.alias ? '：' + rights.alias : ''));
    if (!rights.imageRevoked && !rights.anonymous) badges.push('权益未变更');
  }
  return p(badges.join(' · '), {class: 'note', 'data-rights-state': rights.id});
}

export async function rightsPanel(host, options) {
  const signal = options.signal;
  const status = p('办理编号随每次操作生成，回执未到时可点「重新确认」复用同一编号。',
    {class: 'note', 'data-rights-status': true, role: 'status', 'aria-live': 'polite'});
  const listHost = element('div', {'data-rights-list': true});
  host.replaceChildren(heading(2, '分项权益变更办理'),
    p('受理市民对已收录或已刊出明信片的权益请求：可只撤回配图、把公开署名改为匿名代称，或撤回全部公开授权。' +
      '变更通过幂等办理编号落库，并立即作用于所有历次展刊、展签检索、文本下载与图样接口。', {class: 'note'}),
    status, listHost);

  let pending = null;

  function setStatus(message, bad = false) {
    status.textContent = message;
    status.className = bad ? 'rights-warning' : 'note';
    if (bad && pending) {
      status.append(' ', button('重新确认', retryPending, {class: 'alt', 'data-rights-retry': true}));
    }
  }

  async function submit(kind, item, extra = {}) {
    if (pending) return;
    const key = crypto.randomUUID();
    const body = {id: item.id, ...extra};
    pending = {key, path: KIND_PATH[kind], body, kind, itemId: item.id};
    setStatus('正在办理「' + KIND_LABEL[kind] + '」…');
    try {
      const result = await commandAt(KIND_PATH[kind], key, body);
      pending = null;
      setStatus(result.replay ? '已取回原办理结果，权益状态保持不变。' : '权益变更已落库并对所有展刊生效。');
      await load();
    } catch (error) {
      if (error instanceof RequestFailure && error.status < 500) {
        pending = null;
        setStatus(error.message || '办理被拒绝。', true);
      } else if (error.name !== 'AbortError') {
        setStatus('办理回执未到，可重新确认复用同一办理编号。', true);
      }
    }
  }

  async function retryPending() {
    if (!pending) return;
    const current = pending;
    setStatus('正在重新确认…');
    try {
      const result = await commandAt(current.path, current.key, current.body);
      pending = null;
      setStatus(result.replay ? '已取回原办理结果。' : '权益变更已落库并生效。');
      await load();
    } catch (error) {
      if (error instanceof RequestFailure && error.status < 500) {
        pending = null;
        setStatus(error.message || '办理被拒绝。', true);
      } else if (error.name !== 'AbortError') {
        setStatus('回执仍未到，请再次重新确认。', true);
      }
    }
  }

  function card(item) {
    const alias = element('input', {name: 'alias', type: 'text', maxlength: 24,
      placeholder: '匿名代称（留空使用「匿名来信人」）', value: item.rights.alias ?? ''});
    const aliasLabel = element('label', {class: 'rights-alias'}, '公开匿名代称', alias);

    const imageBtn = button('撤回图样', () => submit('withdraw-image', item), {
      class: 'alt', 'data-rights-action': 'withdraw-image', 'data-rights-id': item.id,
      disabled: Boolean(item.rights.imageRevoked || item.rights.withdrawn),
    });
    const anonBtn = button('改为匿名代称', () => submit('anonymize', item, {alias: alias.value.trim() || undefined}), {
      class: 'alt', 'data-rights-action': 'anonymize', 'data-rights-id': item.id,
      disabled: Boolean(item.rights.withdrawn),
    });

    const allBtn = button('撤回全部公开授权', () => armWithdrawAll(), {
      'data-rights-action': 'withdraw-all', 'data-rights-id': item.id, class: 'rights-danger',
      disabled: Boolean(item.rights.withdrawn),
    });
    const confirmBar = actions();
    confirmBar.hidden = true;
    const confirmBtn = button('确认撤回全部', () => submit('withdraw-all', item), {
      class: 'rights-danger', 'data-rights-confirm': item.id});
    const cancelBtn = button('取消', () => {
      confirmBar.hidden = true;
      allBtn.hidden = false;
      allBtn.textContent = '撤回全部公开授权';
    }, {class: 'alt'});
    confirmBar.append(confirmBtn, cancelBtn);

    function armWithdrawAll() {
      allBtn.hidden = true;
      confirmBar.hidden = false;
      confirmBtn.focus();
    }

    const placements = element('ul', {class: 'rights-places'},
      ...item.exhibited.map(place => element('li', {},
        '第 ' + place.version + ' 刊 · ' + place.sectionName + '（原排为' + (place.mode === 'image' ? '图文' : '文字') + '）')));

    return element('div', {class: 'frame rights-card', 'data-rights-card': item.id},
      heading(3, item.title),
      p(item.areaName + ' · 原署名 ' + item.nickname + ' · 投稿授权 ' +
        ({image: '图文', text: '仅文字', none: '仅工作台'}[item.consent] ?? item.consent), {class: 'note'}),
      rightsBadges(item.rights),
      item.exhibited.length ? placements : p('尚未在任何已签展刊中出现。', {class: 'note'}),
      aliasLabel,
      actions(imageBtn, anonBtn, allBtn),
      confirmBar,
    );
  }

  async function load() {
    const data = await request('rights', {signal});
    if (signal.aborted) return;
    listHost.replaceChildren(...data.items.map(card));
  }

  try {
    await load();
  } catch (error) {
    if (!signal.aborted) listHost.textContent = error.message;
  }
}
