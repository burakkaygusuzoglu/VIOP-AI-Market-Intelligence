/**
 * Measures what a first-time visitor pays to load the application, against a
 * running stack (default: the Research Demo on localhost:5174).
 *
 *   node scripts/measure-load.mjs [--url http://localhost:5174/] [--runs 5]
 *
 * Per run, with the browser cache disabled:
 *   - JavaScript requests and bytes transferred until the dashboard is ready
 *   - all requests until ready
 *   - first contentful paint, DOMContentLoaded, and "dashboard ready" (the
 *     Research Overview heading rendered)
 *   - a navigation to Backtesting and a switch to Turkish, timed until the
 *     destination text is on screen
 * Reports the median of the runs. Local loopback numbers: they compare builds,
 * they are not a network benchmark.
 */
import { launch, sleep } from './cdp.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, value, index, all) => {
    if (value.startsWith('--')) pairs.push([value.slice(2), all[index + 1]]);
    return pairs;
  }, []),
);
const URL = args.url ?? 'http://localhost:5174/';
const RUNS = Number.parseInt(args.runs ?? '5', 10);

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

const navText = (label) =>
  `[...document.querySelectorAll('nav button')].find((b) => b.innerText.trim() === ${JSON.stringify(label)})`;

const samples = [];
for (let run = 0; run < RUNS; run++) {
  const browser = await launch();
  const { send, js, waitFor, listeners } = browser;
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const requests = new Map();
  let ready = false;
  listeners.add((msg) => {
    if (ready) return;
    if (msg.method === 'Network.requestWillBeSent') {
      requests.set(msg.params.requestId, { url: msg.params.request.url, bytes: 0 });
    }
    if (msg.method === 'Network.loadingFinished' && requests.has(msg.params.requestId)) {
      requests.get(msg.params.requestId).bytes = msg.params.encodedDataLength;
    }
  });

  const started = Date.now();
  await send('Page.navigate', { url: URL });
  await waitFor(
    `document.querySelector('h2') !== null && document.body.innerText.includes('Research Overview')`,
    30000,
  );
  const readyMs = Date.now() - started;
  const atReady = [...requests.values()].map((r) => ({ ...r }));
  await sleep(1500); // let the dashboard's own data requests finish
  ready = true;

  const timing = await js(`(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const fcp = performance.getEntriesByName('first-contentful-paint')[0];
    return { dcl: nav.domContentLoadedEventEnd, load: nav.loadEventEnd, fcp: fcp ? fcp.startTime : null };
  })()`);

  const isScript = (r) => /\.m?js(\?|$)/.test(r.url);
  const all = [...requests.values()];
  const scripts = all.filter(isScript);
  // Requests already issued when the overview was ready = the initial route.
  // Their byte counts are read from the final map (some finished afterwards).
  const initialUrls = new Set(atReady.map((r) => r.url));
  const initialScripts = scripts.filter((r) => initialUrls.has(r.url));

  let t = Date.now();
  await js(`${navText('Backtesting')}.click()`);
  await waitFor(
    `document.querySelector('h2') && document.querySelector('h2').innerText.includes('Backtesting')`,
  );
  const toBacktest = Date.now() - t;

  t = Date.now();
  await js(
    `[...document.querySelectorAll('input[name=language]')].find((x) => x.value === 'tr').click()`,
  );
  await waitFor(
    `document.documentElement.lang === 'tr' && document.querySelector('nav').innerText.includes('Geriye Dönük Test')`,
  );
  const toTurkish = Date.now() - t;

  samples.push({
    initialJsRequests: initialScripts.length,
    initialJsKb: initialScripts.reduce((sum, r) => sum + r.bytes, 0) / 1024,
    initialRequests: atReady.length,
    jsRequestsAfterPrefetch: scripts.length,
    jsKbAfterPrefetch: scripts.reduce((sum, r) => sum + r.bytes, 0) / 1024,
    requestsAfterPrefetch: all.length,
    fcp: timing.fcp,
    dcl: timing.dcl,
    readyMs,
    toBacktest,
    toTurkish,
  });
  browser.close();
}

const summary = Object.fromEntries(
  Object.keys(samples[0]).map((key) => [key, median(samples.map((s) => s[key] ?? 0))]),
);
console.log(JSON.stringify({ url: URL, runs: RUNS, median: summary }, null, 1));
