/**
 * The Categories section must never be injected into the page body (it used to
 * land below the video); the queue must stay on screen in narrow layouts too.
 */
import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
await page.activate();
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

const state = () => w(`(() => {
  const sb = document.getElementById('ytcm-sidebar-section');
  const p = document.getElementById('ytcm-queue-panel');
  const guide = sb ? sb.closest('ytd-guide-renderer, tp-yt-app-drawer, #guide') : null;
  const player = document.querySelector('#movie_player');
  const r = p ? p.getBoundingClientRect() : null;
  return {
    width: window.innerWidth,
    sidebar: sb ? { inGuide: !!guide, w: Math.round(sb.getBoundingClientRect().width),
                    top: Math.round(sb.getBoundingClientRect().top) } : null,
    panel: p ? { parent: p.parentElement.id, top: Math.round(r.top), w: Math.round(r.width),
                 onScreen: r.top >= 0 && r.top < window.innerHeight && r.width > 0 } : null,
    playerBottom: player ? Math.round(player.getBoundingClientRect().bottom) : null,
  };
})()`);

for (const width of [1440, 1100, 1000, 850]) {
  await page.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  await page.navigate('https://www.youtube.com/watch?v=' + A, { settle: 6000 });
  await sleep(3000);
  await useWorld();
  if (width === 1440) {
    await w(`(async () => {
      const items = [
        { id: '${A}', title: 'one', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() },
        { id: 'S-4hwfyK-XQ', title: 'two', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() },
      ];
      await chrome.storage.local.set({ ytcm_queue_v1: { id: 'q_narrow', title: 'NARROW', categoryId: null, items, index: 0, active: true, startedAt: Date.now(), autonavDisabled: false } });
    })()`);
  }
  await sleep(4500);

  const info = await state();
  console.log(width + 'px:', JSON.stringify(info));
  check(`${width}px: Categories section stays inside the guide`,
    !info.sidebar || info.sidebar.inGuide === true, info.sidebar);
  check(`${width}px: the queue panel is on screen`,
    !info.panel || info.panel.onScreen === true, info.panel);

  writeFileSync(`screens/narrow-${width}.png`, Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
}

page.ws.close();
process.exit(process.exitCode || 0);
