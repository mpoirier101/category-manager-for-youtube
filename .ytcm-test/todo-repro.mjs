/**
 * Reproduce: notification dropdown and search suggestions while a category
 * view is open, plus the queue during a fullscreen transition.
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
const click = async (selector) => {
  const pt = await w(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!pt) return false;
  await page.clickAt(pt.x, pt.y);
  return true;
};

await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 8000 });
await sleep(4000);
await useWorld();
await sleep(1500);

// open a category
const item = await w(`(() => {
  const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find((l) => !/All channels/.test(l.innerText));
  if (!li) return null;
  const r = li.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, name: li.innerText };
})()`);
console.log('category to open:', JSON.stringify(item));
if (item) await page.clickAt(item.x, item.y);
await sleep(6000);
await useWorld();
await sleep(1500);

// ---- 1. notification dropdown -------------------------------------------
await click('ytd-notification-topbar-button-renderer button, #notification-button');
await sleep(2500);
const notes = await w(`(() => {
  const popup = document.querySelector('ytd-popup-container tp-yt-iron-dropdown');
  const view = document.getElementById('ytcm-main-view');
  const rect = popup ? popup.getBoundingClientRect() : null;
  const style = popup ? getComputedStyle(popup) : null;
  return {
    popupFound: !!popup,
    popupRect: rect ? { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.width), h: Math.round(rect.height) } : null,
    popupZ: style ? style.zIndex : null,
    popupVisibility: style ? style.visibility : null,
    viewZ: view ? getComputedStyle(view).zIndex : null,
    viewRect: view ? Math.round(view.getBoundingClientRect().width) : null,
  };
})()`);
console.log('notifications:', JSON.stringify(notes));
await shot('01-notifications.png');

// close it
await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await sleep(1200);

// ---- 2. search suggestions ----------------------------------------------
await click('ytd-searchbox #search');
await sleep(800);
await page.send('Input.insertText', { text: 'lofi' });
await sleep(2500);
const search = await w(`(() => {
  const sugg = document.querySelector('ytd-searchbox-spt #search');
  const box = document.querySelector('ytd-searchbox-spt');
  const view = document.getElementById('ytcm-main-view');
  const r = box ? box.getBoundingClientRect() : null;
  return {
    suggestionBox: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null,
    viewZ: view ? getComputedStyle(view).zIndex : null,
    suggZ: box ? getComputedStyle(box).zIndex : null,
  };
})()`);
console.log('search:', JSON.stringify(search));
await shot('02-search.png');

console.log('done');
page.ws.close();
process.exit(0);
