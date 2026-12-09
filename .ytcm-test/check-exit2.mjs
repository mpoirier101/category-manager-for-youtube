import { attachPage, sleep } from './lib.mjs';
const page = await attachPage(() => true);
await page.activate();
const w = async (e) => page.evaluate(e, (await page.resolveContentContext()) ?? page.contentContext());
await w(`document.exitFullscreen && document.exitFullscreen()`);
await sleep(2500);
const after = await w(`(() => {
  const panel = document.getElementById('ytcm-queue-panel');
  const r = panel ? panel.getBoundingClientRect() : null;
  return {
    fullscreen: !!document.fullscreenElement,
    attr: document.documentElement.hasAttribute('data-ytcm-fullscreen'),
    panelDisplay: panel ? getComputedStyle(panel).display : null,
    panelVisible: r ? r.width > 0 : false,
    stillInQueue: !!panel,
  };
})()`);
console.log('after exitFullscreen:', JSON.stringify(after));
page.ws.close(); process.exit(0);
