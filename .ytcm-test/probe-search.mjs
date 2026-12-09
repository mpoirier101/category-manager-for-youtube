import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';
const page = await attachPage(() => true);
await page.activate();
await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const use = async () => { for (let i=0;i<60;i++){ if (await page.resolveContentContext()) return true; await sleep(400);} return false; };
const w = async (e) => page.evaluate(e, (await page.resolveContentContext()) ?? page.contentContext());
await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 7000 });
await sleep(3500); await use();

const info = await w(`(() => {
  const mast = document.querySelector('ytd-masthead');
  const inputs = [...document.querySelectorAll('input')].map((i) => {
    const r = i.getBoundingClientRect();
    return { id: i.id, type: i.type, w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y), tag: i.tagName.toLowerCase() };
  }).filter((i) => i.w > 50 && i.h > 10);
  const searchish = [...document.querySelectorAll('*')].filter((el) => /search/i.test(el.id) || /search/i.test(el.tagName)).slice(0, 12)
    .map((el) => ({ tag: el.tagName.toLowerCase(), id: el.id }));
  return { hasMasthead: !!mast, inputs: inputs.slice(0, 6), searchish };
})()`);
console.log(JSON.stringify(info, null, 1));
page.ws.close(); process.exit(0);
