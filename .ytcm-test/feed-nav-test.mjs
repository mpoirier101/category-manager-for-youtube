/**
 * All channels (feed) from a watch page: works normally, and still works when
 * YouTube ignores the in-place yt-navigate event (fallback path).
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

async function openDrawerAndClick() {
  const hamburger = await w(`(() => { const b = document.querySelector('ytd-masthead #guide-button'); if (!b) return null;
    const r = b.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
  if (!hamburger) throw new Error('no guide button');
  await page.clickAt(hamburger.x, hamburger.y);
  await sleep(2000);

  const item = await w(`(() => { const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find(l => /All channels/.test(l.innerText));
    if (!li) return null; const r = li.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
  if (!item) throw new Error('no All channels item');
  await page.clickAt(item.x, item.y);
}

// ---- normal path --------------------------------------------------------
await page.navigate('https://www.youtube.com/watch?v=d3QQHqRmvH4', { settle: 6000 });
await sleep(4000);
await useWorld();
const t0 = await page.evaluate('Math.round(performance.timeOrigin)');
await openDrawerAndClick();
await sleep(6000);
const url = await page.evaluate('location.href');
const t1 = await page.evaluate('Math.round(performance.timeOrigin)');
console.log('normal:', { url: url.slice(-24), reloaded: t0 !== t1 });
check('navigates to the home feed', url === 'https://www.youtube.com/', url);
check('without a page reload', t0 === t1, { t0, t1 });

// ---- fallback path: YouTube swallows the event --------------------------
await page.navigate('https://www.youtube.com/watch?v=d3QQHqRmvH4', { settle: 6000 });
await sleep(4000);
await useWorld();
await w(`(() => {
  const app = document.querySelector('ytd-app');
  if (!app) return false;
  app.__origDispatch = app.dispatchEvent.bind(app);
  app.dispatchEvent = () => true;   // pretend YouTube ignores it
  return true;
})()`);
await openDrawerAndClick();
await sleep(4000);
const fallbackUrl = await page.evaluate('location.href');
console.log('fallback:', fallbackUrl.slice(-24));
check('still reaches the feed when the event is ignored', fallbackUrl === 'https://www.youtube.com/', fallbackUrl);

page.ws.close();
process.exit(process.exitCode || 0);
