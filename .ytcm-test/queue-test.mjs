/**
 * Queue behaviour, deterministic: a seeded two-item queue on a known video must
 * advance to the second item when the first one ends.
 */
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
await page.activate();
await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await page.send('Emulation.setFocusEmulationEnabled', { enabled: true });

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

const A = 'd3QQHqRmvH4';
const B = 'nx32Ue0AAA0';

await page.navigate('https://www.youtube.com/watch?v=' + A, { settle: 8000 });
await sleep(4000);
if (!(await useWorld())) {
  await page.send('Page.reload');
  await sleep(8000);
  await useWorld();
}

await w(`(async () => {
  await chrome.storage.local.remove(['ytcm_tombstones_v1']);
  const items = [
    { id: '${A}', title: 'first', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() },
    { id: '${B}', title: 'second', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() },
  ];
  await chrome.storage.local.set({ ytcm_queue_v1: {
    id: 'q_test', title: 'QUEUE', categoryId: null, items, index: 0,
    active: true, startedAt: Date.now(), autonavDisabled: false,
  } });
})()`);
await sleep(5000);

const panel = await w(`(() => {
  const p = document.getElementById('ytcm-queue-panel');
  if (!p) return null;
  const rows = [...p.querySelectorAll('.ytcm-qp-row')];
  return { count: p.querySelector('.ytcm-qp-count').textContent, rows: rows.length,
           current: rows.indexOf(p.querySelector('.ytcm-qp-row.current')), host: p.parentElement.id };
})()`);
console.log('panel:', JSON.stringify(panel));
check('the panel renders the queue', !!panel && panel.rows === 2, panel);
check('the first item is current', !!panel && panel.current === 0, panel);
check('it sits in the right column (or a deliberate fallback)', !!panel && ['secondary-inner', 'ytcm-queue-float', 'columns'].includes(panel.host), panel);

// Ads run on some videos and the extension deliberately ignores their end, so
// wait until playback is genuinely running (and skip anything skippable).
let ready = false;
for (let i = 0; i < 40; i += 1) {
  const state = await w(`(() => {
    const showing = !!document.querySelector('.ad-showing');
    if (showing) {
      const skip = document.querySelector('.ytp-ad-skip-button, .ytp-skip-ad-button, .ytp-skip-ad-button-modern, .ytp-ad-skip-button-modern');
      if (skip) skip.click();
    }
    const v = document.querySelector('#movie_player video.html5-main-video');
    return { showing, paused: v ? v.paused : null, time: v ? v.currentTime : null };
  })()`);
  if (!state.showing && state.paused === false && (state.time || 0) > 0) {
    ready = true;
    break;
  }
  await sleep(1500);
}
console.log('playback ready:', ready);

// the main player reports the first video finished
const dispatched = await w(`(() => {
  const player = document.getElementById('movie_player');
  const video = player && player.querySelector('video.html5-main-video');
  if (!video) return 'no-video';
  video.dispatchEvent(new Event('ended'));
  return 'sent';
})()`);
console.log('ended dispatched:', dispatched);
check('the main video exists to finish', dispatched === 'sent', dispatched);

for (let attempt = 0; attempt < 6; attempt += 1) {
  const url = await page.evaluate('location.href');
  if (url.includes(B)) break;
  const adShowing = await w(`!!document.querySelector('.ad-showing')`);
  if (!adShowing) {
    await w(`(() => {
      const v = document.querySelector('#movie_player video.html5-main-video');
      if (v) v.dispatchEvent(new Event('ended', { bubbles: true }));
    })()`);
  }
  await sleep(5000);
}

let moved = false;
for (let i = 0; i < 25; i += 1) {
  await sleep(1000);
  const url = await page.evaluate('location.href');
  if (url.includes(B)) {
    moved = true;
    break;
  }
}

const after = await w(`(async () => {
  const queue = (await chrome.storage.local.get('ytcm_queue_v1')).ytcm_queue_v1;
  const p = document.getElementById('ytcm-queue-panel');
  return { index: queue ? queue.index : null, url: location.href.split('v=')[1],
           count: p ? p.querySelector('.ytcm-qp-count').textContent : null };
})()`);
console.log('after the ended event:', JSON.stringify({ moved, ...after }));
check('playback moved to the second item', moved === true && after.url === B, after);
check('the queue index advanced', after.index === 1, after.index);
check('the panel shows 2 / 2', after.count === '2 / 2', after.count);

page.ws.close();
process.exit(process.exitCode || 0);
