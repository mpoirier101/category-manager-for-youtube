import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';
const page = await attachPage((p) => p.url.includes('youtube.com'));
await page.activate();
await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await page.send('Page.reload');
await sleep(7000);
const use = async () => { for (let i=0;i<60;i++){ if (await page.resolveContentContext()) return true; await sleep(400);} return false; };
const w = async (e) => page.evaluate(e, (await page.resolveContentContext()) ?? page.contentContext());

await w(`(async () => {
  await chrome.storage.local.set({
    ytcm_data_v2: {
      categories: [{ id: 'cat_chip', name: 'CHIP', createdAt: Date.now() }],
      channels: { 'id:UCSJ4gkVC6NrvII8umztf0Ow': { id: 'UCSJ4gkVC6NrvII8umztf0Ow', handle: null, name: 'Lofi Girl', categoryIds: ['cat_chip'], fetchedAt: 0 } },
    },
    ytcm_hide_watched: false,
  });
})()`);
await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 6000 });
await sleep(6000); await use();
const cat = await w(`(() => { const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find(l => /CHIP/.test(l.innerText));
  const r = li.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
await page.clickAt(cat.x, cat.y);
for (let i=0;i<40;i++){ await sleep(1000); if (await w(`document.querySelectorAll('#ytcm-main-view .ytcm-card').length>0`)) break; }
await sleep(1500);
writeFileSync('screens/chips-grid.png', Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));

await page.navigate('https://www.youtube.com/watch?v=d3QQHqRmvH4', { settle: 7000 });
await sleep(6000); await use(); await sleep(2000);
writeFileSync('screens/chips-related.png', Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
console.log('captured both');
page.ws.close(); process.exit(0);
