import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';
const page = await attachPage(() => true);
await page.activate();
await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 7000 });
await sleep(3000);
let ctx = null;
for (let i = 0; i < 40 && !ctx; i += 1) { ctx = await page.resolveContentContext(); if (!ctx) await sleep(500); }
console.log('context:', !!ctx);
const id = await page.evaluate('chrome.runtime.id', ctx ?? undefined);
await page.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 480, deviceScaleFactor: 2, mobile: false });
await page.navigate(`chrome-extension://${id}/popup.html`, { settle: 2500 });
await sleep(2000);
const info = await page.evaluate(`(() => ({
  links: [...document.querySelectorAll('.links a')].map((a) => a.textContent.trim() + ' -> ' + a.href),
  filters: document.querySelectorAll('input[type=checkbox]').length,
  status: (document.getElementById('status') || {}).textContent,
}))()`);
console.log(JSON.stringify(info, null, 1));
writeFileSync('screens/store/04-popup-raw.png', Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
console.log('popup re-captured');
page.ws.close(); process.exit(0);
