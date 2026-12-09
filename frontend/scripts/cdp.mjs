/**
 * A minimal Chrome DevTools Protocol driver shared by the measurement and
 * accessibility scripts. No dependency: Node's built-in WebSocket and fetch,
 * and a locally installed Chromium (Playwright's cache or CHROME_PATH).
 *
 * `browser-smoke.mjs` keeps its own copy of this logic on purpose: it is the
 * long-standing acceptance script and is not refactored by tooling changes.
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, mkdtempSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, 'ms-playwright')
    : join(homedir(), '.cache', 'ms-playwright');
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache).sort().reverse()) {
      for (const exe of [
        'chrome-headless-shell-win64/chrome-headless-shell.exe',
        'chrome-headless-shell-linux64/chrome-headless-shell',
        'chrome-win64/chrome.exe',
        'chrome-linux/chrome',
      ]) {
        const candidate = join(cache, dir, exe);
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  throw new Error('No Chromium found: set CHROME_PATH');
}

/** Launch headless Chromium and attach to its first page. */
export async function launch() {
  const profile = mkdtempSync(join(tmpdir(), 'viop-cdp-'));
  const port = 9800 + Math.floor(Math.random() * 150);
  const child = spawn(
    findChrome(),
    [
      `--remote-debugging-port=${port}`,
      '--no-sandbox',
      '--disable-gpu',
      '--headless',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let target;
  for (let i = 0; i < 75 && !target; i++) {
    await sleep(200);
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(
        (t) => t.type === 'page',
      );
    } catch {
      /* not up yet */
    }
  }
  if (!target) throw new Error('Chromium did not start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((ready) => ws.addEventListener('open', ready, { once: true }));
  let seq = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
      return;
    }
    listeners.forEach((listener) => listener(msg));
  });
  const send = (method, params = {}) =>
    new Promise((done, fail) => {
      const id = ++seq;
      pending.set(id, (msg) =>
        msg.error ? fail(new Error(JSON.stringify(msg.error))) : done(msg.result),
      );
      ws.send(JSON.stringify({ id, method, params }));
    });
  const js = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? 'eval');
    return result.value;
  };
  const waitFor = async (predicate, ms = 15000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (await js(predicate).catch(() => false)) return true;
      await sleep(100);
    }
    return false;
  };
  const close = () => {
    ws.close();
    child.kill();
  };
  return { send, js, waitFor, listeners, close };
}
