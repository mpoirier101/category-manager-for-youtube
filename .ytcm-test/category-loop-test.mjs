/**
 * Opening a category must never reload-loop, from a channel page or from a
 * video (where it navigates once to the home URL that carries the category).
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
      categories: [{ id: 'cat_fun', name: 'FUN', createdAt: now, updatedAt: now }],
      channels: {
        'id:UC0oK8s58FCWQUePi32hWhdw': { id: 'UC0oK8s58FCWQUePi32hWhdw', handle: '@TotallyHandy', name: 'Totally Handy', categoryIds: ['cat_fun'], fetchedAt: 0, updatedAt: now },
      },
    },
    ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false },
  });
})()`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();
await sleep(1500);

const openGuide = async () => {
  // the guide is already open on channel pages; open it only when needed
  for (let i = 0; i < 10; i += 1) {
    const visible = await w(`(() => {
      const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find((l) => /FUN/.test(l.innerText));
      if (!li) return false;
      const r = li.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    })()`);
    if (visible) return;
    const burger = await w(`(() => {
      const b = document.querySelector('ytd-masthead #guide-button');
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (burger) await page.clickAt(burger.x, burger.y);
    await sleep(1500);
  }
};

const clickCategory = async () => {
  const pt = await w(`(() => {
    const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find((l) => /FUN/.test(l.innerText));
    if (!li) return null;
    const r = li.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!pt) throw new Error('no FUN item');
  await page.clickAt(pt.x, pt.y);
};

// ---- from a channel page -----------------------------------------------
await page.navigate('https://www.youtube.com/@TechFreezeOfficial/videos', { settle: 8000 });
await sleep(4000);
await useWorld();
await openGuide();

const t0 = await page.evaluate('Math.round(performance.timeOrigin)');
await clickCategory();
await sleep(9000);

const onChannel = await w(`(() => ({
  timeOrigin: Math.round(performance.timeOrigin),
  path: location.pathname,
  view: !!document.getElementById('ytcm-main-view'),
  cards: document.querySelectorAll('#ytcm-main-view .ytcm-card').length,
  empty: !!document.querySelector('.ytcm-empty-state'),
}))()`);
const originals = [];
for (let i = 0; i < 3; i += 1) {
  await sleep(2000);
  originals.push(await page.evaluate('Math.round(performance.timeOrigin)'));
}
console.log('on channel:', JSON.stringify({ ...onChannel, later: originals }));

check('opening a category does not reload the page', onChannel.timeOrigin === t0, { t0, now: onChannel.timeOrigin });
check('it does not bounce off the channel page', onChannel.path.startsWith('/@TechFreezeOfficial'), onChannel.path);
check('the category view is rendered', onChannel.view === true, onChannel);
check('it shows its videos (or an honest empty state)', onChannel.cards > 0 || onChannel.empty, onChannel);
check('and it stays stable afterwards', originals.every((o) => o === t0), originals);

// ---- from a watch page: one navigation, then stable --------------------
await page.navigate('https://www.youtube.com/watch?v=d3QQHqRmvH4', { settle: 8000 });
await sleep(4000);
await useWorld();
await openGuide();
await clickCategory();
await sleep(9000);

const afterWatch = await w(`(() => ({
  timeOrigin: Math.round(performance.timeOrigin),
  path: location.pathname,
  search: location.search,
  view: !!document.getElementById('ytcm-main-view'),
}))()`);
const stable = [];
for (let i = 0; i < 3; i += 1) {
  await sleep(2000);
  stable.push(await page.evaluate('Math.round(performance.timeOrigin)'));
}
console.log('from a watch page:', JSON.stringify({ ...afterWatch, stable }));
check('it navigates once to carry the category', afterWatch.path === '/' || afterWatch.path === '/feed/subscriptions', afterWatch);
check('and does not loop afterwards', stable.every((o) => o === afterWatch.timeOrigin), stable);
check('the view renders there too', afterWatch.view === true, afterWatch);

page.ws.close();
process.exit(process.exitCode || 0);
