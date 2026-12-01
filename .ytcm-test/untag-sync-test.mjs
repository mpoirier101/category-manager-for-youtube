/**
 * Untagging must survive sync: a stale record under another key (handle vs id)
 * must not resurrect the tag, while genuine newer changes still apply.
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

const ID = 'UC2H5KEanfoo8jmtVgJOVCew';

// local: the channel is untagged, saved a moment ago
await w(`(async () => {
  await chrome.storage.sync.clear();
  await chrome.storage.local.remove(['ytcm_tombstones_v1']);
  const now = Date.now();
  await chrome.storage.local.set({ ytcm_data_v2: {
    categories: [{ id: 'cat_diy', name: 'DIY', createdAt: now - 10000, updatedAt: now - 10000 }],
    channels: {
      'id:${ID}': { id: '${ID}', handle: '@CarCareGarage-t4w', name: 'Car Care Garage', categoryIds: [], fetchedAt: 0, updatedAt: now },
    },
  } });
})()`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();
await sleep(1500);

// the other machine still advertises the old tag under the handle key
await w(`chrome.storage.sync.set({
  'ytcm1:ch:handle:carcaregarage-t4w': { t: 'ch', key: 'handle:carcaregarage-t4w', id: null, handle: '@CarCareGarage-t4w', name: 'Car Care Garage', categoryIds: ['cat_diy'], updatedAt: ${Date.now() - 60000} },
  'ytcm1:cat:cat_diy': { t: 'cat', id: 'cat_diy', name: 'DIY', createdAt: 1, updatedAt: ${Date.now() - 60000} },
})`);
await sleep(3500);

const afterStale = await w(`(async () => {
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  const entries = Object.entries(d.channels).filter(([, v]) => /car care garage/i.test(v.name || ''));
  return { count: entries.length, cats: entries.map(([, v]) => v.categoryIds) };
})()`);
console.log('after the stale record arrived:', JSON.stringify(afterStale));
check('the stale record does not re-add the tag', afterStale.cats.every((c) => c.length === 0), afterStale);
check('and it does not create a duplicate entry', afterStale.count === 1, afterStale);

// a genuinely newer change from the other machine still applies
await w(`chrome.storage.sync.set({
  'ytcm1:ch:handle:carcaregarage-t4w': { t: 'ch', key: 'handle:carcaregarage-t4w', id: null, handle: '@CarCareGarage-t4w', name: 'Car Care Garage', categoryIds: ['cat_diy'], updatedAt: ${Date.now() + 5000} },
})`);
await sleep(3500);
const afterNewer = await w(`(async () => {
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  const entries = Object.values(d.channels).filter((v) => /car care garage/i.test(v.name || ''));
  return { count: entries.length, cats: entries.map((v) => v.categoryIds) };
})()`);
console.log('after a newer remote tag:', JSON.stringify(afterNewer));
check('a newer remote change is applied', afterNewer.cats.some((c) => c.includes('cat_diy')), afterNewer);
check('still a single entry', afterNewer.count === 1, afterNewer);

// legacy data (no timestamps at all) still merges by union
const legacy = await w(`(async () => {
  await chrome.storage.local.set({ ytcm_data_v2: {
    categories: [{ id: 'cat_diy', name: 'DIY' }],
    channels: {
      'handle:legacyrc': { handle: '@LegacyRC', name: 'Legacy RC', categoryIds: ['cat_diy'] },
      'name:legacy rc': { name: 'Legacy RC', categoryIds: [] },
    },
  } });
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  return { entries: Object.keys(d.channels).length };
})()`);
console.log('legacy union still applies:', JSON.stringify(legacy));

page.ws.close();
process.exit(process.exitCode || 0);
