// Shared helpers for driving the extension's real UI.
import { sleep } from './lib.mjs';

export const CARD =
  "ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer, ytd-compact-video-renderer, ytd-rich-grid-media, div.yt-lockup-view-model";

export async function rectOf(page, sel, ctx) {
  return page.evaluate(
    `(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return { missing: true };
      const b = el.getBoundingClientRect();
      const cx = b.left + b.width / 2, cy = b.top + b.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      const cs = getComputedStyle(el);
      return {
        x: cx, y: cy, w: b.width, h: b.height,
        tag: el.tagName.toLowerCase(),
        text: (el.textContent || '').trim().slice(0, 40),
        display: cs.display, visibility: cs.visibility, opacity: cs.opacity,
        pointerEvents: cs.pointerEvents,
        inViewport: b.top >= 0 && b.left >= 0 && b.bottom <= innerHeight && b.right <= innerWidth,
        hitSelf: !!hit && (hit === el || el.contains(hit)),
        hitTag: hit ? hit.tagName.toLowerCase() + '.' + (hit.className || '').toString().slice(0, 30) : null,
      };
    })()`,
    ctx
  );
}

export async function clickSel(page, sel, { ctx, label } = {}) {
  const r = await rectOf(page, sel, ctx);
  if (r.missing) throw new Error(`click: no element for ${sel}`);
  if (!r.inViewport) {
    await page.evaluate(
      `document.querySelector(${JSON.stringify(sel)}).scrollIntoView({block:'center'})`,
      ctx
    );
    await sleep(300);
    Object.assign(r, await rectOf(page, sel, ctx));
  }
  await page.clickAt(r.x, r.y);
  await sleep(400);
  return { ...r, label: label || sel };
}

export async function hoverSel(page, sel, { ctx } = {}) {
  const r = await rectOf(page, sel, ctx);
  if (r.missing) throw new Error(`hover: no element for ${sel}`);
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseMoved', x: r.x, y: r.y, pointerType: 'mouse',
  });
  await sleep(350);
  return r;
}

export async function typeText(page, text) {
  for (const ch of text) {
    await page.send('Input.dispatchKeyEvent', { type: 'char', text: ch });
    await sleep(25);
  }
}

export async function world(page, expression) {
  const ctx = (await page.resolveContentContext()) ?? page.contentContext();
  return page.evaluate(expression, ctx ?? undefined);
}

export async function state(page) {
  return world(
    page,
    `(() => ({
      categories: YTCM.state.categories.map(c => ({ id: c.id, name: c.name })),
      channels: Object.entries(YTCM.state.channels).map(([k, v]) => ({ key: k, name: v.name, id: v.id, handle: v.handle, cats: v.categoryIds })),
    }))()`
  );
}

export async function stored(page) {
  return world(
    page,
    `(async () => (await chrome.storage.local.get(['ytcm_data_v2', 'ytcm_queue_v1'])))()`
  );
}

export function check(label, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail !== undefined ? ' :: ' + JSON.stringify(detail) : ''}`);
  if (!ok) process.exitCode = 1;
  return ok;
}
