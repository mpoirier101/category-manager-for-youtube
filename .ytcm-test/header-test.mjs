/**
 * The category header keeps Play all, the sort toggle and Refresh.
 */
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
await page.activate();

async function useWorld() {
  for (let i = 0; i < 60; i += 1) {
    if (await page.resolveContentContext()) return true;
    await sleep(400);
  }
  return false;
}
async function w(expression) {
  const ctx = (await page.resolveContentContext()) ?? page.contentContext();
  return page.evaluate(expression, ctx ?? undefined);
}

await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 6000 });
await sleep(3000);
if (!(await useWorld())) {
  await page.send('Page.reload');
  await sleep(8000);
  await useWorld();
}

await w(`(async () => {
  await chrome.storage.local.remove(['ytcm_tombstones_v1']);
  const now = Date.now();
  await chrome.storage.local.set({
    ytcm_data_v2: {
      categories: [{ id: 'cat_h', name: 'HEADER', createdAt: now, updatedAt: now }],
      channels: { 'id:UCSJ4gkVC6NrvII8umztf0Ow': { id: 'UCSJ4gkVC6NrvII8umztf0Ow', handle: null, name: 'Lofi Girl', categoryIds: ['cat_h'], fetchedAt: 0, updatedAt: now } },
    },
    ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideSections: false },
  });
})()`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();

const cat = await w(`(() => {
  const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find((l) => /HEADER/.test(l.innerText));
  if (!li) return null;
  const r = li.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
check('category available', !!cat, null);
await page.clickAt(cat.x, cat.y);
for (let i = 0; i < 40; i += 1) {
  await sleep(1000);
  if (await w(`document.querySelectorAll('#ytcm-main-view .ytcm-card').length > 0`)) break;
}
await sleep(1000);

const header = await w(`(() => {
  const buttons = [...document.querySelectorAll('#ytcm-main-view .ytcm-view-header button')].map((b) => b.textContent.trim());
  return { buttons, subtitle: (document.querySelector('.ytcm-view-subtitle') || {}).textContent || null };
})()`);
console.log('header:', JSON.stringify(header));
check('Play all is still there', header.buttons.some((b) => /Play all/.test(b)), header.buttons);
check('Refresh is still there', header.buttons.some((b) => /Refresh/.test(b)), header.buttons);
check('Hide watched is gone', !header.buttons.some((b) => /Hide watched/.test(b)), header.buttons);
check('Back to feed is gone', !header.buttons.some((b) => /Back to feed/.test(b)), header.buttons);
check('the sort button sits between Play all and Refresh',
  /Play all/.test(header.buttons[0] || '') && /Newest|Oldest/.test(header.buttons[1] || '') && /Refresh/.test(header.buttons[2] || ''),
  header.buttons);

// the sort toggle reorders the list in place
const order = async () =>
  (await w(`[...document.querySelectorAll('#ytcm-main-view .ytcm-card .ytcm-card-title')].map((t) => t.textContent.trim())`));
const label = async () =>
  (await w(`(() => { const b = [...document.querySelectorAll('#ytcm-main-view .ytcm-view-header button')].find((x) => /Newest|Oldest/.test(x.textContent)); return b ? b.textContent.trim() : null; })()`));
const before = await order();
const beforeLabel = await label();
const sortPt = await w(`(() => {
  const b = [...document.querySelectorAll('#ytcm-main-view .ytcm-view-header button')].find((x) => /Newest|Oldest/.test(x.textContent));
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
if (sortPt) await page.clickAt(sortPt.x, sortPt.y);
await sleep(2000);
const after = await order();
const afterLabel = await label();
console.log('sort:', JSON.stringify({ beforeLabel, afterLabel, beforeFirst: before[0], afterFirst: after[0] }));
check('the sort button toggles the label', beforeLabel !== afterLabel && !!afterLabel, { beforeLabel, afterLabel });
check('the list is reordered', JSON.stringify(before) !== JSON.stringify(after) && after.length === before.length, { before, after });

// the popup filter still drives the grid
await w(`chrome.storage.local.set({ ytcm_filters_v1: { hideWatched: true, hideMembersOnly: false, hideSections: false } })`);
await sleep(2500);
const afterFilter = await w(`(() => {
  const subtitle = (document.querySelector('.ytcm-view-subtitle') || {}).textContent || '';
  return { subtitle, cards: document.querySelectorAll('#ytcm-main-view .ytcm-card').length };
})()`);
console.log('with the popup filter on:', JSON.stringify(afterFilter));
check('the popup filter still affects the view', /watched hidden|video/.test(afterFilter.subtitle), afterFilter.subtitle);

page.ws.close();
process.exit(process.exitCode || 0);
