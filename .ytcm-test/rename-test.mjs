/**
 * Inline rename of a category: pencil on hover, Enter saves, Escape cancels,
 * and a name that collides with another category is refused.
 */
import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';

const page = await attachPage(() => true);
await page.activate();
await page.send('Emulation.setDeviceMetricsOverride', { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });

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

await page.navigate('https://www.youtube.com/feed/subscriptions', { settle: 7000 });
await sleep(4000);
await useWorld();

await w(`(async () => {
  await chrome.storage.sync.clear();
  await chrome.storage.local.remove(['ytcm_tombstones_v1']);
  const now = Date.now();
  await chrome.storage.local.set({
    ytcm_data_v2: {
      categories: [
        { id: 'cat_r1', name: 'ALPHA', createdAt: now, updatedAt: now },
        { id: 'cat_r2', name: 'BETA', createdAt: now, updatedAt: now },
      ],
      channels: {},
    },
  });
})()`);
await page.send('Page.reload');
await sleep(8000);
await useWorld();
await sleep(1500);

const names = async () =>
  w(`(async () => {
    const data = (await chrome.storage.local.get('ytcm_data_v2')).ytcm_data_v2;
    return { stored: data.categories.map((c) => c.name),
             sidebar: [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].map((l) => l.innerText.trim().split('\\n')[0]) };
  })()`);

const hoverItem = async (name) => {
  const pt = await w(`(() => {
    const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find((l) => l.innerText.trim().startsWith(${JSON.stringify(name)}));
    if (!li) return null;
    const r = li.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  if (!pt) throw new Error('no item ' + name);
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: pt.x, y: pt.y });
  await sleep(700);
};

const openPencil = async (name) => {
  await hoverItem(name);
  const pencil = await w(`(() => {
    const li = [...document.querySelectorAll('#ytcm-cat-list .ytcm-cat-item')].find((l) => l.innerText.trim().startsWith(${JSON.stringify(name)}));
    const b = li && li.querySelector('.ytcm-edit-btn');
    if (!b) return null;
    const r = b.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width };
  })()`);
  if (pencil && pencil.w > 0) await page.clickAt(pencil.x, pencil.y);
  await sleep(600);
  return w(`!!document.querySelector('.ytcm-cat-name-input')`);
};

const typeName = async (text, key) => {
  await w(`(() => { const i = document.querySelector('.ytcm-cat-name-input'); i.select(); })()`);
  await page.send('Input.insertText', { text });
  await sleep(300);
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code: key, windowsVirtualKeyCode: key === 'Enter' ? 13 : 27 });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: key === 'Enter' ? 13 : 27 });
  await sleep(2000);
};

// ---- Enter saves --------------------------------------------------------
check('the pencil opens an input', await openPencil('ALPHA'), null);
await typeName('GAMMA', 'Enter');
let state = await names();
console.log('after rename:', JSON.stringify(state));
check('the new name is stored', state.stored.includes('GAMMA') && !state.stored.includes('ALPHA'), state.stored);
check('the sidebar shows it', state.sidebar.some((s) => s === 'GAMMA'), state.sidebar);

// ---- Escape cancels -----------------------------------------------------
check('the pencil opens again', await openPencil('GAMMA'), null);
await typeName('SHOULD NOT SAVE', 'Escape');
state = await names();
console.log('after escape:', JSON.stringify(state));
check('Escape leaves the name alone', state.stored.includes('GAMMA') && !state.stored.some((s) => /SHOULD/.test(s)), state.stored);

// ---- duplicate name refused --------------------------------------------
check('the pencil opens a third time', await openPencil('GAMMA'), null);
await typeName('BETA', 'Enter');
state = await names();
console.log('after duplicate:', JSON.stringify(state));
check('a name already in use is refused', state.stored.filter((s) => s === 'BETA').length === 1 && state.stored.includes('GAMMA'), state.stored);

page.ws.close();
process.exit(process.exitCode || 0);
