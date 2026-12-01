/**
 * Shorts filtering + the autoplay-race guard.
 */
import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';
import { check, world } from './h.mjs';

const page = await attachPage((p) => p.url.includes('youtube.com'));
await page.activate();

async function useWorld(timeout = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const ctx = page.contentContext();
    if (ctx) {
      const ok = await page
        .evaluate("typeof YTCM === 'object' && typeof chrome !== 'undefined' && !!chrome.storage", ctx)
        .catch(() => false);
      if (ok) return true;
    }
    await sleep(400);
  }
  return false;
}
async function w(expression) {
  try {
    return await page.evaluate(expression, page.contentContext());
  } catch (e) {
    if (!/context/i.test(e.message)) throw e;
    await useWorld();
    return page.evaluate(expression, page.contentContext());
  }
}

// ---------- 1. Shorts are filtered out of the grid ------------------------
await page.navigate('https://www.youtube.com/', { settle: 2500 });
await sleep(2500);
if (!(await useWorld(8000))) {
  await page.send('Page.reload');
  await sleep(6000);
  await useWorld(25000);
}
await w(
  `(async () => {
    const cat = { id: 'cat_shorts', name: 'AI', createdAt: Date.now() };
    const ch = { id: 'UCSJ4gkVC6NrvII8umztf0Ow', handle: null, name: 'Lofi Girl', categoryIds: ['cat_shorts'], fetchedAt: 0 };
    await chrome.storage.local.set({ ytcm_data_v2: { categories: [cat], channels: { 'id:UCSJ4gkVC6NrvII8umztf0Ow': ch } } });
  })()`
);
await page.send('Page.reload');
await sleep(6000);
await useWorld();

let catPt = null;
for (let i = 0; i < 40; i += 1) {
  catPt = await w(`(() => { const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find(l => /AI/.test(l.innerText));
    if (!li) return null; const r = li.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
  if (catPt) break;
  await sleep(500);
}
if (!catPt) throw new Error('category item never appeared');
await page.clickAt(catPt.x, catPt.y);
for (let i = 0; i < 90; i += 1) {
  if (await w(`document.querySelectorAll('.ytcm-grid .ytcm-card').length > 0 || !!document.querySelector('.ytcm-empty-state')`)) break;
  await sleep(500);
}

const grid = await w(
  `(() => {
    const cards = [...document.querySelectorAll('.ytcm-grid .ytcm-card')];
    return {
      count: cards.length,
      subtitle: (document.querySelector('.ytcm-view-subtitle') || {}).textContent,
      shortLabels: cards.filter(c => /Short/.test(c.querySelector('.ytcm-card-sub')?.textContent || '')).length,
      sample: cards.slice(0, 3).map(c => (c.querySelector('.ytcm-card-sub') || {}).textContent),
    };
  })()`
);
console.log('grid:', JSON.stringify(grid));
check('Shorts are gone from the grid', grid.count > 0 && grid.shortLabels === 0, { count: grid.count, shorts: grid.shortLabels });
check('fewer cards than the raw 15-item feed', grid.count < 15, grid.count);

// ---------- 2. autoplay race guard ---------------------------------------
const A = '4t4AQ15yj1M';
const B = 'TSfKPBQYJ8I';
const C = 'rFZHOHl-L8A';
const UNRELATED = 'dQw4w9WgXcQ';

await page.navigate('https://www.youtube.com/watch?v=' + A, { settle: 5000 });
await sleep(3000);
await useWorld();
await w(
  `(async () => {
    const items = [
      { id: '${A}', title: 'one', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() },
      { id: '${B}', title: 'two', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() },
      { id: '${C}', title: 'three', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() },
    ];
    await chrome.storage.local.set({ ytcm_queue_v1: { id: 'q_race', title: 'Race', categoryId: null, items, index: 0, active: true, startedAt: Date.now(), autonavDisabled: false } });
  })()`
);
await sleep(4000);

// advance with the panel's Next button
const nextPt = await w(`(() => { const b = document.querySelectorAll('#ytcm-queue-panel .ytcm-qp-step')[1]; const r = b.getBoundingClientRect();
  return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
await page.clickAt(nextPt.x, nextPt.y);
await sleep(4000);
check('Next landed on item 2', (await page.evaluate('location.href')).includes(B), (await page.evaluate('location.href')).slice(-11));

// now impersonate YouTube's autoplay: navigate to an unrelated video with no click
await w(`(() => {
  const app = document.querySelector('ytd-app');
  const detail = { endpoint: { commandMetadata: { webCommandMetadata: { url: '/watch?v=${UNRELATED}', webPageType: 'WEB_PAGE_TYPE_WATCH', rootVe: 3832 } }, watchEndpoint: { videoId: '${UNRELATED}' } } };
  app.dispatchEvent(new CustomEvent('yt-navigate', { detail, bubbles: true, composed: true }));
  return true;
})()`);
await sleep(6000);

let after = null;
let queueIndex = null;
for (let i = 0; i < 24; i += 1) {
  after = await w(`(() => ({
    url: location.href.slice(-11),
    panel: (document.getElementById('ytcm-queue-panel') || {}).querySelector?.('.ytcm-qp-count')?.textContent || null,
  }))()`);
  queueIndex = await w(`(async () => { const q = (await chrome.storage.local.get('ytcm_queue_v1')).ytcm_queue_v1; return q ? q.index : null; })()`);
  if (after.panel === `${queueIndex + 1} / 3`) break;
  await sleep(500);
}
console.log('after the hijack attempt:', JSON.stringify(after), 'queueIndex=', queueIndex);
const onQueuedVideo = [A, B, C].some((id) => after.url.includes(id));
check('playback stayed on a queued video (never the unrelated one)', onQueuedVideo, after.url);
check('the panel survived', after.panel !== null, after.panel);
check('panel matches the stored index', after.panel === `${queueIndex + 1} / 3`, { panel: after.panel, index: queueIndex });

const shot = await page.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('screens/race-guard.png', Buffer.from(shot.data, 'base64'));
console.log('screenshot -> screens/race-guard.png');
page.ws.close();
process.exit(process.exitCode || 0);
