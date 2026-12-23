/**
 * The popup's day window: it exists, writes the setting, and the category
 * subtitle follows it. The changelog link lives in the same popup footer.
 */
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
await page.activate();
await page.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });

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
    ytcm_data_v2: {
      categories: [{ id: 'cat_days', name: 'DAYS', createdAt: now, updatedAt: now }],
      channels: { 'id:UCSJ4gkVC6NrvII8umztf0Ow': { id: 'UCSJ4gkVC6NrvII8umztf0Ow', handle: null, name: 'Lofi Girl', categoryIds: ['cat_days'], fetchedAt: 0, updatedAt: now } },
    },
    ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false, hideLiveChat: true },
    ytcm_settings_v1: { days: 30 },
  });
})()`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();
await sleep(1500);

const contentId = await w(`chrome.runtime.id`);
await page.navigate(`chrome-extension://${contentId}/popup.html`, { settle: 2500 });
await sleep(1500);

const popup = await page.evaluate(`(() => {
  const days = document.getElementById('days');
  const links = [...document.querySelectorAll('.links a')].map((a) => a.textContent.trim());
  return { hasDays: !!days, value: days ? days.value : null,
           min: days ? days.min : null, max: days ? days.max : null,
           links, changelogHref: (document.querySelector('.links a[href*="CHANGELOG"]') || {}).href || null };
})()`);
console.log('popup:', JSON.stringify(popup));
check('the popup has a day-window field', popup.hasDays && popup.value === '30', popup);
check('it is bounded 1..365', popup.min === '1' && popup.max === '365', popup);
check('the popup links to the changelog', (popup.links || []).includes('Changelog') && /CHANGELOG\.md$/.test(popup.changelogHref || ''), popup);

// change it to 7 through the field itself
await page.evaluate(`(() => {
  const days = document.getElementById('days');
  days.value = '7';
  days.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await sleep(1200);
const stored = await page.evaluate(`chrome.storage.local.get('ytcm_settings_v1')`);
console.log('stored settings:', JSON.stringify(stored));
check('the popup writes the setting', stored.ytcm_settings_v1 && stored.ytcm_settings_v1.days === 7, stored);

// out-of-range clamps
await page.evaluate(`(() => {
  const days = document.getElementById('days');
  days.value = '9999';
  days.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
await sleep(1000);
const clamped = await page.evaluate(`chrome.storage.local.get('ytcm_settings_v1')`);
check('an out-of-range value is clamped', clamped.ytcm_settings_v1 && clamped.ytcm_settings_v1.days === 365, clamped);

// back to YouTube with 7 days, open the category, read the subtitle
await page.evaluate(`chrome.storage.local.set({ ytcm_settings_v1: { days: 7 } })`);
await sleep(500);
await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 7000 });
await sleep(3000);
await useWorld();
await sleep(1200);
const catPt = await w(`(() => {
  const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find((l) => /DAYS/.test(l.innerText));
  if (!li) return null;
  const r = li.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
if (catPt) await page.clickAt(catPt.x, catPt.y);
for (let i = 0; i < 40; i += 1) {
  await sleep(1000);
  if (await w(`!!document.querySelector('.ytcm-view-subtitle') && !/Loading/.test(document.querySelector('.ytcm-view-subtitle').textContent)`)) break;
}
await sleep(1000);
const view = await w(`(() => ({ subtitle: (document.querySelector('.ytcm-view-subtitle') || {}).textContent || null, days: YTCM.getWindowDays() }))()`);
console.log('category view:', JSON.stringify(view));
check('the content script reads the new window', view.days === 7, view);
check('the subtitle follows it', /last 7 days/.test(view.subtitle || ''), view.subtitle);

// leave the profile on the default window
await w(`chrome.storage.local.set({ ytcm_settings_v1: { days: 30 } })`);
await sleep(500);

page.ws.close();
process.exit(process.exitCode || 0);
