import { writeFileSync } from 'node:fs';
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
await page.activate();

async function useWorld() {
  for (let i = 0; i < 60; i += 1) { if (await page.resolveContentContext()) return true; await sleep(400); }
  return false;
}
async function w(expression) {
  const ctx = (await page.resolveContentContext()) ?? page.contentContext();
  return page.evaluate(expression, ctx ?? undefined);
}
const geom = () => w(`(() => {
  const player = document.querySelector('#movie_player') || document.querySelector('ytd-player');
  const panel = document.getElementById('ytcm-queue-panel');
  if (!player || !panel) return null;
  const p = player.getBoundingClientRect(), q = panel.getBoundingClientRect();
  return { parent: panel.parentElement.id, panelWidth: Math.round(q.width),
           overlaps: q.left < p.right - 4, gap: Math.round(q.left - p.right), videoWidth: Math.round(p.width) };
})()`);

const A = '4t4AQ15yj1M', B = 'TSfKPBQYJ8I';
await page.navigate('https://www.youtube.com/watch?v=' + A, { settle: 5000 });
await sleep(3000);
await useWorld();
await w(`(async () => {
  const items = [ { id: '${A}', title: 'one', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() },
                  { id: '${B}', title: 'two', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() } ];
  await chrome.storage.local.set({ ytcm_queue_v1: { id: 'q_col', title: 'Music', categoryId: null, items, index: 0, active: true, startedAt: Date.now(), autonavDisabled: false } });
})()`);
await sleep(4000);

const normal = await geom();
check('normal view: panel in the real column', normal.parent === 'secondary-inner' && !normal.overlaps, normal);

await page.evaluate(`(() => { const s = document.createElement('style'); s.id = 'hide'; s.textContent = '#secondary{visibility:hidden !important}'; document.head.appendChild(s); })()`);
await sleep(6000);
const fixed = await geom();
console.log('flex column:', JSON.stringify(fixed));
check('panel becomes a fixed-width column beside the player', fixed.parent === 'columns' && fixed.panelWidth <= 340, fixed);
check('no overlap with the video', !fixed.overlaps && fixed.gap > 0, fixed);

const shot = await page.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('screens/queue-column.png', Buffer.from(shot.data, 'base64'));

await page.evaluate(`document.getElementById('hide').remove()`);
await sleep(6000);
const back = await geom();
check('returns to the real column afterwards', back.parent === 'secondary-inner', back);

page.ws.close();
process.exit(process.exitCode || 0);
