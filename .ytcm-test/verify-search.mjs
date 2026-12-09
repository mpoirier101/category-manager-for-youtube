import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';
const page = await attachPage(() => true);
await page.activate();
await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const use = async () => { for (let i=0;i<60;i++){ if (await page.resolveContentContext()) return true; await sleep(400);} return false; };
const w = async (e) => page.evaluate(e, (await page.resolveContentContext()) ?? page.contentContext());
await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 7000 });
await sleep(4000); await use(); await sleep(1200);

const item = await w(`(() => {
  const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find((l) => !/All channels/.test(l.innerText));
  if (!li) return null; const r = li.getBoundingClientRect();
  return { x: r.left + r.width/2, y: r.top + r.height/2 };
})()`);
if (item) await page.clickAt(item.x, item.y);
await sleep(6000); await use(); await sleep(1200);

const box = await w(`(() => {
  const el = document.querySelector('yt-searchbox input');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width/2, y: r.top + r.height/2 };
})()`);
console.log('search input:', JSON.stringify(box));
if (box) { await page.clickAt(box.x, box.y); await sleep(800); await page.send('Input.insertText', { text: 'lofi girl' }); await sleep(3000); }

const state = await w(`(() => {
  const view = document.getElementById('ytcm-main-view');
  const cands = [...document.querySelectorAll('yt-searchbox *, ytd-searchbox-spt, ytd-popup-container *')]
    .map((el) => { const r = el.getBoundingClientRect(); return { tag: el.tagName.toLowerCase(), id: el.id, cls: (el.className || '').toString().slice(0, 30), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })
    .filter((c) => c.w > 300 && c.h > 100 && c.y > 40 && c.y < 200);
  const seen = new Set(); const uniq = [];
  for (const c of cands) { const k = c.tag + c.id + c.cls; if (!seen.has(k)) { seen.add(k); uniq.push(c); } }
  const first = uniq[0];
  let top = null;
  if (first) top = document.elementFromPoint(first.x + 40, first.y + 40);
  return {
    viewZ: view ? getComputedStyle(view).zIndex : null,
    dropdowns: uniq.slice(0, 4),
    topmostAtDropdown: top ? top.tagName.toLowerCase() + '.' + (top.className || '').toString().slice(0, 24) : null,
    topmostInsideSearch: top ? !!top.closest('yt-searchbox, ytd-popup-container') : null,
  };
})()`);
console.log(JSON.stringify(state, null, 1));
writeFileSync('screens/todo/05-search-fixed.png', Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
console.log('captured');
page.ws.close(); process.exit(0);
