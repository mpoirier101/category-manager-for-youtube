/**
 * "All channels (feed)" always means the Subscriptions feed: from a channel page
 * with a category open, and refreshing the feed when already there.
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
await sleep(3500);
await useWorld();

await w(`(async () => {
  await chrome.storage.sync.clear();
  await chrome.storage.local.remove(['ytcm_tombstones_v1']);
  const now = Date.now();
  await chrome.storage.local.set({
    ytcm_data_v2: {
      categories: [{ id: 'cat_diy', name: 'DIY', createdAt: now, updatedAt: now }],
      channels: {
        'id:UC0oK8s58FCWQUePi32hWhdw': { id: 'UC0oK8s58FCWQUePi32hWhdw', handle: '@TotallyHandy', name: 'Totally Handy', categoryIds: ['cat_diy'], fetchedAt: 0, updatedAt: now },
      },
    },
    ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false },
  });
})()`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();
await sleep(1500);

const clickItem = async (label) => {
  const pt = await w(`(() => {
    const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')]
      .find((l) => new RegExp(${JSON.stringify(label)}, 'i').test(l.innerText));
    if (!li) return null;
    const r = li.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!pt) throw new Error('no sidebar item: ' + label);
  await page.clickAt(pt.x, pt.y);
};

// ---- from a channel page with a category open ---------------------------
await page.navigate('https://www.youtube.com/@TechFreezeOfficial/videos', { settle: 8000 });
await sleep(4000);
await useWorld();

await clickItem('DIY');
for (let i = 0; i < 40; i += 1) {
  await sleep(1000);
  if (await w(`!!document.getElementById('ytcm-main-view')`)) break;
}
console.log('after clicking DIY:', await page.evaluate('location.pathname'));

await clickItem('All channels');
await sleep(6000);
const afterChannel = await w(`(() => ({
  path: location.pathname,
  feedCards: document.querySelectorAll('ytd-rich-item-renderer, ytd-video-renderer, yt-lockup-view-model').length,
  view: !!document.getElementById('ytcm-main-view'),
}))()`);
console.log('after All channels (from a channel page):', JSON.stringify(afterChannel));
check('it goes to the Subscriptions feed, not back to the channel', afterChannel.path === '/feed/subscriptions', afterChannel.path);
check('the feed is rendered', afterChannel.feedCards > 0, afterChannel.feedCards);
check('the category view is gone', afterChannel.view === false, afterChannel.view);

// ---- clicking it again refreshes the feed ------------------------------
const before = await page.evaluate('Math.round(performance.timeOrigin)');
await clickItem('All channels');
await sleep(7000);
if (!(await useWorld())) await useWorld();
const after = await page.evaluate('Math.round(performance.timeOrigin)');
const refreshed = await w(`(() => ({
  path: location.pathname,
  feedCards: document.querySelectorAll('ytd-rich-item-renderer, ytd-video-renderer, yt-lockup-view-model').length,
}))()`);
console.log('after a second click:', JSON.stringify({ reloaded: before !== after, ...refreshed }));
check('clicking it on the feed refreshes the page', before !== after, { before, after });
check('and the feed is still there', refreshed.path === '/feed/subscriptions' && refreshed.feedCards > 0, refreshed);

// ---- from a watch page --------------------------------------------------
await page.navigate('https://www.youtube.com/watch?v=d3QQHqRmvH4', { settle: 8000 });
await sleep(4000);
await useWorld();

// the guide is collapsed on watch pages: open it like a user would
const burger = await w(`(() => {
  const b = document.querySelector('ytd-masthead #guide-button');
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
if (burger) {
  await page.clickAt(burger.x, burger.y);
  await sleep(2000);
}

await clickItem('All channels');
await sleep(6000);
const fromWatch = await page.evaluate('location.pathname');
console.log('from a watch page:', fromWatch);
check('from a watch page it also lands on the feed', fromWatch === '/feed/subscriptions', fromWatch);

page.ws.close();
process.exit(process.exitCode || 0);
