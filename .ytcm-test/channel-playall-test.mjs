/**
 * Channel "Videos" tab: Play all right of the sort chips, and "what you see is
 * what plays" - the visible grid, in the order YouTube shows it.
 */
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
await page.activate();
await page.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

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

await page.navigate('https://www.youtube.com/@TechFreezeOfficial/videos', { settle: 9000 });
await sleep(5000);
await useWorld();
await sleep(2500);

const placement = await w(`(() => {
  const btn = document.getElementById('ytcm-channel-playall');
  if (!btn) return { exists: false };
  const r = btn.getBoundingClientRect();
  const bar = btn.closest('chip-bar-view-model');
  const chips = [...document.querySelectorAll('chip-view-model')].map((c) => (c.textContent || '').trim());
  return { exists: true, inChipBar: !!bar, chips, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) };
})()`);
console.log('button:', JSON.stringify(placement));
check('the Play all button is on the channel Videos tab', placement.exists, placement);
check('it sits inside the chip bar with the sort chips', placement.inChipBar && placement.w > 0, placement);

const firstCard = await w(`(() => {
  const card = document.querySelector('ytd-rich-item-renderer');
  const link = card && card.querySelector('a[href*="/watch?v="]');
  return link ? (link.getAttribute('href').match(/[?&]v=([^&]+)/) || [])[1] : null;
})()`);

const pt = await w(`(() => {
  const b = document.getElementById('ytcm-channel-playall');
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
})()`);
if (pt) await page.clickAt(pt.x, pt.y);
await sleep(9000);
await useWorld();
await sleep(1500);

const started = await w(`(async () => {
  const q = (await chrome.storage.local.get('ytcm_queue_v1')).ytcm_queue_v1 || null;
  return { path: location.pathname + location.search,
           queue: q ? { title: q.title, count: q.items.length, first: q.items[0] && q.items[0].id, active: q.active } : null };
})()`);
console.log('after clicking:', JSON.stringify(started));
check('a queue was created from the visible videos', !!started.queue && started.queue.count >= 10, started.queue);
check('it starts with the first card shown', started.queue && started.queue.first === firstCard, { firstCard, started });
check('the queue is titled with the channel', started.queue && started.queue.title === 'TechFreeze', started.queue);
check('and playback moved to the first video', /\/watch\?v=/.test(started.path) && started.path.includes(started.queue.first), started.path);

page.ws.close();
process.exit(process.exitCode || 0);
