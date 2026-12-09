/**
 * Reproduce: queue + fullscreen. Watches what happens to our panel when the
 * queue advances while fullscreen is active.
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

await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 8000 });
await sleep(4000);
await useWorld();
await sleep(1500);

// open a category and start Play all
const item = await w(`(() => {
  const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find((l) => /FAVORITES|WATCHLIST|AI/.test(l.innerText));
  if (!li) return null;
  const r = li.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
if (item) await page.clickAt(item.x, item.y);
await sleep(6000);
await useWorld();

const playAll = await w(`(() => {
  const btn = [...document.querySelectorAll('#ytcm-main-view button')].find((b) => /Play all/i.test(b.textContent));
  if (!btn) return null;
  const r = btn.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
console.log('play all:', JSON.stringify(playAll));
if (playAll) await page.clickAt(playAll.x, playAll.y);
await sleep(12000);
await useWorld();
await sleep(3000);

const state = await w(`(() => ({
  path: location.pathname,
  panel: !!document.getElementById('ytcm-queue-panel'),
  float: !!document.getElementById('ytcm-queue-float'),
}))()`);
console.log('after play all:', JSON.stringify(state));

// enter fullscreen with a real click (needs a user gesture)
await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const fsBtn = await w(`(() => {
  const b = document.querySelector('.ytp-fullscreen-button');
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
console.log('fullscreen button:', JSON.stringify(fsBtn));
if (fsBtn) await page.clickAt(fsBtn.x, fsBtn.y);
await sleep(2500);

const fs = await w(`(() => {
  const player = document.querySelector('#movie_player');
  const panel = document.getElementById('ytcm-queue-float') || document.getElementById('ytcm-queue-panel');
  const r = panel ? panel.getBoundingClientRect() : null;
  return {
    fullscreenElement: document.fullscreenElement ? document.fullscreenElement.tagName.toLowerCase() : null,
    playerClasses: player ? player.className : null,
    panelVisible: r ? (r.width > 0 && r.height > 0) : false,
    panelRect: r ? { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } : null,
    panelParent: panel ? panel.parentElement.tagName.toLowerCase() : null,
  };
})()`);
console.log('fullscreen state:', JSON.stringify(fs));
writeFileSync(`${OUT}/06-fullscreen-steady.png`, Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));

// advance the queue while fullscreen and sample what is on screen
for (let step = 0; step < 12; step += 1) {
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'N', code: 'KeyN', modifiers: 8, windowsVirtualKeyCode: 78 });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'N', code: 'KeyN', modifiers: 8, windowsVirtualKeyCode: 78 });
  await sleep(250);
  const probe = await w(`(() => {
    const panel = document.getElementById('ytcm-queue-float') || document.getElementById('ytcm-queue-panel');
    const r = panel ? panel.getBoundingClientRect() : null;
    return {
      fullscreenElement: document.fullscreenElement ? document.fullscreenElement.tagName.toLowerCase() : null,
      panelVisible: r ? (r.width > 0 && r.height > 0 && getComputedStyle(panel).display !== 'none') : false,
      path: location.pathname,
    };
  })()`);
  writeFileSync(`${OUT}/fs-step-${step}.png`, Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  console.log(`step ${step}:`, JSON.stringify(probe));
  await sleep(600);
}

console.log('done');
page.ws.close();
process.exit(0);
