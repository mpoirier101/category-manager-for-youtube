/**
 * The panel must survive a hidden right column (what another extension does)
 * by falling back to a floating panel, and move back when the column returns.
 */
import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
await page.activate();

async function useWorld() {
  for (let i = 0; i < 60; i += 1) {
    const ctx = page.contentContext();
    if (ctx && (await page.evaluate("typeof YTCM === 'object' && !!chrome.storage", ctx).catch(() => false))) return true;
    await sleep(400);
  }
  return false;
}
async function w(expression) {
  try {
    return await page.evaluate(expression, page.contentContext());
  } catch (e) {
    if (!/context/i.test(e.message)) throw e;
    await useWorld();
    return page.evaluate(expression, page.contentContext());
  }
}

const A = '4t4AQ15yj1M';
const B = 'TSfKPBQYJ8I';

await page.navigate('https://www.youtube.com/watch?v=' + A, { settle: 5000 });
await sleep(3000);
await useWorld();
await w(
  `(async () => {
    const items = [
      { id: '${A}', title: 'one', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() },
      { id: '${B}', title: 'two', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() },
    ];
    await chrome.storage.local.set({ ytcm_queue_v1: { id: 'q_float', title: 'Music', categoryId: null, items, index: 0, active: true, startedAt: Date.now(), autonavDisabled: false } });
  })()`
);
await sleep(4000);

const visible = async () => {
  const info = await w(`(() => { const p = document.getElementById('ytcm-queue-panel');
    if (!p) return { present: false };
    const r = p.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width/2, r.top + 20);
    return { present: true, parent: p.parentElement.id, width: Math.round(r.width), height: Math.round(r.height),
             floating: p.classList.contains('ytcm-qp-floating'),
             onTop: !!hit && (hit === p || p.contains(hit)) }; })()`);
  return info;
};

const normal = await visible();
console.log('normal:', JSON.stringify(normal));
check('panel renders in the right column', normal.present && normal.parent === 'secondary-inner' && normal.width > 200, normal);

// simulate another extension hiding the right column
await page.evaluate(`(() => {
  const s = document.createElement('style');
  s.id = 'ytcm-test-hide-secondary';
  s.textContent = '#secondary{visibility:hidden !important}';
  document.head.appendChild(s);
  return true;
})()`);
await sleep(5000);
const floated = await visible();
console.log('column hidden:', JSON.stringify(floated));
check('panel falls back to a floating host', floated.present && floated.parent === 'ytcm-queue-float', floated);
check('and it is actually visible', floated.width > 150 && floated.onTop, floated);

const geometry = await w(`(() => {
  const player = document.querySelector('#movie_player') || document.querySelector('ytd-player');
  const panel = document.getElementById('ytcm-queue-panel');
  if (!player || !panel) return null;
  const p = player.getBoundingClientRect(), q = panel.getBoundingClientRect();
  return { videoRight: Math.round(p.right), panelLeft: Math.round(q.left), panelWidth: Math.round(q.width),
           gap: Math.round(window.innerWidth - p.right), overlaps: q.left < p.right - 1 };
})()`);
console.log('geometry:', JSON.stringify(geometry));
check('panel does not overlap the video when there is room', !!geometry && !geometry.overlaps, geometry);

const shot = await page.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('screens/queue-floating.png', Buffer.from(shot.data, 'base64'));

// column comes back
await page.evaluate(`document.getElementById('ytcm-test-hide-secondary').remove()`);
await sleep(5000);
const back = await visible();
console.log('column back:', JSON.stringify(back));
check('panel returns to the right column', back.present && back.parent === 'secondary-inner', back);

page.ws.close();
process.exit(process.exitCode || 0);
