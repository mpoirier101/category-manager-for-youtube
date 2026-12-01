/**
 * Safety: deletions travel only when explicit, cannot resurrect, and a merge
 * that would wipe a large share of the local data is refused.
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

// reload first: the harness just reloaded the extension, so the old world is dead
await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 6000 });
await sleep(3000);
if (!(await useWorld())) {
  await page.send('Page.reload');
  await sleep(8000);
  await useWorld();
}

const seed = async (n) => {
  await w(`(async () => {
    await chrome.storage.sync.clear();
    await chrome.storage.local.remove(['ytcm_data_v2', 'ytcm_tombstones_v1', 'ytcm_backups_v1']);
    const now = Date.now();
    const categories = Array.from({ length: ${n} }, (_, i) => ({
      id: 'cat_' + i, name: 'CAT' + i, createdAt: now - 1000 - i, updatedAt: now - 1000 - i,
    }));
    await chrome.storage.local.set({ ytcm_data_v2: { categories, channels: {} } });
  })()`);
  await page.send('Page.reload');
  await sleep(8000);
  await useWorld();
  await sleep(2000);
};

// ---- 1. an explicit delete travels, and does not come back -----------------
await seed(3);
const deletedId = await w(`(async () => {
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  const id = d.categories[0].id;
  // simulate the UI delete path
  YTCM.deleteCategory(id);
  YTCM.sync.noteDeleted('cat', id);
  await YTCM.persist();
  await YTCM.sync.syncNow();
  const all = await chrome.storage.sync.get(null);
  return { id, tombstoneKeys: Object.keys(all).filter(k => k.startsWith('ytcm1:del:')) };
})()`);
console.log('explicit delete:', JSON.stringify(deletedId));
check('a deletion is published as a tombstone', deletedId.tombstoneKeys.length === 1, deletedId);

// an old copy of that category arriving afterwards must NOT resurrect it
await w(`chrome.storage.sync.set({ 'ytcm1:cat:${deletedId.id}': { t: 'cat', id: '${deletedId.id}', name: 'CAT0', createdAt: 1, updatedAt: 1 } })`);
await sleep(3000);
const afterOld = await w(`(async () => {
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  return { names: d.categories.map(c => c.name).sort() };
})()`);
console.log('old copy arrives:', JSON.stringify(afterOld));
check('a stale copy cannot resurrect a deleted category', !afterOld.names.includes('CAT0'), afterOld);

// ---- 2. a machine missing records never deletes the other one --------------
const namesBefore = await w(`(async () => (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2.categories.length)()`);
await w(`chrome.storage.sync.set({ 'ytcm1:cat:cat_new': { t: 'cat', id: 'cat_new', name: 'NEW', createdAt: ${Date.now()}, updatedAt: ${Date.now()} } })`);
await sleep(3000);
const namesAfter = await w(`(async () => {
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  return { count: d.categories.length, names: d.categories.map(c => c.name).sort() };
})()`);
console.log('remote add only:', JSON.stringify(namesAfter));
check('adding a remote category never removes local ones', namesAfter.count === namesBefore + 1, namesAfter);

// ---- 3. breaker: a mass deletion from the other side is refused ------------
await seed(6);
const before = await w(`(async () => (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2.categories.map(c => c.name).sort())()`);
const mass = await w(`(async () => {
  const now = Date.now();
  const payload = {};
  for (let i = 0; i < 5; i += 1) {
    payload['ytcm1:del:cat:cat_' + i] = { t: 'del', type: 'cat', id: 'cat_' + i, updatedAt: now };
  }
  await chrome.storage.sync.set(payload);
  return Object.keys(payload).length;
})()`);
await sleep(4000);
const after = await w(`(async () => {
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  const dot = document.getElementById('ytcm-sync-dot');
  return { names: d.categories.map(c => c.name).sort(), dot: dot ? dot.dataset.state : null };
})()`);
console.log('mass delete blocked:', JSON.stringify({ sent: mass, before, after }));
check('a mass deletion is refused', after.names.length === before.length, { before, after });
check('the refusal is surfaced on the dot', after.dot === 'error', after.dot);

page.ws.close();
process.exit(process.exitCode || 0);
