/**
 * Checks the category sort order and the 30-day window.
 * Run: node checks.mjs
 */
import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';
import { world, check } from './h.mjs';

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

await page.navigate('https://www.youtube.com/', { settle: 2500 });
await sleep(2500);
if (!(await useWorld(8000))) await reloadInto();

// categories created out of order, on purpose
await world(
  page,
  `(async () => {
    const categories = [
      { id: 'cat_z', name: 'Zebra', createdAt: 1 },
      { id: 'cat_a', name: 'Alpha', createdAt: 2 },
      { id: 'cat_m', name: 'Mike', createdAt: 3 },
    ];
    const channels = {
      'id:UCSJ4gkVC6NrvII8umztf0Ow': { id: 'UCSJ4gkVC6NrvII8umztf0Ow', handle: null, name: 'Lofi Girl', categoryIds: ['cat_a'], fetchedAt: 0 },
      'id:UC4QobU6STFB0P71PMvOGN5A': { id: 'UC4QobU6STFB0P71PMvOGN5A', handle: null, name: 'jawed', categoryIds: ['cat_z'], fetchedAt: 0 },
    };
    await chrome.storage.local.set({ ytcm_data_v2: { categories, channels } });
  })()`
);
await reloadInto();

// ---- 1. sort order -------------------------------------------------------
const order = await world(
  page,
  `[...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].map(li => li.innerText.replace(/\\n/g, ' ').trim())`
);
check('sidebar is alphabetical with the feed entry pinned first',
  JSON.stringify(order.map((o) => o.split(' ')[0])) === '["All","Alpha","Mike","Zebra"]', order);

// ---- 2. recent window ----------------------------------------------------
const clickCategory = async (name) => {
  const pt = await world(
    page,
    `(() => { const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find(l => /${name}/.test(l.innerText));
      if (!li) return null; const r = li.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`
  );
  if (pt) await page.clickAt(pt.x, pt.y);
  return pt;
};

await clickCategory('Alpha');
for (let i = 0; i < 90; i += 1) {
  if (await world(page, `document.querySelectorAll('.ytcm-grid .ytcm-card').length > 0 || !!document.querySelector('.ytcm-empty-state')`)) break;
  await sleep(500);
}
const alpha = await world(
  page,
  `(() => ({ title: (document.querySelector('.ytcm-view-title') || {}).textContent,
              sub: (document.querySelector('.ytcm-view-subtitle') || {}).textContent,
              cards: document.querySelectorAll('.ytcm-grid .ytcm-card').length,
              empty: (document.querySelector('.ytcm-empty-state') || {}).textContent || null }))()`
);
check('recent-channel category fills the grid', alpha.cards === 15, alpha);
check('subtitle states the 30-day window', /in the last 30 days/.test(alpha.sub || ''), alpha.sub);
check('no empty state when there is recent content', !alpha.empty, alpha.empty);

const dates = await world(
  page,
  `[...document.querySelectorAll('.ytcm-grid .ytcm-card .ytcm-card-sub')].slice(0, 3).map(el => el.textContent.trim())`
);
console.log('first three meta lines:', JSON.stringify(dates));

await clickCategory('Zebra');
for (let i = 0; i < 90; i += 1) {
  const done = await world(page, `(() => { const t = (document.querySelector('.ytcm-view-title') || {}).textContent;
    return t === 'Zebra' && (document.querySelectorAll('.ytcm-grid .ytcm-card').length > 0 || !!document.querySelector('.ytcm-empty-state')); })()`);
  if (done) break;
  await sleep(500);
}
const zebra = await world(
  page,
  `(() => ({ title: (document.querySelector('.ytcm-view-title') || {}).textContent,
              sub: (document.querySelector('.ytcm-view-subtitle') || {}).textContent,
              cards: document.querySelectorAll('.ytcm-grid .ytcm-card').length,
              empty: (document.querySelector('.ytcm-empty-state') || {}).textContent || null,
              playDisabled: (() => { const b = [...document.querySelectorAll('#ytcm-main-view button')].find(x => /Play all/.test(x.textContent)); return b ? b.disabled : null; })(),
            }))()`
);
check('all-old category shows no cards', zebra.cards === 0, zebra);
check('empty state explains the 30-day window', /last 30 days/.test(zebra.empty || ''), zebra.empty);
check('empty state mentions the hidden older videos', /hidden/.test(zebra.empty || ''), zebra.empty);
check('Play all is disabled when nothing is recent', zebra.playDisabled === true, zebra.playDisabled);

const shot = await page.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('screens/window-empty.png', Buffer.from(shot.data, 'base64'));

await clickCategory('Alpha');
await sleep(2500);
const shot2 = await page.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('screens/window-sorted.png', Buffer.from(shot2.data, 'base64'));

page.ws.close();
process.exit(process.exitCode || 0);
