/**
 * Hide live chat: the filter hides the chat panel, and in fullscreen the panel
 * column collapses so the player fills the screen (no black gap on the right).
 */
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
await page.activate();
await page.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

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
const state = async () =>
  w(`(() => {
    const chat = document.querySelector('ytd-live-chat-frame');
    const player = document.querySelector('#movie_player');
    return {
      attr: document.documentElement.hasAttribute('data-ytcm-hide-chat'),
      chat: chat ? getComputedStyle(chat).display : null,
      playerW: player ? Math.round(player.getBoundingClientRect().width) : null,
      fullscreen: !!document.fullscreenElement,
    };
  })()`);

await page.navigate('https://www.youtube.com/watch?v=gCNeDWCI0vo', { settle: 9000 });
await sleep(5000);
await useWorld();
await sleep(3000);

const on = await state();
console.log('default:', JSON.stringify(on));
check('a live stream with chat is open', on.chat !== null, on);
check('Hide live chat is on by default', on.attr === true, on);
check('the chat panel is hidden', on.chat === 'none', on);

await w(`(async () => {
  const s = await chrome.storage.local.get('ytcm_filters_v1');
  await chrome.storage.local.set({ ytcm_filters_v1: { ...(s.ytcm_filters_v1 || {}), hideLiveChat: false } });
})()`);
await sleep(2500);
const off = await state();
console.log('filter off:', JSON.stringify(off));
check('switching it off shows the chat again', off.chat !== 'none' && off.attr === false, off);

await w(`(async () => {
  const s = await chrome.storage.local.get('ytcm_filters_v1');
  await chrome.storage.local.set({ ytcm_filters_v1: { ...(s.ytcm_filters_v1 || {}), hideLiveChat: true } });
})()`);
await sleep(2500);
const back = await state();
check('switching it on hides it again', back.chat === 'none' && back.attr === true, back);

const fsBtn = await w(`(() => {
  const b = document.querySelector('.ytp-fullscreen-button');
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
if (fsBtn) await page.clickAt(fsBtn.x, fsBtn.y);
await sleep(4000);
const full = await state();
console.log('fullscreen:', JSON.stringify(full));
check('fullscreen is active', full.fullscreen === true, full);
check('the chat is hidden in fullscreen', full.chat === 'none', full);
check('the player fills the screen (no gap)', full.playerW >= 1590, full);

page.ws.close();
process.exit(process.exitCode || 0);
