// Minimal Chrome DevTools Protocol driver (no npm deps; Node 22+ global WebSocket).
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Paths are resolved from this file, so the repo works from any folder.
const HERE = dirname(fileURLToPath(import.meta.url));
export const EXT_DIR = dirname(HERE);
export const PROFILE = join(HERE, 'profile');

const DEFAULT_CHROME = {
  win32: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  linux: '/usr/bin/google-chrome',
};
export const CHROME =
  process.env.YTCM_CHROME || DEFAULT_CHROME[process.platform] || 'google-chrome';
export const PORT = Number(process.env.YTCM_PORT || 9333);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function json(path) {
  const res = await fetch(`http://127.0.0.1:${PORT}${path}`);
  return res.json();
}

export async function waitForDevtools(timeout = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      return await json('/json/version');
    } catch {
      await sleep(300);
    }
  }
  throw new Error('devtools endpoint not reachable on port ' + PORT);
}

export async function launch({ headless = false, extension = true } = {}) {
  mkdirSync(PROFILE, { recursive: true });
  const args = [
    `--user-data-dir=${PROFILE}`,
    `--remote-debugging-port=${PORT}`,
    '--remote-allow-origins=*',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-sync',
    '--disable-background-networking',
    '--disable-component-update',
    '--metrics-recording-only',
    '--password-store=basic',
    '--use-mock-keychain',
    '--autoplay-policy=no-user-gesture-required',
    '--window-size=1500,1000',
    '--window-position=40,20',
  ];
  if (extension) {
    args.push(`--load-extension=${EXT_DIR}`, `--disable-extensions-except=${EXT_DIR}`);
  }
  args.push('about:blank');
  if (headless) args.unshift('--headless=new');
  const child = spawn(CHROME, args, { detached: true, stdio: 'ignore' });
  child.unref();
  const version = await waitForDevtools();
  return { pid: child.pid, version };
}

export async function targets() {
  return json('/json/list');
}

export async function pageTargets() {
  return (await targets()).filter((t) => t.type === 'page');
}

export class Session {
  constructor(ws) {
    this.ws = ws;
    this.id = 1;
    this.pending = new Map();
    this.handlers = new Map();
    this.console = [];
    this.errors = [];
    this.contexts = new Map();
    ws.onmessage = (ev) => this._message(JSON.parse(ev.data));
    ws.onclose = () => {
      for (const p of this.pending.values()) p.reject(new Error('websocket closed'));
      this.pending.clear();
    };
  }

