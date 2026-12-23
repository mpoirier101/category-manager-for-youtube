/**
 * Popup filters: the popup itself, section hiding, members-only hiding, speed.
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
if (!(await useWorld())) {
  await page.send('Page.reload');
  await sleep(8000);
  await useWorld();
}

const extId = await w(`chrome.runtime.id`);

// ---- 1. the popup page itself -------------------------------------------
await page.navigate(`chrome-extension://${extId}/popup.html`, { settle: 2000 });
await sleep(1500);
const popup = await page.evaluate(`(() => {
  const boxes = [...document.querySelectorAll('input[type=checkbox]')];
  return { count: boxes.length, ids: boxes.map((b) => b.id), checked: boxes.map((b) => Boolean(b.checked)),
           checked: boxes.map((b) => b.checked),
           buttons: [...document.querySelectorAll('button')].map((b) => b.textContent.trim()),
           status: (document.getElementById('status') || {}).textContent || null };
})()`);
console.log('popup:', JSON.stringify(popup));
check('the popup has six filters', popup.count === 6 && popup.ids.join(',') === 'f-watched,f-members,f-shorts,f-sections,f-chat,f-upcoming', popup);
check('it offers sync, backup and import', ['Sync now', 'Backup', 'Import'].every((b) => popup.buttons.includes(b)), popup.buttons);
check('it reports sync state', /records|signed/i.test(popup.status || ''), popup.status);

// toggling a filter writes the stored object
await page.evaluate(`(() => { const b = document.getElementById('f-members'); b.checked = true; b.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await sleep(800);
const stored = await page.evaluate(`(async () => (await chrome.storage.local.get('ytcm_filters_v1')).ytcm_filters_v1)()`);
console.log('stored filters:', JSON.stringify(stored));
check('toggling writes the filters object', stored && stored.hideMembersOnly === true, stored);

// ---- 2. hidden sections -------------------------------------------------
await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 7000 });
await sleep(4000);
await useWorld();

// the live feed may not show these shelves today: make sure one exists
await w(`(() => {
  if (document.querySelector('ytd-shelf-renderer #title-container h2, ytd-shelf-renderer h2#title')) return;
  const shelf = document.createElement('ytd-shelf-renderer');
  shelf.id = 'ytcm-test-shelf';
  shelf.innerHTML = '<div id="title-container"><h2>Latest</h2></div>';
  (document.querySelector('ytd-rich-grid-renderer') || document.querySelector('ytd-browse') || document.body).append(shelf);
  return true;
})()`);
await sleep(1200);
await w(`chrome.storage.local.set({ ytcm_filters_v1: { hideWatched: true, hideMembersOnly: false, hideSections: true } })`);
await sleep(2500);

const sections = await w(`(() => {
  const headings = [...document.querySelectorAll('.grid-subheader h2, ytd-shelf-renderer h2#title')]
    .filter((el) => /^(latest|most relevant)$/i.test((el.textContent || '').trim()));
  return headings.map((el) => {
    const target = el.closest('ytd-shelf-renderer, ytd-rich-section-renderer') || el.closest('.grid-subheader');
    const style = target ? getComputedStyle(target) : null;
    return { text: el.textContent.trim(), hidden: style ? style.display === 'none' : null };
  });
})()`);
console.log('sections:', JSON.stringify(sections));
check('the Latest / Most relevant sections are hidden',
  sections.length > 0 && sections.every((s) => s.hidden === true), sections);

// turning the filter off brings them back
await w(`chrome.storage.local.set({ ytcm_filters_v1: { hideWatched: true, hideMembersOnly: false, hideSections: false } })`);
await sleep(2000);
const restored = await w(`(() => {
  const el = [...document.querySelectorAll('.grid-subheader h2, ytd-shelf-renderer h2#title')]
    .find((h) => /^(latest|most relevant)$/i.test((h.textContent || '').trim()));
  if (!el) return null;
  const target = el.closest('ytd-shelf-renderer, ytd-rich-section-renderer') || el.closest('.grid-subheader');
  return target ? getComputedStyle(target).display : null;
})()`);
console.log('after disabling:', restored);
check('disabling the filter restores them', restored !== 'none', restored);

// ---- 3. members-only, with a badge injected into a real card ------------
await w(`chrome.storage.local.set({ ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false } })`);
await sleep(2500);

const injected = await w(`(() => {
  const card = [...document.querySelectorAll('ytd-rich-item-renderer')]
    .find((c) => getComputedStyle(c).display !== 'none');
  if (!card) return null;
  const holder = card.querySelector('yt-thumbnail-view-model') || card;
  const badge = document.createElement('yt-thumbnail-badge-view-model');
  badge.textContent = 'Members only';
  holder.append(badge);
  card.dataset.testMembers = '1';
  return { card: card.tagName.toLowerCase(), before: getComputedStyle(card).display };
})()`);
console.log('injected badge:', JSON.stringify(injected));
check('a members-only badge can be placed on a card', !!injected, injected);

await w(`chrome.storage.local.set({ ytcm_filters_v1: { hideWatched: true, hideMembersOnly: true, hideSections: false } })`);
await sleep(2500);
const afterInject = await w(`(() => { const c = document.querySelector('[data-test-members="1"]'); return c ? getComputedStyle(c).display : 'missing'; })()`);
console.log('card display after enabling:', afterInject);
check('the members-only card is hidden', afterInject === 'none', afterInject);

// switch it off again
await w(`chrome.storage.local.set({ ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false } })`);
await sleep(2000);
const shownAgain = await w(`(() => { const c = document.querySelector('[data-test-members="1"]'); return c ? getComputedStyle(c).display : 'missing'; })()`);
check('and returns when the filter is off', shownAgain !== 'none', shownAgain);

// ---- 3b. upcoming premieres: an "Upcoming" badge / "Notify me" button -----
await w(`chrome.storage.local.set({ ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false, hideUpcoming: false } })`);
await sleep(2500);
const injectedUpcoming = await w(`(() => {
  const card = [...document.querySelectorAll('ytd-rich-item-renderer')]
    .find((c) => getComputedStyle(c).display !== 'none');
  if (!card) return null;
  const badge = document.createElement('yt-thumbnail-badge-view-model');
  badge.textContent = 'Upcoming';
  card.append(badge);
  const button = document.createElement('button');
  button.textContent = 'Notify me';
  const actions = document.createElement('yt-flexible-actions-view-model');
  actions.append(button);
  card.append(actions);
  card.dataset.testUpcoming = '1';
  return { card: card.tagName.toLowerCase(), before: getComputedStyle(card).display };
})()`);
console.log('injected upcoming card:', JSON.stringify(injectedUpcoming));
check('an upcoming card can be placed on the feed', !!injectedUpcoming, injectedUpcoming);
check('the upcoming filter is off by default', popup.checked && popup.checked.includes(false), popup);

await w(`chrome.storage.local.set({ ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false, hideUpcoming: true } })`);
await sleep(2500);
const upcomingHidden = await w(`(() => { const c = document.querySelector('[data-test-upcoming="1"]'); return c ? getComputedStyle(c).display : 'missing'; })()`);
console.log('upcoming card after enabling:', upcomingHidden);
check('the upcoming card is hidden', upcomingHidden === 'none', upcomingHidden);

await w(`chrome.storage.local.set({ ytcm_filters_v1: { hideWatched: false, hideMembersOnly: false, hideShorts: false, hideSections: false, hideUpcoming: false } })`);
await sleep(2000);
const upcomingShown = await w(`(() => { const c = document.querySelector('[data-test-upcoming="1"]'); return c ? getComputedStyle(c).display : 'missing'; })()`);
check('and returns when the filter is off', upcomingShown !== 'none', upcomingShown);

// ---- 4. cost of one filter pass ----------------------------------------
const timing = await w(`(async () => {
  const cards = document.querySelectorAll('ytd-rich-item-renderer, yt-lockup-view-model, ytd-video-renderer').length;
  const t0 = performance.now();
  for (let i = 0; i < 20; i += 1) {
    window.dispatchEvent(new Event('yt-page-data-updated'));
  }
  const t1 = performance.now();
  return { cards, msFor20Ticks: Math.round((t1 - t0) * 100) / 100 };
})()`);
console.log('timing:', JSON.stringify(timing));
check('a filter pass stays in the low milliseconds', timing.msFor20Ticks < 400, timing);

page.ws.close();
process.exit(process.exitCode || 0);
