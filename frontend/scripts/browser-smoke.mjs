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
const nav = (label) => click(label, 'document.querySelector("nav.app-nav")');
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
  ['Research Overview', 'dashboard'],
  ['Market Analysis', 'analysis-form'],
  ['Paper Trading', 'paper'],
  ['Performance & Journal', 'performance'],
  ['Market Replay', 'replay'],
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
  await nav('Research Overview');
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
  'document.body.innerText.includes("PAPER TRADING — SIMULATION") && document.body.innerText.includes("SYNTHETIC DEMO")',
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
await nav('Research Overview');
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

// 5. Bilingual acceptance (demo) ----------------------------------------------
// English screenshots of every screen, then the same in Turkish; the language
// switch must keep the user's place, persist, set <html lang> and the title,
// and leave every financial digit exactly as it was.
const TR_SCREENS = {
  dashboard: 'Araştırma Özeti',
  'analysis-form': 'Piyasa Analizi',
  paper: 'Sanal İşlemler',
  performance: 'Performans ve Günlük',
  replay: 'Piyasa Tekrarı',
  backtest: 'Geriye Dönük Test',
  validation: 'Strateji Doğrulama',
  sources: 'Veri Kaynakları',
  live: 'Canlı Simülasyon',
  shadow: 'Gölge Mod',
};
const language = (code) =>
  js(`(() => { const r = [...document.querySelectorAll('input[name=language]')].find((x) => x.value === ${JSON.stringify(code)});
    if (!r) return false; r.click(); return true; })()`);
const paperDigits = () =>
  js(
    `[...document.querySelectorAll('main table td')].map((td) => td.innerText.replace(/[^0-9]/g, '')).join('|')`,
  );
const bilingualShot = (lang, slug) =>
  shot(`${lang}-${slug}`).then(() =>
    PORTFOLIO
      ? send('Page.captureScreenshot', { format: 'png' }).then(({ data }) => {
          mkdirSync(join(PORTFOLIO, lang), { recursive: true });
          writeFileSync(join(PORTFOLIO, lang, `${slug}.png`), Buffer.from(data, 'base64'));
        })
      : undefined,
  );

