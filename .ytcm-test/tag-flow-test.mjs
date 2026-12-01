/**
 * Direct check of the flow the walkthrough exercises: tag a channel from a feed
 * card by handle, then confirm the popover and the watch-page button agree.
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
    ytcm_data_v2: { categories: [{ id: 'cat_test', name: 'TESTCAT', createdAt: now, updatedAt: now }], channels: {} },
    ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false },
  });
})()`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();
await sleep(1500);

// tag the first card's channel through its chip
const chip = await w(`(() => {
  const chip = document.querySelector('.ytcm-tag-trigger');
  if (!chip) return null;
  const r = chip.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, onTop: hit === chip || chip.contains(hit),
           handle: chip.dataset.ytcmHandle, name: chip.dataset.ytcmName, id: chip.dataset.ytcmId };
})()`);
console.log('chip:', JSON.stringify(chip));
check('a card chip is available', !!chip && chip.onTop === true, chip);

await page.clickAt(chip.x, chip.y);
await sleep(1200);
const popover = await w(`(() => {
  const p = document.getElementById('ytcm-popover');
  const rows = [...document.querySelectorAll('#ytcm-pop-list .ytcm-pop-row')].map((r) => ({
    text: r.textContent.trim(), checked: r.querySelector('input').checked,
  }));
  return { open: p ? p.classList.contains('open') : false, title: (p.querySelector('#ytcm-pop-title') || {}).textContent, rows };
})()`);
console.log('popover after opening:', JSON.stringify(popover));
check('the popover opens on that channel', popover.open && popover.title === chip.name, { popover, chip });

// tick TESTCAT
const row = await w(`(() => {
  const r = [...document.querySelectorAll('#ytcm-pop-list .ytcm-pop-row')].find((x) => /TESTCAT/.test(x.textContent));
  const box = r.querySelector('input'); const b = box.getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2, checked: box.checked };
})()`);
await page.clickAt(row.x, row.y);
await sleep(1500);
const afterTag = await w(`(async () => {
  const rows = [...document.querySelectorAll('#ytcm-pop-list .ytcm-pop-row')].map((r) => ({ text: r.textContent.trim(), checked: r.querySelector('input').checked }));
  const chipNow = document.querySelector('.ytcm-tag-trigger');
  const stored = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  const entry = Object.values(stored.channels).find((c) => (c.categoryIds || []).length > 0);
  return { rows, chipText: chipNow ? chipNow.textContent : null, entry, count: Object.keys(stored.channels).length };
})()`);
console.log('after tagging:', JSON.stringify(afterTag));
check('the category is ticked in the popover', afterTag.rows.some((r) => /TESTCAT/.test(r.text) && r.checked), afterTag.rows);
check('the chip reflects it', /★\s*1/.test(afterTag.chipText || ''), afterTag.chipText);
check('exactly one channel entry was created', afterTag.count === 1, afterTag.count);
check('and it carries the category', afterTag.entry && afterTag.entry.categoryIds.includes('cat_test'), afterTag.entry);

// move to the channel's own watch page: the button must show the same count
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
  const watch = await w(`(() => {
    const btn = document.getElementById('ytcm-watch-tag');
    return { present: !!btn, text: btn ? btn.textContent : null };
  })()`);
  console.log('watch page button:', JSON.stringify(watch));
  check('the watch-page button shows the tag too', watch.present && /★\s*1/.test(watch.text || ''), watch);
}

page.ws.close();
process.exit(process.exitCode || 0);
