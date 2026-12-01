/**
 * Choosing a category closes the picker; ticking and unticking both do.
 */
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

await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 7000 });
await sleep(4000);
await useWorld();

await w(`(async () => {
  await chrome.storage.sync.clear();
  await chrome.storage.local.remove(['ytcm_tombstones_v1']);
  const now = Date.now();
  await chrome.storage.local.set({
    ytcm_data_v2: {
      categories: [
        { id: 'cat_one', name: 'ONE', createdAt: now, updatedAt: now },
        { id: 'cat_two', name: 'TWO', createdAt: now, updatedAt: now },
      ],
      channels: {},
    },
    ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false },
  });
})()`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();
await sleep(1500);

const chipPoint = () => w(`(() => {
  const chip = document.querySelector('.ytcm-tag-trigger');
  if (!chip) return null;
  const r = chip.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);

const rowPoint = (label) => w(`(() => {
  const row = [...document.querySelectorAll('#ytcm-pop-list .ytcm-pop-row')].find((r) => new RegExp('${label}').test(r.textContent));
  if (!row) return null;
  const b = row.querySelector('input').getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
})()`);

const isOpen = () => w(`(() => { const p = document.getElementById('ytcm-popover'); return p ? p.classList.contains('open') : false; })()`);

// open, tick ONE -> closes
let chip = await chipPoint();
await page.clickAt(chip.x, chip.y);
await sleep(1000);
check('the picker opens', (await isOpen()) === true, null);

let row = await rowPoint('ONE');
await page.clickAt(row.x, row.y);
await sleep(1500);
check('ticking a category closes it', (await isOpen()) === false, null);

const tagged = await w(`(() => { const c = document.querySelector('.ytcm-tag-trigger'); return c ? c.textContent : null; })()`);
check('and the chip shows the new count', /★\s*1/.test(tagged || ''), tagged);

// open again, untick ONE -> closes as well
chip = await chipPoint();
await page.clickAt(chip.x, chip.y);
await sleep(1000);
check('the picker reopens', (await isOpen()) === true, null);

row = await rowPoint('ONE');
const wasChecked = await w(`(() => {
  const row = [...document.querySelectorAll('#ytcm-pop-list .ytcm-pop-row')].find((r) => /ONE/.test(r.textContent));
  return row.querySelector('input').checked;
})()`);
check('the previous choice is remembered', wasChecked === true, wasChecked);

await page.clickAt(row.x, row.y);
await sleep(1500);
check('unticking closes it too', (await isOpen()) === false, null);
const untagged = await w(`(() => { const c = document.querySelector('.ytcm-tag-trigger'); return c ? c.textContent : null; })()`);
check('and the chip is back to + Tag', /^\+\s*Tag$/.test(untagged || ''), untagged);

// the watch-page button behaves the same way
const videoHref = await w(`(() => {
  const card = document.querySelector('ytd-rich-item-renderer, yt-lockup-view-model');
  const link = card && card.querySelector('a[href*="/watch?v="]');
  return link ? link.getAttribute('href') : null;
})()`);
if (videoHref) {
  await page.navigate('https://www.youtube.com' + videoHref, { settle: 7000 });
  await sleep(5000);
  await useWorld();
  await sleep(1500);
  const btn = await w(`(() => {
    const b = document.getElementById('ytcm-watch-tag');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (btn) {
    await page.clickAt(btn.x, btn.y);
    await sleep(1000);
    const opened = await isOpen();
    const anyRow = await rowPoint('TWO');
    await page.clickAt(anyRow.x, anyRow.y);
    await sleep(1500);
    check('the watch-page picker closes after choosing', opened === true && (await isOpen()) === false, { opened });
  }
}

page.ws.close();
process.exit(process.exitCode || 0);
