/**
 * Stop must clear the queue and return to the Subscriptions feed.
 */
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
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

await page.navigate('https://www.youtube.com/watch?v=' + A, { settle: 5000 });
await sleep(3000);
await useWorld();
await w(`(async () => {
  const items = [ { id: '${A}', title: 'one', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() },
                  { id: '${B}', title: 'two', channel: 'Lofi Girl', thumbnail: '', publishedAt: Date.now() } ];
  await chrome.storage.local.set({ ytcm_queue_v1: { id: 'q_stop', title: 'FUN', categoryId: null, items, index: 0, active: true, startedAt: Date.now(), autonavDisabled: false } });
})()`);
await sleep(4000);

const before = {
  url: await page.evaluate('location.href'),
  timeOrigin: await page.evaluate('Math.round(performance.timeOrigin)'),
  panel: await w(`(() => { const p = document.getElementById('ytcm-queue-panel'); return p ? p.querySelector('.ytcm-qp-count').textContent : null; })()`),
};
check('queue panel is up before Stop', before.panel === '1 / 2', before.panel);

const stopPt = await w(`(() => { const b = [...document.querySelectorAll('#ytcm-queue-panel .ytcm-qp-btn')].find(x => /Stop/.test(x.textContent));
  const r = b.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
await page.clickAt(stopPt.x, stopPt.y);
await sleep(6000);

const after = {
  url: await page.evaluate('location.href'),
  timeOrigin: await page.evaluate('Math.round(performance.timeOrigin)'),
  panel: await w(`!!document.getElementById('ytcm-queue-panel')`),
  queue: await w(`(async () => (await chrome.storage.local.get('ytcm_queue_v1')).ytcm_queue_v1 || null)()`),
  heading: await w(`(() => { const h = document.querySelector('ytd-browse #title, ytd-browse h1, ytd-feed-filter-chip-bar-renderer'); return h ? h.textContent.trim().slice(0, 40) : null; })()`),
};
console.log('after Stop:', JSON.stringify(after));

check('Stop navigates to the Subscriptions feed', after.url.includes('/feed/subscriptions'), after.url);
check('the queue panel is gone', after.panel === false, after.panel);
check('the queue was cleared', after.queue === null, after.queue);
check('the navigation did not reload the page', after.timeOrigin === before.timeOrigin, { before: before.timeOrigin, after: after.timeOrigin });

page.ws.close();
process.exit(process.exitCode || 0);
