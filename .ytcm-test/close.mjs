import { Session, waitForDevtools } from './lib.mjs';
const version = await waitForDevtools(5000).catch(() => null);
if (version) {
  const browser = await Session.raw(version.webSocketDebuggerUrl);
  try {
    await browser.send('Browser.close');
  } catch {}
}
console.log('close requested');
process.exit(0);
