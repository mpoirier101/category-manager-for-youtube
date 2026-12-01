/**
 * Signed-in verification of watch progress: hidden when > 10%, red line drawn.
 */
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

await page.navigate('https://www.youtube.com/', { settle: 2500 });
await sleep(2500);
if (!(await useWorld())) {
  await page.send('Page.reload');
  await sleep(6000);
  await useWorld();
}

// category with a channel the account has watched heavily
await w(`(async () => {
  const cat = { id: 'cat_signed', name: 'WATCHED', createdAt: Date.now() };
  const ch = { id: null, handle: '@TotallyHandy', name: 'Totally Handy', categoryIds: ['cat_signed'], fetchedAt: 0 };
  await chrome.storage.local.set({ ytcm_data_v2: { categories: [cat], channels: { 'handle:totallyhandy': ch } } });
  await chrome.storage.local.set({ ytcm_hide_watched: true });
})()`);
await page.send('Page.reload');
await sleep(7000);
await useWorld();

const pt = await w(`(() => { const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find(l => /WATCHED/.test(l.innerText));
  if (!li) return null; const r = li.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
check('category present', !!pt, null);
await page.clickAt(pt.x, pt.y);
for (let i = 0; i < 90; i += 1) {
  await sleep(1000);
  if (await w(`document.querySelectorAll('.ytcm-grid .ytcm-card').length > 0 || !!document.querySelector('.ytcm-empty-state')`)) break;
}

const snap = () => w(`(() => {
  const cards = [...document.querySelectorAll('.ytcm-grid .ytcm-card')];
  return {
    cards: cards.length,
    bars: document.querySelectorAll('.ytcm-card-progress').length,
    sub: (document.querySelector('.ytcm-view-subtitle') || {}).textContent || null,
    empty: (document.querySelector('.ytcm-empty-state') || {}).textContent || null,
    titles: cards.slice(0, 3).map(c => c.querySelector('.ytcm-card-title').textContent.slice(0, 30)),
  };
})()`);

const hiddenState = await snap();
console.log('hide watched ON:', JSON.stringify(hiddenState));
check('progress was detected, so watched videos are hidden', /watched hidden/.test(hiddenState.sub || ''), hiddenState.sub);
check('some videos remain', hiddenState.cards > 0 || !!hiddenState.empty, hiddenState);

// show everything and confirm the red lines render
const togglePt = await w(`(() => { const b = [...document.querySelectorAll('#ytcm-main-view button')].find(x => /Hide watched/.test(x.textContent));
  const r = b.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
await page.clickAt(togglePt.x, togglePt.y);
await sleep(1500);
const shown = await snap();
console.log('hide watched OFF:', JSON.stringify(shown));
check('more videos appear when the filter is off', shown.cards >= hiddenState.cards, { before: hiddenState.cards, after: shown.cards });
check('watched videos draw the red progress line', shown.bars > 0, shown.bars);

const shot = await page.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('screens/watched-signed-in.png', Buffer.from(shot.data, 'base64'));
console.log('screenshot -> screens/watched-signed-in.png');

page.ws.close();
process.exit(process.exitCode || 0);
