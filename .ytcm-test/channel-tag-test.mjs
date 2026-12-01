/**
 * Channel pages must offer a tag button on every tab - the Videos tab shows only
 * that channel's own videos, and some channels have no Home tab at all.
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

await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 6000 });
await sleep(3000);
await useWorld();

await w(`(async () => {
  await chrome.storage.sync.clear();
  await chrome.storage.local.remove(['ytcm_tombstones_v1']);
  const now = Date.now();
  await chrome.storage.local.set({
    ytcm_data_v2: { categories: [{ id: 'cat_ch', name: 'CHANNELCAT', createdAt: now, updatedAt: now }], channels: {} },
    ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false },
  });
})()`);

const state = () => w(`(() => {
  const btn = document.getElementById('ytcm-channel-tag');
  if (!btn) return { present: false };
  const r = btn.getBoundingClientRect();
  const actions = document.querySelector('yt-page-header-view-model yt-flexible-actions-view-model');
  return {
    present: true, text: btn.textContent, width: Math.round(r.width), height: Math.round(r.height),
    onScreen: r.top >= 0 && r.left >= 0 && r.bottom <= window.innerHeight,
    insideHeader: !!(actions && actions.contains(btn)),
    hit: (() => { const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return h === btn || btn.contains(h); })(),
  };
})()`);

// ---- Videos tab ---------------------------------------------------------
await page.navigate('https://www.youtube.com/@TechFreezeOfficial/videos', { settle: 8000 });
await sleep(4000);
await useWorld();
await sleep(2500);

const videosTab = await state();
console.log('videos tab:', JSON.stringify(videosTab));
check('the channel page has a tag button', videosTab.present && videosTab.onScreen, videosTab);
check('it sits in the channel header', videosTab.insideHeader === true, videosTab);
check('it is clickable', videosTab.hit === true, videosTab);
check('it reads + Tag when untagged', videosTab.text === '+ Tag', videosTab.text);

// ---- tag the channel from there ----------------------------------------
await w(`(() => {
  const btn = document.getElementById('ytcm-channel-tag');
  const r = btn.getBoundingClientRect();
  btn.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + 5, clientY: r.top + 5 }));
})()`);
await sleep(1200);

const popover = await w(`(() => {
  const p = document.getElementById('ytcm-popover');
  return { open: p ? p.classList.contains('open') : false,
           title: (p.querySelector('#ytcm-pop-title') || {}).textContent || null,
           rows: [...document.querySelectorAll('#ytcm-pop-list .ytcm-pop-row')].map((r) => r.textContent.trim()) };
})()`);
console.log('popover:', JSON.stringify(popover));
check('the picker opens for this channel', popover.open === true, popover);
check('it names the channel', /techfreeze/i.test(popover.title || ''), popover.title);

const row = await w(`(() => {
  const r = [...document.querySelectorAll('#ytcm-pop-list .ytcm-pop-row')].find((x) => /CHANNELCAT/.test(x.textContent));
  if (!r) return null;
  const b = r.querySelector('input').getBoundingClientRect();
  return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
})()`);
await page.clickAt(row.x, row.y);
await sleep(1800);

const after = await w(`(async () => {
  const btn = document.getElementById('ytcm-channel-tag');
  const d = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
  return { text: btn ? btn.textContent : null,
           entries: Object.entries(d.channels).map(([k, v]) => ({ key: k, cats: v.categoryIds })) };
})()`);
console.log('after tagging:', JSON.stringify(after));
check('the button shows the tag', /★\s*1/.test(after.text || ''), after.text);
check('the channel is stored with its UC id', after.entries.some((e) => e.key === 'id:UCUi4aspUAMcEG5ZEdnOrBQg'), after.entries);
check('and carries the category', after.entries.every((e) => e.cats.includes('cat_ch')), after.entries);

// ---- a different tab of the same channel --------------------------------
await page.navigate('https://www.youtube.com/@TechFreezeOfficial/shorts', { settle: 7000 });
await sleep(4000);
await useWorld();
await sleep(2500);
const shortsTab = await state();
console.log('shorts tab:', JSON.stringify(shortsTab));
check('the button is there on the Shorts tab too', shortsTab.present && shortsTab.onScreen, shortsTab);
check('and still shows the tag', /★\s*1/.test(shortsTab.text || ''), shortsTab.text);

// ---- the /channel/UC… form ----------------------------------------------
await page.navigate('https://www.youtube.com/channel/UCUi4aspUAMcEG5ZEdnOrBQg/videos', { settle: 7000 });
await sleep(4000);
await useWorld();
await sleep(2500);
const byId = await state();
console.log('channel/UC form:', JSON.stringify(byId));
check('the button works on /channel/UC… pages', byId.present && /★\s*1/.test(byId.text || ''), byId);

page.ws.close();
process.exit(process.exitCode || 0);
