/**
 * Builds the store package (no "key", description under 132 chars) and tests
 * the popup import that moves data onto the store's new extension ID.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { attachPage, sleep } from './lib.mjs';

const ROOT = 'D:\\Michel\\DEV\\yt-category-manager';
const STAGE = join(tmpdir(), 'ytcm-store-build');

// ---- build the store copy ------------------------------------------------
if (existsSync(STAGE)) rmSync(STAGE, { recursive: true, force: true });
cpSync(ROOT, STAGE, {
  recursive: true,
  filter: (src) => {
    const rel = src.replace(ROOT, '').replace(/\\/g, '/');
    if (rel.startsWith('/.git') || rel.startsWith('/.ytcm-test')) return false;
    if (rel.endsWith('.zip')) return false;
    if (!rel) return true;
    // only the extension itself belongs in the package
    const allowed = [
      '/manifest.json', '/shared.js', '/sync.js', '/content.js', '/player.js',
      '/styles.css', '/popup.html', '/popup.js', '/icons',
    ];
    return allowed.some((a) => rel === a || rel.startsWith(a + '/'));
  },
});

const manifestPath = join(STAGE, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''));
delete manifest.key;
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log('store manifest: version', manifest.version, '| description', manifest.description.length,
  '| key', manifest.key === undefined ? 'removed' : 'PRESENT');

// ---- test the import path inside the popup -------------------------------
const page = await attachPage(() => true);
await page.activate();
await page.send('Emulation.setDeviceMetricsOverride', { width: 400, height: 560, deviceScaleFactor: 1, mobile: false });

await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 6000 });
await sleep(2500);

let ctx = null;
for (let i = 0; i < 40 && !ctx; i += 1) {
  ctx = await page.resolveContentContext();
  if (!ctx) await sleep(400);
}
const id = await page.evaluate('chrome.runtime.id', ctx ?? undefined);

// start from a known state
await page.evaluate(`(async () => {
  await chrome.storage.local.set({ ytcm_data_v2: { categories: [], channels: {} } });
})()`, ctx ?? undefined);

const backup = {
  app: 'yt-category-manager',
  version: 1,
  exportedAt: new Date().toISOString(),
  categories: [
    { id: 'cat_move_a', name: 'MOVED A', createdAt: Date.now(), updatedAt: Date.now() },
    { id: 'cat_move_b', name: 'MOVED B', createdAt: Date.now(), updatedAt: Date.now() },
  ],
  channels: {
    'id:UCUi4aspUAMcEG5ZEdnOrBQg': { id: 'UCUi4aspUAMcEG5ZEdnOrBQg', handle: '@TechFreezeOfficial', name: 'TechFreeze', categoryIds: ['cat_move_a'], fetchedAt: 0, updatedAt: Date.now() },
    'id:UCSJ4gkVC6NrvII8umztf0Ow': { id: 'UCSJ4gkVC6NrvII8umztf0Ow', handle: '@LofiGirl', name: 'Lofi Girl', categoryIds: ['cat_move_b'], fetchedAt: 0, updatedAt: Date.now() },
  },
};
const backupPath = join(tmpdir(), 'ytcm-import-sample.json');
writeFileSync(backupPath, JSON.stringify(backup, null, 2), 'utf8');

await page.navigate(`chrome-extension://${id}/popup.html`, { settle: 2500 });
await sleep(1500);

const ui = await page.evaluate(`(() => ({
  buttons: [...document.querySelectorAll('.actions button')].map((b) => b.textContent.trim()),
  hasFileInput: !!document.getElementById('import-file'),
  hasYTCM: typeof YTCM === 'object',
}))()`);
console.log('popup ui:', JSON.stringify(ui));

const { root } = await page.send('DOM.getDocument', { depth: -1 });
const found = await page.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#import-file' });
await page.send('DOM.setFileInputFiles', { files: [backupPath], nodeId: found.nodeId });
await sleep(3000);

const after = await page.evaluate(`(async () => {
  const stored = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2 || {};
  return {
    status: (document.getElementById('status') || {}).textContent,
    categories: (stored.categories || []).map((c) => c.name),
    channels: Object.keys(stored.channels || {}),
  };
})()`);
console.log('after import:', JSON.stringify(after, null, 1));

page.ws.close();
