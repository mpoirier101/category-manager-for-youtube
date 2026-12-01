import { attachPage, sleep } from './lib.mjs';
import { check } from './h.mjs';
const page = await attachPage(() => true);
await page.activate();
await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
const use = async () => { for (let i=0;i<60;i++){ if (await page.resolveContentContext()) return true; await sleep(400);} return false; };
const w = async (e) => page.evaluate(e, (await page.resolveContentContext()) ?? page.contentContext());
await page.navigate('https://www.youtube.com/watch?v=d3QQHqRmvH4', { settle: 6000 });
await sleep(4000); await use();

const before = await w(`(() => ({ section: !!document.getElementById('ytcm-sidebar-section'),
  inBody: !!document.querySelector('#page-manager #ytcm-sidebar-section') }))()`);
console.log('before opening the guide:', JSON.stringify(before));
check('no Categories block sits in the page body', before.inBody === false, before);

const burger = await w(`(() => { const b = document.querySelector('ytd-masthead #guide-button'); const r = b.getBoundingClientRect();
  return { x: r.left + r.width/2, y: r.top + r.height/2 }; })()`);
await page.clickAt(burger.x, burger.y);
await sleep(2500);

const after = await w(`(() => {
  const sb = document.getElementById('ytcm-sidebar-section');
  if (!sb) return { present: false };
  const guide = sb.closest('ytd-guide-renderer, tp-yt-app-drawer, #guide');
  const r = sb.getBoundingClientRect();
  return { present: true, inGuide: !!guide, w: Math.round(r.width), h: Math.round(r.height),
           inBody: !!document.querySelector('#page-manager #ytcm-sidebar-section'),
           items: sb.querySelectorAll('.ytcm-cat-item').length };
})()`);
console.log('after opening the guide:', JSON.stringify(after));
check('Categories appears inside the guide', after.present && after.inGuide && after.w > 0, after);
check('and not in the page body', after.inBody === false, after);
page.ws.close(); process.exit(process.exitCode || 0);
