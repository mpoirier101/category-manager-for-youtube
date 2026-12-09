/**
 * Tagging a channel from a feed card (handle only) must end up stored under its
 * permanent UC id shortly afterwards, with the category intact.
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
    ytcm_data_v2: { categories: [{ id: 'cat_up', name: 'UPCAT', createdAt: now, updatedAt: now }], channels: {} },
    ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false },
  });
})()`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();
await sleep(1500);

// The feed mixes cards whose channel link is a handle with cards that only
// carry a /channel/UC id. This test needs one of the former.
let chip = null;
for (let attempt = 0; attempt < 6 && !chip; attempt += 1) {
  chip = await w(`(() => {
    const chips = [...document.querySelectorAll('.ytcm-tag-trigger')];
    const chip = chips.find((c) => c.dataset.ytcmHandle) || null;
    if (!chip) return null;
    const r = chip.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2,
             handle: chip.dataset.ytcmHandle, name: chip.dataset.ytcmName };
  })()`);
  if (!chip) {
    await page.evaluate('window.scrollBy(0, 600)');
    await sleep(1500);
  }
}
check('a chip with a handle is available', !!chip && !!chip.handle, chip);
await page.clickAt(chip.x, chip.y);
await sleep(1000);

const row = await w(`(() => {
  const r = [...document.querySelectorAll('#ytcm-pop-list .ytcm-pop-row')].find((x) => /UPCAT/.test(x.textContent));
  const b = r.querySelector('input').getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
})()`);
await page.clickAt(row.x, row.y);

// right after tagging: stored by handle, no id yet
const immediate = await w(`(async () => {
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  const entries = Object.entries(d.channels).map(([k, v]) => ({ key: k, id: v.id, cats: v.categoryIds }));
  return entries;
})()`);
console.log('immediately after tagging:', JSON.stringify(immediate));
check('it starts under the handle', immediate.some((e) => e.key.startsWith('handle:')), immediate);

// give the background resolver a moment
for (let i = 0; i < 15; i += 1) {
  await sleep(1000);
  const done = await w(`(async () => {
    const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
    return Object.entries(d.channels).map(([k, v]) => ({ key: k, id: v.id, cats: v.categoryIds }));
  })()`);
  if (done.some((e) => e.key.startsWith('id:UC'))) {
    console.log('upgraded after', i + 1, 's:', JSON.stringify(done));
    check('the entry is now stored under its UC id', true, done);
    check('and still carries the category', done.every((e) => e.cats.includes('cat_up')), done);
    check('no duplicate handle entry remains', !done.some((e) => e.key.startsWith('handle:')), done);
    page.ws.close();
    process.exit(process.exitCode || 0);
  }
}

console.log('did not upgrade in time');
check('the entry is now stored under its UC id', false, null);
page.ws.close();
process.exit(1);