await viewport(1440, 900);
await goto(DEMO);
await waitFor(banner);
await language('en');
for (const [item, slug] of SCREENS) {
  await nav(item);
  await sleep(900);
  await bilingualShot('en', slug);
}
await nav('Paper Trading');
await waitFor('document.querySelector("main table td") !== null', 10000);
await sleep(500);
const digitsEn = await paperDigits();
check('language: switcher present', await language('tr'));
await sleep(700);
const digitsTr = await paperDigits();
check(
  'language: switching keeps the screen and every financial digit',
  digitsEn.length > 0 &&
    digitsEn === digitsTr &&
    (await js('document.body.innerText.includes("SANAL İŞLEMLER")')),
  `${digitsEn.slice(0, 60)} vs ${digitsTr.slice(0, 60)}`,
);
check(
  'language: <html lang>, document title and storage follow the choice',
  (await js('document.documentElement.lang')) === 'tr' &&
    (await js('document.title')).includes('Sanal İşlemler') &&
    (await js('localStorage.getItem("viop.locale")')) === 'tr',
);
await send('Page.reload');
await waitFor('document.readyState === "complete"');
check(
  'language: Turkish survives a reload',
  await waitFor(
    'document.documentElement.lang === "tr" && document.querySelector("nav") !== null && document.querySelector("nav").innerText.includes("Araştırma Özeti")',
  ),
);
const trNavProblems = [];
for (const [, slug] of SCREENS) {
  const label = TR_SCREENS[slug];
  const ok =
    await js(`(() => { const n = document.querySelector('nav'); const b = n && [...n.querySelectorAll('button')].find((x) => x.innerText.trim() === ${JSON.stringify(label)});
    if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
  if (!ok) {
    trNavProblems.push(`${label}: nav entry missing`);
    continue;
  }
  await sleep(900);
  await bilingualShot('tr', slug);
}
check(
  'language: every screen reachable by its Turkish name',
  trNavProblems.length === 0,
  trNavProblems.join('; '),
);

const widthProblems = [];
for (const [vw, vh] of [
  [1920, 1080],
  [1280, 800],
  [1024, 768],
  [768, 1024],
  [430, 932],
  [360, 780],
]) {
  await viewport(vw, vh, vw < 1024);
  for (const [, slug] of SCREENS) {
    const label = TR_SCREENS[slug];
    await js(
      `(() => { const b = [...document.querySelectorAll('nav button')].find((x) => x.innerText.trim() === ${JSON.stringify(label)}); if (b) b.click(); return !!b; })()`,
    );
    await sleep(500);
    const over = await overflow();
    if (over > 1) widthProblems.push(`${vw}px ${slug}: overflow ${over}px`);
  }
  if (vw === 768 || vw === 360) await bilingualShot('tr', `dashboard-${vw}`);
}
check(
  'language: Turkish has no horizontal overflow at 1920/1280/1024/768/430/360',
  widthProblems.length === 0,
  widthProblems.slice(0, 6).join('; '),
);
await viewport(1440, 900);
await language('en');
await sleep(300);

// 6. Frontend quality closure: sample, charts, EN/TR equivalence ----------------
// The page's own fetch is wrapped to record POST bodies and their language
// header, so the same analysis can be compared byte for byte across languages.
const chartShot = async (lang, slug, selector) => {
  await js(
    `document.querySelector(${JSON.stringify(selector)})?.scrollIntoView({ block: 'start' })`,
  );
  await sleep(400);
  await bilingualShot(lang, slug);
};
const toolbarClick = (label) =>
  js(`(() => { const b = [...document.querySelectorAll('.chart__toolbar button')].find((x) => x.innerText.includes(${JSON.stringify(label)}));
    if (!b || b.disabled) return false; b.click(); return true; })()`);
const chartState = () =>
  js(`(() => ({ toolbar: document.querySelector('.chart__toolbar')?.getAttribute('aria-label') ?? null,
    status: document.querySelector('.chart__toolbar-status')?.innerText ?? '',
    panes: [...document.querySelectorAll('.chart__pane')].map((p) => p.getAttribute('aria-label')),
    levels: document.querySelectorAll('.chart__level').length,
    toggles: [...document.querySelectorAll('.chart [aria-pressed]')].length }))()`);
await goto(DEMO);
await waitFor(banner);
await js(`(() => { if (window.__viopBodies) return true; window.__viopBodies = []; const original = window.fetch.bind(window);
  window.fetch = (input, init = {}) => { if ((init.method ?? 'GET') === 'POST') { window.__viopBodies.push({ url: String(input),
    body: String(init.body ?? ''), language: new Headers(init.headers).get('Accept-Language') }); }
    return original(input, init); }; return true; })()`);
await nav('Market Analysis');
await waitFor('document.body.innerText.includes("Load SYNTH-IDX sample")');
await click('Load SYNTH-IDX sample');
const sampled = await waitFor('document.body.innerText.includes("SYNTH-IDX sample loaded")');
const sampleText = await text();
check(
  'demo sample: bundled 1D and 1H files fill the form, nothing is submitted',
  sampled &&
    sampleText.includes('SYNTH-IDX_1D.csv') &&
    sampleText.includes('SYNTH-IDX_1H.csv') &&
    (await js('window.__viopBodies.length')) === 0,
);
await bilingualShot('en', 'analysis-sample');
await setField('Planned entry', '1077.5');
await setField('Stop', '1067.5');
await sleep(300);
await click('ANALYSE');
await waitFor('document.body.innerText.includes("Position size calculated")', 30000);
await waitFor('document.querySelector(".chart__toolbar") !== null', 10000);
const before = await chartState();
const zoomedIn = await toolbarClick('Zoom in');
await sleep(300);
const afterZoom = await chartState();
const pannedEarlier = await toolbarClick('Earlier');
await sleep(300);
const afterPan = await chartState();
check(
  'chart: zoom and pan change the visible window; RSI and MACD panes; entry and stop levels',
  zoomedIn &&
    pannedEarlier &&
    before.status !== afterZoom.status &&
    afterZoom.status !== afterPan.status &&
    afterPan.panes.length === 2 &&
    afterPan.levels >= 2 &&
    afterPan.toggles > 0,
  JSON.stringify({
    before: before.status,
    zoom: afterZoom.status,
    pan: afterPan.status,
    panes: afterPan.panes,
    levels: afterPan.levels,
  }),
);
await chartShot('en', 'analysis-chart', '.chart');
const numbersOf = (value) => (value.match(/\d+/g) ?? []).join(',');
await language('tr');
await sleep(800);
const trChart = await chartState();
check(
  'chart: Turkish labels, same visible window and the same levels after switching',
  trChart.toolbar === 'Grafik görünümü' &&
    trChart.status.includes('mumdan') &&
    numbersOf(trChart.status) !== '' &&
    trChart.levels === afterPan.levels &&
    trChart.panes.length === 2,
  `${afterPan.status} -> ${trChart.status}`,
);
await chartShot('tr', 'analysis-chart', '.chart');

// The same analysis in Turkish: the body sent must be identical; only the
// Accept-Language header (the narrative language) differs.
// "New analysis" starts from an empty form, so the sample is loaded again and
// the prices are typed the Turkish way (decimal comma).
await click('Yeni analiz');
await waitFor('document.body.innerText.includes("SYNTH-IDX örneğini yükle")');
await click('SYNTH-IDX örneğini yükle');
await waitFor('document.body.innerText.includes("SYNTH-IDX örneği yüklendi")');
await setField('Planlanan giriş', '1077,5');
await setField('Zarar durdur (stop)', '1067,5');
await sleep(300);
await click('ANALİZ ET');
await waitFor('window.__viopBodies.filter((b) => b.url.includes("/analysis")).length >= 2', 30000);
await waitFor('document.querySelector(".chart__toolbar") !== null', 30000);
const [bodyEn, bodyTr] = await js('window.__viopBodies.filter((b) => b.url.includes("/analysis"))');
check(
  'EN/TR: the same analysis sends an identical canonical request body',
  Boolean(bodyEn && bodyTr) &&
    bodyEn.body === bodyTr.body &&
    bodyEn.language === 'en' &&
    bodyTr.language === 'tr',
  bodyEn && bodyTr
    ? `${bodyEn.language}/${bodyTr.language}, ${bodyEn.body.length} bytes`
    : 'missing',
);

// English left in the Turkish UI: anything still rendered with lang="en"
// (uncatalogued server prose, shown in English on purpose). Recorded, not hidden.
const leftovers = {};
const scanLeftovers = async (slug) => {
  leftovers[slug] = await js(
    // The language switcher's own "English" option is English on purpose.
    `[...document.querySelectorAll('main [lang="en"]')].filter((e) => !e.closest('label')?.querySelector('input[name=language]'))
      .map((e) => e.innerText.trim()).filter(Boolean).slice(0, 40)`,
  );
};
await scanLeftovers('analysis-result');
for (const [, slug] of SCREENS) {
  const label = TR_SCREENS[slug];
  await js(
    `(() => { const b = [...document.querySelectorAll('nav button')].find((x) => x.innerText.trim() === ${JSON.stringify(label)}); if (b) b.click(); return !!b; })()`,
  );
  await sleep(1000);
  await scanLeftovers(slug);
}
writeFileSync(join(OUT, 'tr-leftovers.json'), JSON.stringify(leftovers, null, 1));
const leftoverCount = Object.values(leftovers).reduce((sum, list) => sum + list.length, 0);
check(
  'TR: no English server prose left on the Turkish screens',
  leftoverCount === 0,
  `${leftoverCount} element(s) - see tr-leftovers.json`,
);

// Research charts in both languages: performance curve, backtest results,
// validation charts.
for (const lang of ['tr', 'en']) {
  await language(lang);
  await sleep(500);
  await nav(lang === 'en' ? 'Performance & Journal' : TR_SCREENS.performance);
  await waitFor('document.querySelector(".result-curve") !== null', 15000);
  await chartShot(lang, 'performance-curve', '.result-curve');
  await nav(lang === 'en' ? 'Backtesting' : TR_SCREENS.backtest);
  await sleep(800);
  await click(lang === 'en' ? 'History' : 'Geçmiş');
  await waitFor(
    `(() => { const b = [...document.querySelectorAll('table button')].find((x) => /^(Open|Aç)$/.test(x.innerText.trim())); if (!b) return false; b.click(); return true; })()`,
    10000,
  );
  await sleep(800);
  await click(lang === 'en' ? 'Results' : 'Sonuçlar');
  const curve = await waitFor('document.querySelector(".result-curve") !== null', 10000);
  if (curve) await chartShot(lang, 'backtest-curve', '.result-curve');
  await nav(lang === 'en' ? 'Strategy Validation' : TR_SCREENS.validation);
  await waitFor(
    `(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.includes('SYNTH-IDX')); if (!b) return false; b.click(); return true; })()`,
    10000,
  );
  const research = await waitFor(
    'document.querySelector(".research-chart, .status-strip") !== null',
    10000,
  );
  if (research) await chartShot(lang, 'validation-charts', '.status-strip, .research-chart');
  check(
    `charts (${lang}): performance curve, backtest curve and validation charts render`,
    curve && research,
  );
}
await viewport(390, 844, true);
await nav('Market Analysis');
await sleep(600);
await bilingualShot('en', 'analysis-mobile');
check('mobile: analysis screen has no horizontal overflow', (await overflow()) <= 1);
await viewport(1440, 900);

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