  static async raw(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error('ws connect failed: ' + wsUrl));
    });
    return new Session(ws);
  }

  static async connect(wsUrl) {
    const s = await Session.raw(wsUrl);
    await s.send('Runtime.enable');
    await s.send('Page.enable');
    await s.send('Log.enable');
    // A hidden tab receives no synthesized input and runs no rAF work; make the
    // page behave as if it were focused and in front.
    await s.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
    // Frames each get their own isolated world with the same name; remember the
    // top frame so contentContext() picks the page, not an iframe.
    try {
      const { frameTree } = await s.send('Page.getFrameTree');
      s.mainFrameId = frameTree.frame.id;
    } catch {}
    return s;
  }

  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  on(method, cb) {
    if (!this.handlers.has(method)) this.handlers.set(method, new Set());
    this.handlers.get(method).add(cb);
    return () => this.handlers.get(method).delete(cb);
  }

  _message(msg) {
    if (msg.id) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${p.method}: ${msg.error.message}`));
      else p.resolve(msg.result);
      return;
    }
    this._collect(msg);
    const set = this.handlers.get(msg.method);
    if (set) for (const cb of set) cb(msg.params);
  }

  _collect(msg) {
    const p = msg.params;
    if (msg.method === 'Runtime.consoleAPICalled') {
      this.console.push({
        type: p.type,
        text: p.args.map((a) => a.value ?? a.description ?? a.type).join(' '),
      });
    } else if (msg.method === 'Runtime.exceptionThrown') {
      this.errors.push(
        (p.exceptionDetails.exception?.description || p.exceptionDetails.text || '').slice(0, 500)
      );
    } else if (msg.method === 'Log.entryAdded') {
      this.console.push({ type: 'log:' + p.entry.level, text: p.entry.text, url: p.entry.url });
    } else if (msg.method === 'Runtime.executionContextCreated') {
      this.contexts.set(p.context.id, p.context);
    } else if (msg.method === 'Runtime.executionContextDestroyed') {
      this.contexts.delete(p.executionContextId);
    } else if (msg.method === 'Runtime.executionContextsCleared') {
      this.contexts.clear();
    }
  }

  async evaluate(expression, contextId) {
    const params = { expression, returnByValue: true, awaitPromise: true, userGesture: true };
    if (contextId) params.contextId = contextId;
    const res = await this.send('Runtime.evaluate', params);
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      throw new Error('eval failed: ' + (d.exception?.description || d.text));
    }
    return res.result.value;
  }

  /**
   * The content-script isolated world for this document. Reloading the
   * extension leaves dead worlds behind, and navigations create new ones with
   * higher context ids, so always take the newest match.
   */
  contentContext(namePart = 'YouTube Category Manager') {
    if (this._goodCtx && this.contexts.has(this._goodCtx)) return this._goodCtx;
    const worlds = [...this.contexts.values()].filter((c) => !c.auxData?.isDefault);
    const topFrame = worlds.filter(
      (c) => !this.mainFrameId || c.auxData?.frameId === this.mainFrameId
    );
    const pick = (list) => {
      let best = null;
      for (const ctx of list) {
        if (!ctx.name || !ctx.name.toLowerCase().includes(namePart.toLowerCase())) continue;
        if (best === null || ctx.id > best) best = ctx.id;
      }
      return best;
    };
    return pick(topFrame) ?? pick(worlds) ?? (topFrame.length ? topFrame[0].id : null);
  }

  /**
   * Find a content-script world that actually works. Extension reloads leave
   * dead worlds with the same name behind, and only a live one has YTCM and a
   * usable chrome.storage.
   */
  /**
   * Find the extension's isolated world. Matching by the extension *name* broke
   * when the extension was renamed, so probe every non-default world and prefer
   * the one that looks like ours.
   */
  async resolveContentContext() {
    const worlds = [...this.contexts.values()]
      .filter((c) => !c.auxData?.isDefault)
      .sort((a, b) => {
        const named = (c) => (c.name && /category manager/i.test(c.name) ? 1 : 0);
        const byName = named(b) - named(a);
        return byName !== 0 ? byName : b.id - a.id;
      });

    for (const c of worlds) {
      const ok = await this
        .evaluate("typeof YTCM === 'object' && typeof chrome !== 'undefined' && !!chrome.storage", c.id)
        .catch(() => false);
      if (ok) {
        this._goodCtx = c.id;
        return c.id;
      }
    }
    this._goodCtx = null;
    return null;
  }

  async activate() {
    await this.send('Page.bringToFront');
    try {
      await this.send('Page.setWebLifecycleState', { state: 'active' });
    } catch {}
  }

  async navigate(url, { settle = 4000 } = {}) {
    this.console.length = 0;
    this.errors.length = 0;
    await this.send('Page.navigate', { url });
    await sleep(settle);
  }

  async clickAt(x, y) {
    // background tabs drop input events, so raise the tab before every click
    await this.send('Page.bringToFront').catch(() => {});
    const base = { x, y, button: 'left', clickCount: 1, pointerType: 'mouse' };
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, pointerType: 'mouse' });
    await sleep(120);
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base });
    await sleep(60);
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base });
  }

  async type(text) {
    for (const ch of text) {
      await this.send('Input.dispatchKeyEvent', { type: 'char', text: ch });
    }
  }

  async key(key, code, windowsVirtualKeyCode) {
    await this.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode });
  }
}

export async function attachPage(predicate) {
  const pages = await pageTargets();
  const page = predicate ? pages.find(predicate) : pages[0];
  if (!page) throw new Error('no page target; got ' + JSON.stringify(pages.map((p) => p.url)));
  return Session.connect(page.webSocketDebuggerUrl);
}

export function dumpConsole(session, label = 'console') {
  const interesting = session.console.filter(
    (c) => !/^log:(verbose|info)$/.test(c.type) && !/net::ERR_/.test(c.text)
  );
  console.log(`--- ${label} (${interesting.length}) ---`);
  for (const c of interesting.slice(-40)) console.log(`  [${c.type}] ${c.text.slice(0, 300)}`);
  if (session.errors.length) {
    console.log(`--- page exceptions (${session.errors.length}) ---`);
    for (const e of session.errors.slice(-10)) console.log('  ' + e.replace(/\n/g, ' | '));
  }
}
