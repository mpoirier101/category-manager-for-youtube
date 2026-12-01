/**
 * Compares YouTube's own video grid with the extension's category grid at the
 * same viewport widths, so the two can be matched.
 * Run: node compare.mjs [--shots]
 */
import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';
import { world } from './h.mjs';

const page = await attachPage((p) => p.url.includes('youtube.com'));
await page.activate();

async function useWorld(timeout = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    for (const c of [...page.contexts.values()].filter((x) => !x.auxData?.isDefault)) {
      const ok = await page
        .evaluate("typeof YTCM === 'object' && typeof chrome !== 'undefined' && !!chrome.storage", c.id)
        .catch(() => false);
      if (ok) {
        page.contentContext = () => c.id;
        return true;
      }
    }
    await sleep(400);
  }
  return false;
}

async function reloadInto() {
  await page.send('Page.reload');
  await sleep(5000);
  return useWorld(25000);
}

const WIDTHS = [1280, 1920, 2560, 3840];
// ---- YouTube's own grid: a channel's /videos page -------------------------
await page.navigate('https://www.youtube.com/channel/UCSJ4gkVC6NrvII8umztf0Ow/videos', { settle: 2500 });
await sleep(6000);

const measureYouTube = () =>
  world(
    page,
    `(() => {
      const grid = document.querySelector('ytd-rich-grid-renderer #contents, ytd-rich-grid-renderer');
      const items = [...document.querySelectorAll('ytd-rich-item-renderer')].filter(el => el.getBoundingClientRect().width > 0);
      if (!items.length) return null;
      const first = items[0].getBoundingClientRect();
      const top = Math.round(first.top);
      const perRow = items.filter(el => Math.abs(el.getBoundingClientRect().top - top) < 6).length;
      const container = document.querySelector('#primary') || document.body;
      return {
        viewport: innerWidth,
        youtubeColumns: perRow,
        youtubeTile: Math.round(first.width),
        youtubeGridWidth: Math.round(container.getBoundingClientRect().width),
      };
    })()`
  );

const yt = [];
for (const w of WIDTHS) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: false });
  await sleep(1400);
  yt.push(await measureYouTube());
}
await page.send('Emulation.clearDeviceMetricsOverride');

// ---- the extension's category grid ---------------------------------------
await page.navigate('https://www.youtube.com/', { settle: 2500 });
await sleep(2500);
if (!(await useWorld(8000))) await reloadInto();

await world(
  page,
  `(async () => {
    const cat = { id: 'cat_demo', name: 'AI', createdAt: Date.now() };
    const ch = { id: 'UCSJ4gkVC6NrvII8umztf0Ow', handle: null, name: 'Lofi Girl', categoryIds: ['cat_demo'], fetchedAt: 0 };
    await chrome.storage.local.set({ ytcm_data_v2: { categories: [cat], channels: { 'id:UCSJ4gkVC6NrvII8umztf0Ow': ch } } });
  })()`
);
await reloadInto();

const catPt = await world(
  page,
  `(() => { const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find(l => /AI/.test(l.innerText));
    if (!li) return null; const r = li.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`
);
if (catPt) await page.clickAt(catPt.x, catPt.y);
for (let i = 0; i < 90; i += 1) {
  if (await world(page, `document.querySelectorAll('.ytcm-grid .ytcm-card').length > 0`)) break;
  await sleep(500);
}

const measureOurs = () =>
  world(
    page,
    `(() => {
      const cards = [...document.querySelectorAll('.ytcm-grid .ytcm-card')];
      const grid = document.querySelector('.ytcm-grid');
      const view = document.getElementById('ytcm-main-view');
      if (!cards.length || !grid || !view) return null;
      const first = cards[0].getBoundingClientRect();
      const top = Math.round(first.top);
      const perRow = cards.filter(c => Math.abs(c.getBoundingClientRect().top - top) < 6).length;
      return {
        viewport: innerWidth,
        viewWidth: Math.round(view.getBoundingClientRect().width),
        gridWidth: Math.round(grid.getBoundingClientRect().width),
        ourColumns: perRow,
        ourTile: Math.round(first.width),
      };
    })()`
  );

const ours = [];
for (const w of WIDTHS) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: 1000, deviceScaleFactor: 1, mobile: false });
  await sleep(900);
  ours.push(await measureOurs());
  if (process.argv.includes('--shots')) {
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`screens/ours-${w}.png`, Buffer.from(shot.data, 'base64'));
  }
}
await page.send('Emulation.clearDeviceMetricsOverride');

console.log('viewport | YouTube cols / tile / grid | ours cols / tile / grid');
for (let i = 0; i < WIDTHS.length; i += 1) {
  const a = yt[i];
  const b = ours[i];
  console.log(
    `${WIDTHS[i]}`.padEnd(8),
    '|', String(a ? a.youtubeColumns : '-').padEnd(2), String(a ? a.youtubeTile : '-').padEnd(4), String(a ? a.youtubeGridWidth : '-').padEnd(5),
    '|', String(b ? b.ourColumns : '-').padEnd(2), String(b ? b.ourTile : '-').padEnd(4), String(b ? b.gridWidth : '-')
  );
}
page.ws.close();
process.exit(0);
