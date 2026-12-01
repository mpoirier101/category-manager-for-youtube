/**
 * After Stop navigates to the Subscriptions feed, the Categories section must be
 * back in the guide.
 */
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage((p) => p.url.includes('youtube.com'));
await page.activate();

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

const A = '4t4AQ15yj1M';
const B = 'TSfKPBQYJ8I';

const sidebar = () =>
  w(`(() => {
    const s = document.getElementById('ytcm-sidebar-section');
    if (!s) return { present: false };
    const r = s.getBoundingClientRect();
    const host = document.querySelector('#guide-inner-content #sections, ytd-guide-renderer #sections, #sections');
    return { present: true, width: Math.round(r.width), height: Math.round(r.height),
             inGuide: !!host && host.contains(s),
             items: s.querySelectorAll('.ytcm-cat-item').length };
  })()`);

await page.navigate('https://www.youtube.com/watch?v=' + A, { settle: 5000 });
await sleep(3000);
await useWorld();
await w(`(async () => {
  const items = [ { id: '${A}', title: 'one', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() },
                  { id: '${B}', title: 'two', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() } ];
  await chrome.storage.local.set({ ytcm_queue_v1: { id: 'q_sb', title: 'FUN', categoryId: null, items, index: 0, active: true, startedAt: Date.now(), autonavDisabled: false } });
})()`);
await sleep(4000);

// expand the guide on the watch page so Stop lands on a page with a guide
const guideBtn = await w(`(() => { const b = document.querySelector('ytd-masthead #guide-button'); if (!b) return null;
  const r = b.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
if (guideBtn) {
  await page.clickAt(guideBtn.x, guideBtn.y);
  await sleep(1200);
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(600);
}

const stopPt = await w(`(() => { const b = [...document.querySelectorAll('#ytcm-queue-panel .ytcm-qp-btn')].find(x => /Stop/.test(x.textContent));
  if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
check('Stop button available', !!stopPt, stopPt);
await page.clickAt(stopPt.x, stopPt.y);
await sleep(3000);

check('Stop landed on the Subscriptions feed', (await page.evaluate('location.href')).includes('/feed/subscriptions'), await page.evaluate('location.href'));

let info = await sidebar();
for (let i = 0; i < 10 && !(info.present && info.inGuide && info.width > 0); i += 1) {
  await sleep(1000);
  info = await sidebar();
}
console.log('sidebar after Stop:', JSON.stringify(info));
check('Categories section is back in the guide', info.present && info.inGuide && info.width > 0, info);
check('it lists the categories', info.items >= 2, info.items);

const shot = await page.send('Page.captureScreenshot', { format: 'png' });
const { writeFileSync } = await import('node:fs');
writeFileSync('screens/sidebar-after-stop.png', Buffer.from(shot.data, 'base64'));
console.log('screenshot -> screens/sidebar-after-stop.png');

page.ws.close();
process.exit(process.exitCode || 0);
