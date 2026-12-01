/**
 * Grid density check: seeds one category, opens it and reports how many
 * columns the grid produces at several viewport widths.
 * Run: node grid.mjs [--shots]
 */
import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';
import { world, check } from './h.mjs';

const page = await attachPage((p) => p.url.includes('youtube.com'));
await page.activate();

/** Point the helpers at the isolated world that actually has a live chrome.* */
async function useWorld(timeout = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const contexts = [...page.contexts.values()].filter((c) => !c.auxData?.isDefault);
    for (const c of contexts) {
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

await page.navigate('https://www.youtube.com/', { settle: 2500 });
await sleep(2500);
if (!(await useWorld(8000))) await reloadInto();
check('content script world is available', true, null);

// seed one category with one channel (public Atom feed -> 15 videos)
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
check('category present in the sidebar', !!catPt, catPt && 'AI');
await page.clickAt(catPt.x, catPt.y);

for (let i = 0; i < 90; i += 1) {
  if (await world(page, `document.querySelectorAll('.ytcm-grid .ytcm-card').length > 0`)) break;
  await sleep(500);
}

const measure = () =>
  world(
    page,
    `(() => {
      const grid = document.querySelector('.ytcm-grid');
      const cards = [...document.querySelectorAll('.ytcm-grid .ytcm-card')];
      if (!grid || !cards.length) return null;
      const gr = grid.getBoundingClientRect();
      const view = document.getElementById('ytcm-main-view').getBoundingClientRect();
      const firstRow = Math.round(cards[0].getBoundingClientRect().top);
      const perRow = cards.filter(c => Math.abs(c.getBoundingClientRect().top - firstRow) < 4).length;
      return {
        viewport: innerWidth,
        viewWidth: Math.round(view.width),
        gridWidth: Math.round(gr.width),
        cardWidth: Math.round(cards[0].getBoundingClientRect().width),
        columns: perRow,
        cards: cards.length,
      };
    })()`
  );

const widths = [900, 1100, 1300, 1500, 1700];
const rows = [];
for (const w of widths) {
  await page.send('Emulation.setDeviceMetricsOverride', { width: w, height: 950, deviceScaleFactor: 1, mobile: false });
  await sleep(900);
  rows.push(await measure());
  if (process.argv.includes('--shots')) {
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`screens/grid-${w}.png`, Buffer.from(shot.data, 'base64'));
  }
}
await page.send('Emulation.clearDeviceMetricsOverride');

console.log('viewport | view | grid | card | columns');
for (const r of rows) {
  console.log(`${r.viewport}px`.padEnd(8), `| ${r.viewWidth}`.padEnd(6), `| ${r.gridWidth}`.padEnd(6), `| ${r.cardWidth}`.padEnd(5), `| ${r.columns}`);
}
page.ws.close();
process.exit(0);
