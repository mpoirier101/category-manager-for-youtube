import { attachPage, sleep } from './lib.mjs';
const page = await attachPage(() => true);
await page.activate();
const use = async () => { for (let i=0;i<40;i++){ if (await page.resolveContentContext()) return true; await sleep(400);} return false; };
const w = async (e) => page.evaluate(e, (await page.resolveContentContext()) ?? page.contentContext());
await use();
const before = await w(`(() => ({
  fullscreen: !!document.fullscreenElement,
  attr: document.documentElement.hasAttribute('data-ytcm-fullscreen'),
}))()`);
console.log('while fullscreen:', JSON.stringify(before));
await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
await sleep(2500);
const after = await w(`(() => {
  const panel = document.getElementById('ytcm-queue-panel');
  const r = panel ? panel.getBoundingClientRect() : null;
  return {
    fullscreen: !!document.fullscreenElement,
    attr: document.documentElement.hasAttribute('data-ytcm-fullscreen'),
    panelVisible: r ? (r.width > 0 && getComputedStyle(panel).display !== 'none') : false,
  };
})()`);
console.log('after exit:', JSON.stringify(after));
page.ws.close(); process.exit(0);
