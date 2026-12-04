// VIOP Intelligence - real-browser smoke test (v1.0.0).
//
// Drives a real Chromium over the Chrome DevTools Protocol using only Node's
// built-in WebSocket and fetch: no test framework, no npm dependency. It runs
// against the two RUNNING local stacks:
//
//   Research Demo   http://localhost:5174   (seeded: scripts/viop.ps1 demo)
//   Normal          http://localhost:5173
//
// Usage (from frontend/):
//   node scripts/browser-smoke.mjs [--chrome <path>] [--out <dir>] [--screenshots <dir>]
//
// --chrome        a Chromium/Chrome executable. Defaults to $CHROME_PATH, then
//                 the Playwright headless shell or Chromium cache if present.
// --out           where screenshots and results.json go (default: a temp dir).
// --screenshots   additionally save the portfolio screenshots there.
//
// Exit code 0 only if every check passed.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join, resolve } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, value, index, all) => {
    if (value.startsWith('--')) pairs.push([value.slice(2), all[index + 1]]);
    return pairs;
  }, []),
);
const OUT = resolve(args.out ?? mkdtempSync(join(tmpdir(), 'viop-smoke-')));
const PORTFOLIO = args.screenshots ? resolve(args.screenshots) : null;
const DATASETS = resolve(
  new URL('../../demo/datasets', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
);
const DEMO = 'http://localhost:5174/';
const NORMAL = 'http://localhost:5173/';
mkdirSync(OUT, { recursive: true });
if (PORTFOLIO) mkdirSync(PORTFOLIO, { recursive: true });

function findChrome() {
  if (args.chrome) return args.chrome;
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
  throw new Error('No Chromium found: pass --chrome <path> or set CHROME_PATH');
}

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? `: ${detail}` : ''}`);
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const PORT = 9300 + Math.floor(Math.random() * 500);
const browser = spawn(
  findChrome(),
  [
    `--remote-debugging-port=${PORT}`,
    '--no-sandbox',
    '--disable-gpu',
    '--headless',
    `--user-data-dir=${join(OUT, 'profile')}`,
    'about:blank',
  ],
  { stdio: 'ignore' },
);

let target;
for (let i = 0; i < 75 && !target; i++) {
  await sleep(200);
  try {
    target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find(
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
const listeners = [];
const consoleProblems = [];
ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
    return;
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    consoleProblems.push(`exception: ${msg.params.exceptionDetails.text}`);
  }
  if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
    const text = msg.params.entry.text ?? '';
    // Expected: the deliberate 503 when the deployment endpoint is failed on purpose.
    if (!/503|Failed to load resource/.test(text) || /Content Security Policy/i.test(text)) {
      consoleProblems.push(`log: ${text}`);
    }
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
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails)
    throw new Error(result.exceptionDetails.exception?.description ?? 'evaluation failed');
  return result.result.value;
};
const waitFor = async (predicate, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await js(predicate).catch(() => false)) return true;
    await sleep(200);
  }
  return false;
};
const text = () => js('document.body.innerText');
const goto = async (url) => {
  await send('Page.navigate', { url });
  await waitFor('document.readyState === "complete"');
};
const viewport = (width, height, mobile = false) =>
  send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
const shot = async (name, { portfolio = false, fullPage = false } = {}) => {
  let clip;
  if (fullPage) {
    const height = await js('Math.min(document.documentElement.scrollHeight, 4000)');
    const width = await js('document.documentElement.clientWidth');
    clip = { x: 0, y: 0, width, height, scale: 1 };
  }
  const { data } = await send('Page.captureScreenshot', {
    format: 'png',
    ...(clip ? { clip, captureBeyondViewport: true } : {}),
  });
  const bytes = Buffer.from(data, 'base64');
  writeFileSync(join(OUT, `${name}.png`), bytes);
  if (portfolio && PORTFOLIO) writeFileSync(join(PORTFOLIO, `${name}.png`), bytes);
};
const click = (label, scope = 'document') =>
  js(`(() => { const b = [...${scope}.querySelectorAll('button')].find((x) => x.innerText.trim() === ${JSON.stringify(label)});
    if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
const nav = (label) => click(label, 'document.querySelector("nav[aria-label=Primary]")');
const setField = (label, value) =>
  js(`(() => { const l = [...document.querySelectorAll('label')].find((x) => x.innerText.trim() === ${JSON.stringify(label)});
    const el = l && (l.control || document.getElementById(l.htmlFor)); if (!el) return false;
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    return true; })()`);
const banner = 'document.querySelector("[data-testid=research-demo-banner]") !== null';
const overflow = () =>
  js('document.documentElement.scrollWidth - document.documentElement.clientWidth');

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('DOM.enable');

// 1. Every screen at desktop, tablet and mobile, in the demo -----------------
const SCREENS = [
  ['Dashboard', 'dashboard'],
  ['Market Analysis', 'analysis-form'],
  ['Paper Trading', 'paper'],
  ['Performance & Journal', 'performance'],
  ['Replay', 'replay'],
  ['Backtesting', 'backtest'],
  ['Strategy Validation', 'validation'],
  ['Data Sources', 'sources'],
  ['Live Simulation', 'live'],
  ['Shadow Mode', 'shadow'],
];
for (const [vw, vh, mobile, label] of [
  [1440, 900, false, 'desktop'],
  [820, 1180, true, 'tablet'],
  [390, 844, true, 'mobile'],
]) {
  await viewport(vw, vh, mobile);
  await goto(DEMO);
  await waitFor(banner);
  const problems = [];
  for (const [item, slug] of SCREENS) {
    if (!(await nav(item))) {
      problems.push(`${item}: nav entry missing`);
      continue;
    }
    await sleep(900);
    const over = await overflow();
    if (over > 1) problems.push(`${item}: horizontal overflow ${over}px`);
    if (!(await js(banner))) problems.push(`${item}: banner missing`);
    if (!(await js('document.querySelector("[data-testid=research-demo-navtag]") !== null')))
      problems.push(`${item}: nav tag missing`);
    if (label === 'desktop') await shot(`screen-${slug}-desktop`);
  }
  await nav('Dashboard');
  await sleep(500);
  await shot(`dashboard-${label}`, { portfolio: true });
  check(
    `${label} ${vw}px: all ${SCREENS.length} screens, banner present, no overflow`,
    problems.length === 0,
    problems.join('; '),
  );
}

// 2. Interactions in the demo (desktop) ----------------------------------
await viewport(1440, 900);
await goto(DEMO);
await waitFor(banner);
await send('Page.reload');
await waitFor('document.readyState === "complete"');
check('banner survives a reload', await waitFor(banner));

await nav('Market Analysis');
await waitFor(
  '[...document.querySelectorAll("label")].some((l) => l.innerText.trim() === "Contract / symbol")',
);
await setField('Contract / symbol', 'SYNTH-IDX');
const { root } = await send('DOM.getDocument', { depth: -1 });
for (const [code, file] of [
  ['1D', 'SYNTH-IDX_1D.csv'],
  ['1H', 'SYNTH-IDX_1H.csv'],
]) {
  const { nodeId } = await send('DOM.querySelector', {
    nodeId: root.nodeId,
    selector: `input[aria-label^="${code} ("]`,
  });
  await send('DOM.setFileInputFiles', { nodeId, files: [join(DATASETS, file)] });
}
await waitFor('document.body.innerText.includes("SYNTH-IDX_1H.csv")');
await setField('Account balance', '100000');
await setField('Risk per trade', '1000');
await setField('Planned entry', '1077.5');
await setField('Stop', '1067.5');
await sleep(300);
await click('ANALYSE');
const analysed = await waitFor(
  'document.body.innerText.includes("Position size calculated")',
  30000,
);
const analysis = await text();
check(
  'analysis: risk sized from TEST_FIXTURE metadata, disclosed',
  analysed &&
    analysis.includes('SYNTHETIC DEMO') &&
    analysis.includes('invented for the Research Demo'),
  `sized=${analysed}`,
);
await shot('market-analysis', { portfolio: true });
await js('document.querySelector("#risk-heading")?.scrollIntoView({ block: "start" })');
await sleep(300);
await shot('risk-assessment', { portfolio: true });

// Invalid input: an off-grid stop is refused with the engine's own reason.
await click('New analysis');
await waitFor('[...document.querySelectorAll("label")].some((l) => l.innerText.trim() === "Stop")');
const kept = await js('document.body.innerText.includes("SYNTH-IDX_1H.csv")');
if (!kept) {
  const { root: again } = await send('DOM.getDocument', { depth: -1 });
  for (const [code, file] of [
    ['1D', 'SYNTH-IDX_1D.csv'],
    ['1H', 'SYNTH-IDX_1H.csv'],
  ]) {
    const { nodeId } = await send('DOM.querySelector', {
      nodeId: again.nodeId,
      selector: `input[aria-label^="${code} ("]`,
    });
    await send('DOM.setFileInputFiles', { nodeId, files: [join(DATASETS, file)] });
  }
  await setField('Contract / symbol', 'SYNTH-IDX');
  await setField('Account balance', '100000');
  await setField('Risk per trade', '1000');
  await setField('Planned entry', '1077.5');
}
await setField('Stop', '1067.3');
await sleep(300);
await click('ANALYSE');
const invalid = await waitFor('document.body.innerText.includes("Risk inputs are invalid")', 30000);
check('analysis: an off-grid stop is shown as INVALID', invalid);

await nav('Paper Trading');
const paper = await waitFor(
  'document.body.innerText.includes("Paper positions") && document.body.innerText.includes("SYNTHETIC DEMO")',
);
check('paper trading: positions listed with the badge', paper);
await shot('paper-trading', { portfolio: true });

await nav('Performance & Journal');
const performance = await waitFor(
  'document.body.innerText.includes("Simulation performance")',
  15000,
);
check(
  'performance and journal: report shown with the badge',
  performance && (await text()).includes('SYNTHETIC DEMO'),
);
await shot('performance-analytics', { portfolio: true });

await nav('Backtesting');
await waitFor('document.body.innerText.includes("Backtesting")');
// The capability sentence arrives with its own request; wait for it rather than race it.
await waitFor('document.body.innerText.includes("TEST_FIXTURE")', 10000);
const capability = await text();
await click('History');
await waitFor(
  `(() => { const b = [...document.querySelectorAll('table button')].find((x) => x.innerText.trim() === 'Open'); if (!b) return false; b.click(); return true; })()`,
  10000,
);
await sleep(800);
await click('Results');
const backtest = await waitFor('document.body.innerText.includes("SYNTHETIC DEMO")', 10000);
check(
  'backtest: capability names TEST_FIXTURE; a run opens with the badge',
  capability.includes('TEST_FIXTURE') && backtest,
);
await shot('backtesting', { portfolio: true });

await nav('Strategy Validation');
await waitFor('document.body.innerText.includes("Published validations")', 15000);
await waitFor(
  `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.includes('SYNTH-IDX')); if (!b) return false; b.click(); return true; })()`,
  10000,
);
await waitFor('document.body.innerText.includes("ema-crossover-atr")', 10000);
await sleep(800);
const validation = await text();
check(
  'validation: document opens with the badge and its insufficient-evidence verdict',
  validation.includes('SYNTHETIC DEMO') && /INSUFFICIENT|insufficient/.test(validation),
);
await shot('strategy-validation', { portfolio: true });

// Pro mode: the view switches and says so; nothing else moves.
await nav('Dashboard');
await js(
  `(() => { const r = [...document.querySelectorAll('input[name=experience-mode]')].find((x) => x.value === 'PRO'); r.click(); return true; })()`,
);
check(
  'Pro mode: indicator switches to Pro',
  await waitFor('document.body.innerText.includes("Pro view · technical detail")'),
);
await shot('dashboard-pro');
await js(
  `(() => { const r = [...document.querySelectorAll('input[name=experience-mode]')].find((x) => x.value === 'BEGINNER'); r.click(); return true; })()`,
);

// 3. Failure states -----------------------------------------------------------
await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/deployment*' }] });
const failDeployment = async (msg) => {
  if (msg.method === 'Fetch.requestPaused') {
    await send('Fetch.fulfillRequest', {
      requestId: msg.params.requestId,
      responseCode: 503,
      body: Buffer.from('{}').toString('base64'),
    });
  }
};
listeners.push(failDeployment);
await goto(DEMO);
check(
  'deployment endpoint failing: "could not be confirmed"',
  await waitFor('document.body.innerText.includes("Deployment mode could not be confirmed")'),
);
await nav('Paper Trading');
check(
  'deployment endpoint failing: results marked MODE UNCONFIRMED',
  await waitFor('document.body.innerText.includes("MODE UNCONFIRMED")'),
);
listeners.splice(listeners.indexOf(failDeployment), 1);
await send('Fetch.disable');

// 4. Normal application -------------------------------------------------------
await goto(NORMAL);
await waitFor('document.body.innerText.includes("Operational")', 15000);
await sleep(800);
const normal = await text();
check(
  'normal: no demo banner or badge',
  !(await js(banner)) &&
    !normal.includes('SYNTHETIC DEMO') &&
    !normal.includes('could not be confirmed'),
);
await nav('Backtesting');
await sleep(1000);
check(
  'normal: backtesting refuses without verified metadata',
  /PRODUCT_METADATA_UNAVAILABLE|no verified contract metadata/i.test(await text()),
);

check(
  'no console errors, exceptions or CSP violations',
  consoleProblems.length === 0,
  consoleProblems.slice(0, 5).join(' | '),
);

writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 1));
ws.close();
browser.kill();
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed}/${results.length} browser checks passed - screenshots in ${OUT}`);
process.exit(passed === results.length ? 0 : 1);
