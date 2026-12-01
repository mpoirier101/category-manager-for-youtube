import { writeFileSync } from 'node:fs';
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

console.log('signed in?', await page.evaluate(`!!document.querySelector('#avatar-btn')`));

// ---- 1. watched cards hidden in the feed --------------------------------
await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 5000 });
await sleep(2000);
await useWorld();
await w(`chrome.storage.local.set({ ytcm_hide_watched: true })`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();

const feed = await w(`(() => {
  const cards = [...document.querySelectorAll("ytd-rich-item-renderer, yt-video-renderer, yt-lockup-view-model, ytd-video-renderer")];
  const outermost = cards.filter(c => !(c.parentElement && c.parentElement.closest("ytd-rich-item-renderer, ytd-video-renderer, yt-lockup-view-model")));
  const hidden = outermost.filter(c => c.dataset.ytcmHidden === "1");
  return { total: outermost.length, hidden: hidden.length,
           hiddenPcts: hidden.slice(0, 5).map(c => {
             const seg = c.querySelector(".ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment");
             return seg ? seg.style.width : null;
           }) };
})()`);
console.log('feed:', JSON.stringify(feed));
check('some watched cards are hidden in the feed', feed.hidden > 0, feed);
check('hidden cards are past the 10% threshold', feed.hiddenPcts.every((p) => parseFloat(p) > 10), feed.hiddenPcts);

// ---- 2. + Tag beside Subscribe -----------------------------------------
await page.navigate('https://www.youtube.com/watch?v=d3QQHqRmvH4', { settle: 5000 });
await sleep(5000);
await useWorld();
const button = await w(`(() => {
  const btn = document.getElementById('ytcm-watch-tag');
  const sub = document.querySelector('ytd-watch-metadata #subscribe-button');
  if (!btn) return { present: false };
  const r = btn.getBoundingClientRect();
  return { present: true, label: btn.textContent, parent: btn.parentElement.id,
           afterSubscribe: !!(sub && sub.nextElementSibling === btn),
           visible: r.width > 0 && r.height > 0 };
})()`);
console.log('watch button:', JSON.stringify(button));
check('the tag button exists on the watch page', button.present && button.visible, button);
check('it sits right after the Subscribe button', button.afterSubscribe === true, button);
check('it shows a tag label (+ Tag or a star count)', /^(\+ Tag|\u2605 \d+)$/.test(button.label.trim()), button.label);

// ---- 3. All channels (feed) from a watch page --------------------------
const hamburger = await w(`(() => { const b = document.querySelector('ytd-masthead #guide-button'); if (!b) return null;
  const r = b.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
if (hamburger) { await page.clickAt(hamburger.x, hamburger.y); await sleep(1600); }

const item = await w(`(() => { const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find(l => /All channels/.test(l.innerText));
  if (!li) return null; const r = li.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
check('the All channels (feed) item is present', !!item, item);
const before = await page.evaluate('location.href');
if (item) await page.clickAt(item.x, item.y);
await sleep(6000);
const after = await page.evaluate('location.href');
console.log('feed click:', { before: before.slice(-20), after: after.slice(-20) });
check('clicking it leaves the watch page for the feed', after !== before && !after.includes('/watch'), after);
check('the feed renders', await w(`!!document.querySelector('ytd-browse') && document.querySelectorAll("ytd-rich-item-renderer, ytd-video-renderer, yt-lockup-view-model").length > 0`), null);

const shot = await page.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('screens/feed-filters.png', Buffer.from(shot.data, 'base64'));
console.log('screenshot -> screens/feed-filters.png');

page.ws.close();
process.exit(process.exitCode || 0);
