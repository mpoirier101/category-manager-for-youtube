/**
 * Hide Shorts: the shelf on feeds and any standalone Shorts item.
 */
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage((p) => p.url.includes('youtube.com') || p.url.includes('chrome-extension://'));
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
if (!(await useWorld())) {
  await page.send('Page.reload');
  await sleep(8000);
  await useWorld();
}

// start with everything off so the starting state is known
await w(`chrome.storage.local.set({ ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false } })`);
await sleep(2500);

const before = await w(`(() => {
  const shelves = [...document.querySelectorAll('ytd-reel-shelf-renderer')];
  const items = [...document.querySelectorAll('ytd-reel-item-renderer')];
  return { shelves: shelves.length, items: items.length,
           visibleShelves: shelves.filter((s) => getComputedStyle(s).display !== 'none').length };
})()`);
console.log('before:', JSON.stringify(before));

// inject a synthetic Shorts shelf so the test does not depend on the feed having one
await w(`(() => {
  const host = document.querySelector('ytd-rich-grid-renderer') || document.querySelector('ytd-browse') || document.body;
  const shelf = document.createElement('ytd-reel-shelf-renderer');
  shelf.id = 'ytcm-test-reel-shelf';
  const item = document.createElement('ytd-reel-item-renderer');
  const link = document.createElement('a');
  link.href = '/shorts/abcdefghijk';
  item.append(link);
  shelf.append(item);
  host.append(shelf);
  return true;
})()`);
await sleep(1200);

await w(`chrome.storage.local.set({ ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: true, hideSections: false } })`);
await sleep(2500);
const hidden = await w(`(() => {
  const shelf = document.getElementById('ytcm-test-reel-shelf');
  const real = [...document.querySelectorAll('ytd-reel-shelf-renderer')].filter((s) => s.id !== 'ytcm-test-reel-shelf');
  return { synthetic: shelf ? getComputedStyle(shelf).display : 'missing',
           othersHidden: real.every((s) => getComputedStyle(s).display === 'none'),
           others: real.length };
})()`);
console.log('with filter on:', JSON.stringify(hidden));
check('the Shorts shelf is hidden', hidden.synthetic === 'none', hidden);
check('every other Shorts shelf is hidden too', hidden.othersHidden === true, hidden);

// the Shorts nav entry in the guide is YouTube's, not ours - confirm we did not touch it
const guide = await w(`(() => {
  const entry = [...document.querySelectorAll('ytd-guide-entry-renderer')]
    .find((e) => /^shorts$/i.test((e.textContent || '').trim()));
  return entry ? getComputedStyle(entry).display : 'absent';
})()`);
check('the guide entry is left alone', guide === 'absent' || guide !== 'none', guide);

await w(`chrome.storage.local.set({ ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false } })`);
await sleep(2500);
const restored = await w(`(() => {
  const shelf = document.getElementById('ytcm-test-reel-shelf');
  return shelf ? getComputedStyle(shelf).display : 'missing';
})()`);
console.log('after switching off:', restored);
check('switching it off restores the shelf', restored !== 'none', restored);

// the popup lists four filters now (clear the stored object so defaults apply)
await w(`chrome.storage.local.remove('ytcm_filters_v1')`);
const id = await w(`chrome.runtime.id`);
await page.navigate(`chrome-extension://${id}/popup.html`, { settle: 2000 });
await sleep(1200);
const popup = await page.evaluate(`(() => ({
  ids: [...document.querySelectorAll('input[type=checkbox]')].map((b) => b.id),
  shortsChecked: (document.getElementById('f-shorts') || {}).checked,
}))()`);
console.log('popup:', JSON.stringify(popup));
check('the popup has four filters including Shorts', popup.ids.length === 4 && popup.ids.includes('f-shorts'), popup);
check('Shorts is on by default', popup.shortsChecked === true, popup.shortsChecked);

page.ws.close();
process.exit(process.exitCode || 0);
