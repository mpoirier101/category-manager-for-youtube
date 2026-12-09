/**
 * Verify the layering fixes: notification dropdown and search suggestions must
 * be visible while a category view is open.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';

const OUT = 'screens/todo';
mkdirSync(OUT, { recursive: true });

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
async function shot(name) {
  const data = await page.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${OUT}/${name}`, Buffer.from(data.data, 'base64'));
  console.log('captured', name);
}

await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 8000 });
await sleep(4000);
await useWorld();
await sleep(1500);

const item = await w(`(() => {
  const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find((l) => !/All channels/.test(l.innerText));
  if (!li) return null;
  const r = li.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
if (item) await page.clickAt(item.x, item.y);
await sleep(6000);
await useWorld();
await sleep(1500);

// ---- notifications -------------------------------------------------------
const bell = await w(`(() => {
  const el = document.querySelector('ytd-notification-topbar-button-renderer');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
if (bell) await page.clickAt(bell.x, bell.y);
await sleep(2500);

const notes = await w(`(() => {
  const popup = document.querySelector('ytd-popup-container tp-yt-iron-dropdown');
  const view = document.getElementById('ytcm-main-view');
  if (!popup) return { popup: false, viewZ: view ? getComputedStyle(view).zIndex : null };
  const r = popup.getBoundingClientRect();
  // what is actually on top at the popup's centre?
  const cx = r.left + r.width / 2;
  const cy = r.top + Math.min(120, r.height / 2);
  const top = document.elementFromPoint(cx, cy);
  return {
    popup: true,
    visible: getComputedStyle(popup).visibility === 'visible' && r.width > 200,
    topmostInsidePopup: !!top && !!top.closest('ytd-popup-container'),
    topmostTag: top ? top.tagName.toLowerCase() : null,
    viewZ: view ? getComputedStyle(view).zIndex : null,
  };
})()`);
console.log('notifications:', JSON.stringify(notes));
await shot('03-notifications-fixed.png');

await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await sleep(1200);

// ---- search suggestions --------------------------------------------------
const box = await w(`(() => {
  const el = document.querySelector('ytd-searchbox input, ytd-searchbox #search, input#search');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
console.log('search input:', JSON.stringify(box));
if (box) {
  await page.clickAt(box.x, box.y);
  await sleep(700);
  await page.send('Input.insertText', { text: 'lofi girl' });
  await sleep(2500);
}

const sugg = await w(`(() => {
  const view = document.getElementById('ytcm-main-view');
  const cands = [...document.querySelectorAll('ytd-searchbox-spt, #search-suggestions, tp-yt-iron-dropdown')]
    .map((el) => {
      const r = el.getBoundingClientRect();
      return { tag: el.tagName.toLowerCase(), id: el.id, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
    })
    .filter((c) => c.w > 100 && c.h > 40);
  return { viewZ: view ? getComputedStyle(view).zIndex : null, candidates: cands.slice(0, 4) };
})()`);
console.log('search suggestions:', JSON.stringify(sugg));
await shot('04-search-fixed.png');

console.log('done');
page.ws.close();
process.exit(0);
