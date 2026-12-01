/**
 * Capture two real screenshots plus the on-screen rectangles of every panel the
 * extension injects, for annotation.
 */
import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';

const page = await attachPage((p) => p.url.includes('youtube.com'));
await page.activate();
await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });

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

const rects = () => w(`(() => {
  const box = (sel) => {
    const el = typeof sel === 'string' ? document.querySelector(sel) : null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return null;
    return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) };
  };
  return {
    dpr: window.devicePixelRatio,
    sidebar: box('#ytcm-sidebar-section'),
    categoryView: box('#ytcm-main-view'),
    viewHeader: box('#ytcm-main-view .ytcm-view-header') || box('#ytcm-main-view .ytcm-header'),
    grid: box('#ytcm-main-view .ytcm-grid'),
    cardChip: box('#ytcm-main-view .ytcm-card') ? null : null,
    feedChip: box('.ytcm-tag-trigger'),
    guideEntries: box('ytd-guide-renderer #items, ytd-guide-renderer #sections'),
    masthead: box('ytd-masthead'),
    watchButton: box('#ytcm-watch-tag'),
    queuePanel: box('#ytcm-queue-panel'),
    player: box('#movie_player'),
    secondary: box('#secondary'),
    comments: box('ytd-comments'),
    topRow: box('ytd-watch-metadata #top-row'),
  };
})()`);

// ---- prepare a category -------------------------------------------------
await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 6000 });
await sleep(3000);
await useWorld();
const cats = await w(`(async () => Object.keys((await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2?.categories || {}))()`);
await w(`(async () => {
  const data = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2 || { categories: [], channels: {} };
  if (!data.categories.some((c) => c.id === 'cat_demo')) {
    data.categories.push({ id: 'cat_demo', name: 'DEMO', createdAt: Date.now() });
  }
  data.channels['id:UCSJ4gkVC6NrvII8umztf0Ow'] = {
    id: 'UCSJ4gkVC6NrvII8umztf0Ow', handle: null, name: 'Lofi Girl',
    categoryIds: Array.from(new Set([...(data.channels['id:UCSJ4gkVC6NrvII8umztf0Ow']?.categoryIds || []), 'cat_demo'])),
    fetchedAt: 0,
  };
  await chrome.storage.local.set({ ytcm_data_v2: data, ytcm_hide_watched: false });
})()`);
void cats;
await page.send('Page.reload');
await sleep(8000);
await useWorld();
await sleep(2000);

// ---- screenshot 1: category view ---------------------------------------
const cat = await w(`(() => { const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find(l => /DEMO/.test(l.innerText));
  if (!li) return null; const r = li.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
if (!cat) throw new Error('DEMO category not found in the sidebar');
await page.clickAt(cat.x, cat.y);
for (let i = 0; i < 60; i += 1) {
  await sleep(1000);
  if (await w(`document.querySelectorAll('#ytcm-main-view .ytcm-card').length > 0`)) break;
}
await sleep(1500);
const shot1 = await page.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('screens/panels-browse.png', Buffer.from(shot1.data, 'base64'));
const rects1 = await rects();
writeFileSync('screens/panels-browse.json', JSON.stringify(rects1, null, 1));
console.log('browse:', JSON.stringify(rects1));

// ---- screenshot 2: watch page with the queue --------------------------
const play = await w(`(() => { const b = [...document.querySelectorAll('#ytcm-main-view button')].find(x => /Play all/.test(x.textContent));
  if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
if (!play) throw new Error('Play all not found');
await page.clickAt(play.x, play.y);
await sleep(12000);
await useWorld();
await sleep(3000);
const shot2 = await page.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('screens/panels-watch.png', Buffer.from(shot2.data, 'base64'));
const rects2 = await rects();
writeFileSync('screens/panels-watch.json', JSON.stringify(rects2, null, 1));
console.log('watch:', JSON.stringify(rects2));

page.ws.close();
process.exit(0);
