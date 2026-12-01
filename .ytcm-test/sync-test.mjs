/**
 * Sync logic: push, merge, twin categories, tombstone deletes, status.
 * The transport (Chrome Sync's servers) cannot be faked here, so "the other
 * machine" is simulated by writing records straight into chrome.storage.sync,
 * which is exactly what a remote change looks like to the extension.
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
  await sleep(7000);
  await useWorld();
}

// clean slate: local data and the sync area
await w(`(async () => {
  await chrome.storage.local.remove('ytcm_data_v2');
  await chrome.storage.sync.clear();
  await chrome.storage.local.remove(['ytcm_tombstones_v1']);
  const now = Date.now();
  await chrome.storage.local.set({ ytcm_data_v2: {
    categories: [
      { id: 'cat_ai', name: 'AI', createdAt: now - 5000 },
      { id: 'cat_fun', name: 'FUN', createdAt: now - 4000 },
    ],
    channels: {
      'id:UCSJ4gkVC6NrvII8umztf0Ow': { id: 'UCSJ4gkVC6NrvII8umztf0Ow', handle: null, name: 'Lofi Girl', categoryIds: ['cat_fun'], fetchedAt: 0 },
      'name:slidebean': { id: null, handle: null, name: 'Slidebean', categoryIds: ['cat_ai'], fetchedAt: 0 },
    },
  } });
})()`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();
await sleep(3000);

// ---- 1. push -----------------------------------------------------------
const pushed = await w(`(async () => {
  const all = await chrome.storage.sync.get(null);
  const keys = Object.keys(all).filter(k => k.startsWith('ytcm1:')).sort();
  return { keys, sample: all[keys.find(k => k.startsWith('ytcm1:cat:'))] || null,
           status: document.getElementById('ytcm-sync-dot') ? document.getElementById('ytcm-sync-dot').dataset.state : null };
})()`);
console.log('pushed:', JSON.stringify(pushed));
check('categories and channels reach storage.sync', pushed.keys.length === 4, pushed.keys);
check('a category record carries its fields', !!pushed.sample && pushed.sample.t === 'cat' && typeof pushed.sample.updatedAt === 'number', pushed.sample);
check('the status dot reports a healthy sync', pushed.status === 'synced' || pushed.status === 'syncing', pushed.status);

// ---- 2. merge: a new category + channel from the other machine ----------
const now = Date.now();
await w(`chrome.storage.sync.set({
  'ytcm1:cat:cat_remote': { t: 'cat', id: 'cat_remote', name: 'REMOTE', createdAt: ${now}, updatedAt: ${now} },
  'ytcm1:ch:name:quietemberia': { t: 'ch', key: 'name:quietemberia', id: null, handle: null, name: 'QuietEmberia', categoryIds: ['cat_remote'], updatedAt: ${now} },
})`);
await sleep(3500);
const merged = await w(`(async () => {
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  return { categories: d.categories.map(c => c.name).sort(),
           remoteChannel: d.channels['name:quietemberia'] || null };
})()`);
console.log('after remote add:', JSON.stringify(merged));
check('a category from the other machine is added', merged.categories.includes('REMOTE'), merged.categories);
check('its channel arrives tagged', !!merged.remoteChannel && merged.remoteChannel.categoryIds.includes('cat_remote'), merged.remoteChannel);

// ---- 3. merge: same category name, different id (the twin case) ---------
await w(`chrome.storage.sync.set({
  'ytcm1:cat:cat_other_ai': { t: 'cat', id: 'cat_other_ai', name: 'ai', createdAt: ${now}, updatedAt: ${now + 1} },
  'ytcm1:ch:name:twominutepapers': { t: 'ch', key: 'name:twominutepapers', id: null, handle: null, name: 'Two Minute Papers', categoryIds: ['cat_other_ai'], updatedAt: ${now + 1} },
})`);
await sleep(3500);
const twin = await w(`(async () => {
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  const ai = d.categories.filter(c => c.name.toLowerCase() === 'ai');
  const ch = d.channels['name:two minute papers'];
  return { aiCount: ai.length, aiIds: ai.map(c => c.id), channelCats: ch ? ch.categoryIds : null };
})()`);
console.log('twin case:', JSON.stringify(twin));
check('duplicate category names are not duplicated', twin.aiCount === 1, twin);
check('the twin channel is remapped onto the local category', !!twin.channelCats && twin.channelCats.includes('cat_ai') && !twin.channelCats.includes('cat_other_ai'), twin.channelCats);

// ---- 4. merge: no timestamps on either side -> union of memberships -----
await w(`chrome.storage.sync.set({
  'ytcm1:ch:name:slidebean': { t: 'ch', key: 'name:slidebean', id: null, handle: null, name: 'Slidebean', categoryIds: ['cat_fun'], updatedAt: 0 },
})`);
await sleep(3500);
const union = await w(`(async () => {
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  return d.channels['name:slidebean'].categoryIds.slice().sort();
})()`);
console.log('union case:', JSON.stringify(union));
check('legacy records merge their memberships instead of dropping one', union.includes('cat_ai') && union.includes('cat_fun'), union);

// ---- 5. deletion propagates as a tombstone -----------------------------
await w(`chrome.storage.sync.set({
  'ytcm1:del:ch:name:quietemberia': { t: 'del', type: 'ch', id: 'name:quietemberia', updatedAt: ${Date.now()} },
})`);
await sleep(3500);
const deleted = await w(`(async () => {
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  return { stillThere: !!d.channels['name:quietemberia'] };
})()`);
console.log('delete case:', JSON.stringify(deleted));
check('a remote delete removes the local channel', deleted.stillThere === false, deleted);

// ---- 6. the dot survives a guide rebuild --------------------------------
const dot = await w(`(() => { const d = document.getElementById('ytcm-sync-dot'); return d ? d.dataset.state : null; })()`);
check('the status dot is present in the sidebar', dot !== null, dot);

page.ws.close();
process.exit(process.exitCode || 0);
