/**
 * The Research Demo's bundled synthetic CSVs, served read-only by the demo
 * frontend's nginx under /demo-data/ (docker-compose.demo.yml mounts
 * demo/datasets there). The normal stack does not mount them, so this fails
 * there and the caller shows its failure message.
 */

export interface DemoSampleFile {
  readonly name: string;
  readonly content: string;
  readonly rows: number;
}

const HEADER = 'open_time,open,high,low,close,volume';

export async function fetchDemoSample(symbol: string, timeframe: string): Promise<DemoSampleFile> {
  const name = `${symbol}_${timeframe}.csv`;
  const response = await fetch(`/demo-data/${encodeURIComponent(name)}`, {
    headers: { Accept: 'text/csv' },
  });
  const content = response.ok ? await response.text() : '';
  // Refuse anything that is not the expected CSV (for example an HTML
  // fallback page) rather than handing it to the analysis.
  if (!content.startsWith(HEADER)) {
    throw new Error(`not a bundled CSV: ${name}`);
  }
  const rows = Math.max(content.trim().split('\n').length - 1, 0);
  return { name, content, rows };
}
