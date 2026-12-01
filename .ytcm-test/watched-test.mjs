/**
 * "Hide watched": filters videos with watch progress, toggleable, persisted.
 * Watch progress cannot be produced in a signed-out profile, so the data layer
 * is stubbed to mark every other video as partly watched.
 */
import { writeFileSync } from 'node:fs';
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

await page.navigate('https://www.youtube.com/', { settle: 2500 });
await sleep(2500);
if (!(await useWorld())) {
  await page.send('Page.reload');
  await sleep(6000);
  await useWorld();
}

// one category, one channel
await w(`(async () => {
  const cat = { id: 'cat_w', name: 'RACING', createdAt: Date.now() };
  const ch = { id: 'UCSJ4gkVC6NrvII8umztf0Ow', handle: null, name: 'Lofi Girl', categoryIds: ['cat_w'], fetchedAt: 0 };
  await chrome.storage.local.set({ ytcm_data_v2: { categories: [cat], channels: { 'id:UCSJ4gkVC6NrvII8umztf0Ow': ch } } });
  await chrome.storage.local.remove('ytcm_hide_watched');
})()`);
await page.send('Page.reload');
await sleep(7000);
await useWorld();

// stub the fetch so every other video looks partly watched
await w(`(() => {
  if (window.__ytcmStub) return 'already';
  const original = YTCM.collectCategoryVideos;
  YTCM.collectCategoryVideos = async (...args) => {
    const result = await original(...args);
    result.videos = result.videos.map((video, i) => ({ ...video, watchedPct: i % 2 === 0 ? 40 : 0 }));
    return result;
  };
  window.__ytcmStub = true;
  return 'stubbed';
})()`);

const openCategory = async () => {
  const pt = await w(`(() => { const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find(l => /RACING/.test(l.innerText));
    if (!li) return null; const r = li.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
  if (!pt) throw new Error('category item missing');
  await page.clickAt(pt.x, pt.y);
  for (let i = 0; i < 60; i += 1) {
    await sleep(1000);
    if (await w(`document.querySelectorAll('.ytcm-grid .ytcm-card').length > 0 || !!document.querySelector('.ytcm-empty-state')`)) break;
  }
};

const snapshot = () => w(`(() => {
  const cards = document.querySelectorAll('.ytcm-grid .ytcm-card').length;
  const sub = (document.querySelector('.ytcm-view-subtitle') || {}).textContent || null;
  const toggle = [...document.querySelectorAll('#ytcm-main-view button')].find(b => /Hide watched/.test(b.textContent));
  const empty = (document.querySelector('.ytcm-empty-state') || {}).textContent || null;
  const bars = document.querySelectorAll('.ytcm-card-progress').length;
  return { cards, bars, sub, empty, toggle: toggle ? toggle.textContent : null,
           toggleOn: toggle ? toggle.classList.contains('ytcm-toggle-on') : null };
})()`);

await openCategory();
const hiddenState = await snapshot();
console.log('hide watched ON:', JSON.stringify(hiddenState));
check('the toggle defaults to on', hiddenState.toggleOn === true, hiddenState.toggle);
check('watched videos are filtered out', hiddenState.cards > 0 && /watched hidden/.test(hiddenState.sub || ''), hiddenState);

// toggle off
const togglePt = await w(`(() => { const b = [...document.querySelectorAll('#ytcm-main-view button')].find(x => /Hide watched/.test(x.textContent));
  const r = b.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
await page.clickAt(togglePt.x, togglePt.y);
await sleep(1200);
const shownState = await snapshot();
console.log('hide watched OFF:', JSON.stringify(shownState));
check('unticking shows every video', shownState.cards > hiddenState.cards, { before: hiddenState.cards, after: shownState.cards });
check('the subtitle drops the "watched hidden" note', !/watched hidden/.test(shownState.sub || ''), shownState.sub);
check('the toggle reads as off', shownState.toggleOn === false, shownState.toggle);
check('the choice is persisted', (await w(`(async () => (await chrome.storage.local.get('ytcm_hide_watched')).ytcm_hide_watched)()`)) === false, null);

const shot = await page.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('screens/hide-watched.png', Buffer.from(shot.data, 'base64'));
console.log('screenshot -> screens/hide-watched.png');

page.ws.close();
process.exit(process.exitCode || 0);
