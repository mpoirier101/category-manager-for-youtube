/**
 * Chips on our own grid cards (untag) and on YouTube's related items (tag).
 */
import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
await page.activate();
await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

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

// one category, one channel
await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 6000 });
await sleep(2500);
await useWorld();
await w(`(async () => {
  await chrome.storage.local.set({
    ytcm_data_v2: {
      categories: [{ id: 'cat_chip', name: 'CHIP', createdAt: Date.now() }],
      channels: { 'id:UCSJ4gkVC6NrvII8umztf0Ow': {
        id: 'UCSJ4gkVC6NrvII8umztf0Ow', handle: null, name: 'Lofi Girl',
        categoryIds: ['cat_chip'], fetchedAt: 0 } },
    },
    ytcm_hide_watched: false,
  });
})()`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();

// ---- 1. chip on our grid cards -----------------------------------------
const cat = await w(`(() => { const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find(l => /CHIP/.test(l.innerText));
  if (!li) return null; const r = li.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
check('category present', !!cat, null);
await page.clickAt(cat.x, cat.y);
for (let i = 0; i < 60; i += 1) {
  await sleep(1000);
  if (await w(`document.querySelectorAll('#ytcm-main-view .ytcm-card').length > 0`)) break;
}

const grid = await w(`(() => {
  const cards = [...document.querySelectorAll('#ytcm-main-view .ytcm-card')];
  const chips = cards.map(c => c.querySelector('.ytcm-card-chip'));
  return {
    cards: cards.length,
    chips: chips.filter(Boolean).length,
    labels: chips.filter(Boolean).slice(0, 3).map(b => b.textContent),
    visible: chips.filter(Boolean).every(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; }),
  };
})()`);
console.log('grid:', JSON.stringify(grid));
check('every grid card has a chip', grid.cards > 0 && grid.chips === grid.cards, grid);
check('the chip shows the tagged state', grid.labels.every((t) => /^\u2605 \d+$/.test(t)), grid.labels);
check('the chip is on screen', grid.visible === true, grid.visible);

// click it: the popover opens for that channel
const chipPt = await w(`(() => { const b = document.querySelector('#ytcm-main-view .ytcm-card-chip');
  const r = b.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
await page.clickAt(chipPt.x, chipPt.y);
await sleep(1200);
const pop = await w(`(() => { const p = document.getElementById('ytcm-popover');
  return p && p.classList.contains('open') ? p.querySelector('#ytcm-pop-title').textContent : null; })()`);
console.log('popover title:', pop);
check('clicking the card chip opens that channel', pop === 'Lofi Girl', pop);

// untick the category -> the channel leaves it and the grid empties
const row = await w(`(() => { const r = [...document.querySelectorAll('#ytcm-pop-list .ytcm-pop-row')].find(x => /CHIP/.test(x.textContent));
  if (!r) return null; const box = r.querySelector('input'); const rect = box.getBoundingClientRect();
  return { x: rect.left + rect.width/2, y: rect.top + rect.height/2, checked: box.checked }; })()`);
console.log('popover row:', JSON.stringify(row));
await page.clickAt(row.x, row.y);
await sleep(3000);
const afterUntick = await w(`(async () => {
  const data = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  const ch = data.channels['id:UCSJ4gkVC6NrvII8umztf0Ow'];
  return { categoryIds: ch ? ch.categoryIds : null, cards: document.querySelectorAll('#ytcm-main-view .ytcm-card').length,
           empty: (document.querySelector('.ytcm-empty-state') || {}).textContent || null };
})()`);
console.log('after untick:', JSON.stringify(afterUntick));
check('unticking removes the channel from the category', afterUntick.categoryIds !== null && afterUntick.categoryIds.length === 0, afterUntick.categoryIds);
check('the grid empties out', afterUntick.cards === 0, afterUntick.cards);

// ---- 2. chips in YouTube's related column ------------------------------
await page.navigate('https://www.youtube.com/watch?v=d3QQHqRmvH4', { settle: 7000 });
await sleep(5000);
await useWorld();
await sleep(2000);

const related = await w(`(() => {
  const items = [...document.querySelectorAll('#secondary yt-lockup-view-model, #secondary ytd-compact-video-renderer')];
  const withChip = items.filter(i => i.querySelector('.ytcm-tag-trigger'));
  const sample = withChip.slice(0, 3).map(i => {
    const c = i.querySelector('.ytcm-tag-trigger');
    const r = c.getBoundingClientRect();
    return { name: c.dataset.ytcmName, label: c.textContent, visible: r.width > 0 && r.height > 0 };
  });
  return { items: items.length, withChip: withChip.length, sample };
})()`);
console.log('related:', JSON.stringify(related));
check('related items got a chip', related.withChip > 0, related);
check('the chips are visible', related.sample.every((s) => s.visible), related.sample);

const relChip = await w(`(() => { const c = document.querySelector('#secondary .ytcm-tag-trigger');
  if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2, name: c.dataset.ytcmName }; })()`);
await page.clickAt(relChip.x, relChip.y);
await sleep(1200);
const relPop = await w(`(() => { const p = document.getElementById('ytcm-popover');
  return p && p.classList.contains('open') ? p.querySelector('#ytcm-pop-title').textContent : null; })()`);
console.log('related popover:', relPop, 'chip says:', relChip.name);
check('the related chip opens its own channel', relPop === relChip.name, { pop: relPop, chip: relChip.name });

const shot = await page.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('screens/chips-related.png', Buffer.from(shot.data, 'base64'));

page.ws.close();
process.exit(process.exitCode || 0);
