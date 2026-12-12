import assert from 'node:assert/strict';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {chromium} from 'playwright-core';
import {editions} from '../wall/editions.js';
import {showroom} from '../wall/http.js';
import {trace, stability, standard} from './trace.js';
import {artKey} from '../archives/art.js';

// 权益撤权后的手机端回访验收：393×852、CPU 3 倍降速、70ms 往返、360KB/s、无缓存。
// 运行前需先 `npm run build`；可用 RIGHTS_BUILD=single 对照整包。
const build = process.env.RIGHTS_BUILD ?? 'split';
const browser = await chromium.launch({args: ['--no-sandbox', '--disable-dev-shm-usage']});
const ledger = editions(':memory:');
// 模拟市民先办理：撤回 north-gate 配图（保留文字与署名），并整卡撤回 dusk。
ledger.rightsChange('withdraw-image', 'rights-check-north-image-001', {id: 'north-gate'});
ledger.rightsChange('withdraw-all', 'rights-check-dusk-all-0001', {id: 'dusk'});
const app = showroom(ledger, resolve('dist', build));
app.listen(0, '127.0.0.1');
await once(app, 'listening');
const origin = 'http://127.0.0.1:' + app.address().port;
const northKey = artKey('north-gate');
const duskKey = artKey('dusk');
const context = await browser.newContext({viewport: standard.viewport, isMobile: true, hasTouch: true});
const page = await context.newPage();
const faults = [];
page.on('pageerror', error => faults.push(error.message));
const meter = await trace(context, page, origin);
const tagged = (key, value) => page.locator('[data-' + key + (value ? '="' + value + '"' : '') + ']');

try {
  await page.goto(origin, {waitUntil: 'load'});
  await tagged('section', 'stands').waitFor({state: 'visible'});

  // ---- 重访被撤回配图的初刊展段 ----
  meter.boundary('revoked-strip');
  await tagged('section', 'stands').click();
  await tagged('card', 'north-gate').waitFor({state: 'visible'});
  await page.locator('[data-card-frame="north-gate"] .media-slot--revoked').waitFor();
  const frameHtml = await page.locator('[data-card-frame="north-gate"]').innerHTML();
  assert.ok(!frameHtml.includes('<img'), '撤图展签不得包含 img 元素');
  assert.ok(/撤图说明/u.test(frameHtml));
  assert.equal(await page.locator('#desk .cards img').count(), 0);

  // ---- 卡片详情：正文保留、撤图说明可见、无大图请求 ----
  meter.boundary('revoked-detail');
  await tagged('card', 'north-gate').click();
  await tagged('card-title', 'north-gate').waitFor();
  await page.locator('.cover [data-rights-notice="north-gate"]').waitFor();
  assert.equal(await page.locator('.cover img').count(), 0);
  const detailText = await page.locator('.cover').textContent();
  assert.match(detailText, /把比分带到门口/u);

  // ---- 整卡撤回的 lights 展段：占位说明可打开，无私密正文或原署名 ----
  meter.boundary('withdrawn-strip');
  await tagged('section', 'lights').click();
  await tagged('withdrawn-card', 'dusk').waitFor({state: 'visible'});
  const lightsText = await page.locator('#desk').textContent();
  assert.match(lightsText, /撤展说明/u);
  assert.ok(!lightsText.includes('排队投明信片'), '撤展占位不得包含原正文');
  assert.ok(!lightsText.includes('白砚'), '撤展占位不得包含原署名');
  assert.equal(await page.locator('#desk img').count(), 0);

  // ---- 策展工作台：检查当前稿与单段比较必须正常打开并指出整改展位 ----
  meter.boundary('check');
  await page.getByRole('button', {name: '策展工作台'}).click();
  await tagged('preview').waitFor();
  await tagged('preview').click();
  await page.getByText('有展位需要改排纯文字或移出').waitFor();
  await tagged('compare', 'stands').click();
  await tagged('compare-issue', 'north-gate').waitFor();
  const compareText = await page.locator('.cover').textContent();
  assert.match(compareText, /配图授权/u);
  assert.match(compareText, /改排为纯文字/u);
  await tagged('compare', 'lights').click();
  await tagged('compare-issue', 'dusk').waitFor();
  assert.match(await page.locator('.cover').textContent(), /撤回全部公开展出/u);

  // ---- 权益办理界面：为 chalk 办理匿名并落库 ----
  meter.boundary('rights-ui');
  await page.getByRole('button', {name: '权益办理'}).click();
  await tagged('rights-card', 'chalk').waitFor();
  await page.locator('[data-rights-card="chalk"] input[name=alias]').fill('粉笔匿名客');
  await page.locator('[data-rights-card="chalk"] [data-rights-action="anonymize"]').click();
  await page.waitForFunction(() =>
    /权益变更已落库|已取回原办理结果/u.test(document.querySelector('[data-rights-status]')?.textContent ?? ''));
  const chalkState = await page.evaluate(async () => (await fetch('/api/rights/chalk')).json());
  assert.equal(chalkState.rights.anonymous, true);
  assert.equal(chalkState.rights.alias, '粉笔匿名客');

  const final = await meter.metrics();
  const layout = stability(final.display.layout);
  console.log('CLS stability =', layout, 'shifts =', JSON.stringify(final.display.layout));
  console.log('viewport/content width =', final.display.viewport, final.display.content);
  assert.ok(layout <= 0.1, '布局偏移超过 0.10：' + layout);
  assert.equal(final.display.content, final.display.viewport, '横向视口被撑宽');
  assert.deepEqual(faults, [], '页面报错：' + faults.join(' | '));

  const rows = meter.rows();
  const revokedRequests = rows.filter(row => row.path.includes(northKey) || row.path.includes(duskKey));
  console.log('被撤图样键的请求：', JSON.stringify(revokedRequests.map(row =>
    ({phase: row.phase, path: row.path, status: row.status, error: row.error}))));
  assert.equal(revokedRequests.length, 0, '浏览器不得请求已撤权的图样地址');
  const bad = rows.filter(row => ['revoked-strip', 'revoked-detail', 'withdrawn-strip'].includes(row.phase) &&
    (row.error || (row.status ?? 0) >= 400));
  assert.deepEqual(bad, [], '撤权回访阶段存在错误请求');

  console.log('权益撤权手机端回访验收通过（' + build + '）');
} finally {
  await context.close();
  await browser.close();
  await new Promise((resolve, reject) => app.close(error => error ? reject(error) : resolve()));
  ledger.close();
}
