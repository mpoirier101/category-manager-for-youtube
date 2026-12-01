/**
 * A channel tagged by handle and later stored by id must become one entry, with
 * the tag preserved and the chip resolving to it.
 */
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
await page.activate();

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

await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 6000 });
await sleep(3000);
if (!(await useWorld())) {
  await page.send('Page.reload');
  await sleep(8000);
  await useWorld();
}

await w(`(async () => {
  await chrome.storage.local.remove(['ytcm_tombstones_v1']);
  const now = Date.now();
  await chrome.storage.local.set({ ytcm_data_v2: {
    categories: [{ id: 'cat_diy', name: 'DIY', createdAt: now, updatedAt: now }],
    channels: {
      'handle:carcaregarage-t4w': { id: null, handle: '@CarCareGarage-t4w', name: 'Car Care Garage', categoryIds: ['cat_diy'], fetchedAt: 0, updatedAt: now },
      'id:UC2H5KEanfoo8jmtVgJOVCew': { id: 'UC2H5KEanfoo8jmtVgJOVCew', handle: '@CarCareGarage-t4w', name: 'Car Care Garage', categoryIds: [], fetchedAt: 0, updatedAt: now },
      'name:cole simpson': { id: null, handle: null, name: 'Cole Simpson', categoryIds: ['cat_diy'], fetchedAt: 0, updatedAt: now },
    },
  } });
})()`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();
await sleep(1500);

const result = await w(`(async () => {
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  const entries = Object.entries(d.channels).map(([k, v]) => ({ key: k, id: v.id, handle: v.handle, name: v.name, cats: v.categoryIds }));
  const cg = entries.filter((e) => /car care garage/i.test(e.name || ''));
  const lookupById = YTCM.findChannel({ id: 'UC2H5KEanfoo8jmtVgJOVCew', name: 'Car Care Garage' });
  const lookupByName = YTCM.findChannel({ name: 'Cole Simpson' });
  return { entries, cg, byIdCats: lookupById ? lookupById.categoryIds : null, byNameCats: lookupByName ? lookupByName.categoryIds : null };
})()`);
console.log('after load:', JSON.stringify(result, null, 1));

check('the duplicate collapsed into one entry', result.cg.length === 1, result.cg);
check('the surviving entry has the channel id', result.cg[0] && result.cg[0].id === 'UC2H5KEanfoo8jmtVgJOVCew', result.cg[0]);
check('and keeps its DIY tag', result.cg[0] && result.cg[0].cats.includes('cat_diy'), result.cg[0] && result.cg[0].cats);
check('the chip lookup by id now finds the tagged entry', Array.isArray(result.byIdCats) && result.byIdCats.includes('cat_diy'), result.byIdCats);
check('name-only channels still resolve', Array.isArray(result.byNameCats) && result.byNameCats.includes('cat_diy'), result.byNameCats);

page.ws.close();
process.exit(process.exitCode || 0);
