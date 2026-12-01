import { Session, waitForDevtools, sleep } from './lib.mjs';
const EXT = 'gmelemncjenccodcadnghhbhjalnnmkn';
const version = await waitForDevtools(5000);
const browser = await Session.raw(version.webSocketDebuggerUrl);
try {
  const r = await browser.send('Extensions.uninstall', { id: EXT });
  console.log('uninstall ->', JSON.stringify(r));
} catch (e) {
  console.log('uninstall failed:', e.message);
}
await sleep(1000);
try {
  const { EXT_DIR } = await import('./lib.mjs');
  const r = await browser.send('Extensions.loadUnpacked', { path: EXT_DIR });
  console.log('loadUnpacked ->', JSON.stringify(r));
} catch (e) {
  console.log('loadUnpacked failed:', e.message);
}  await sleep(1500);
  browser.ws.close();
process.exit(0);
