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
  const input = [...document.querySelectorAll('input')].find((i) => i.getBoundingClientRect().width > 200);
  if (!input) return null;
  const r = input.getBoundingClientRect();
  return { x: r.left + r.width/2, y: r.top + r.height/2, w: Math.round(r.width) };
})()`);
console.log('visible search input:', JSON.stringify(box));
if (box) {
  await page.clickAt(box.x, box.y);
  await sleep(900);
  await page.send('Input.insertText', { text: 'lofi girl' });
  await sleep(3000);
}

const state = await w(`(() => {
  const view = document.getElementById('ytcm-main-view');
  // any large panel that appeared under the search box
  const panels = [...document.querySelectorAll('body *')]
    .map((el) => { const r = el.getBoundingClientRect(); return { el, r }; })
    .filter(({ r }) => r.width > 300 && r.height > 120 && r.top > 45 && r.top < 140 && r.left > 300)
    .map(({ el, r }) => ({ tag: el.tagName.toLowerCase(), id: el.id, cls: (el.className || '').toString().slice(0, 26),
                            x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }));
  const seen = new Set(); const uniq = [];
  for (const p of panels) { const k = p.tag + p.id + p.cls; if (!seen.has(k)) { seen.add(k); uniq.push(p); } }
  const first = uniq[0];
  const top = first ? document.elementFromPoint(first.x + 30, first.y + 30) : null;
  return {
    viewZ: view ? getComputedStyle(view).zIndex : null,
    panels: uniq.slice(0, 5),
    topmost: top ? top.tagName.toLowerCase() + ' ' + (top.className || '').toString().slice(0, 26) : null,
    topmostIsSearch: top ? !!top.closest('yt-searchbox, ytd-popup-container, #search-suggestions') : null,
  };
})()`);
console.log(JSON.stringify(state, null, 1));
writeFileSync('screens/todo/05-search-fixed.png', Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
console.log('captured');
page.ws.close(); process.exit(0);
