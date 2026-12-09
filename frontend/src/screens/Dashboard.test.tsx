import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { datasetListSchema, runListSchema } from '../api/backtest';
import type { DeploymentResponse } from '../api/deployment';
import { paperPositionListSchema } from '../api/paper';
import { DeploymentContext, type DeploymentState } from '../components/deploymentContext';
import { setActiveLocale } from '../i18n/locale';
import { englishLeftovers, renderTr } from '../test/i18n';
import { paperDto } from '../test/paperDto';
import { performanceDto } from '../test/performanceDto';
import { detailPayload, list as validationList } from '../test/validationDto';
import { Dashboard, type DashboardProps } from './Dashboard';

/**
 * Research Overview. Everything on it is read from the server by GET, every
 * widget says honestly when it is loading, empty or failed, and the status of
 * each module follows the deployment answer - failing closed when there is
 * none.
 */

const RUNTIME_OFF = { live_simulation: false, shadow_mode: false, vision: false, synthesis: false };
const RUNTIME_ON = { live_simulation: true, shadow_mode: true, vision: false, synthesis: false };

const BASE = {
  trust_policy: 'PRODUCTION',
  synthetic_symbols: [] as string[],
  disclosure: null,
  limitations: [] as string[],
};

const NORMAL: DeploymentState = {
  kind: 'normal',
  info: { ...BASE, mode: 'NORMAL', synthetic_data: false, runtime: RUNTIME_OFF },
};
const DEMO_INFO: DeploymentResponse = {
  ...BASE,
  mode: 'RESEARCH_DEMO',
  synthetic_data: true,
  trust_policy: 'RESEARCH_DEMO',
  synthetic_symbols: ['SYNTH-IDX'],
  runtime: RUNTIME_ON,
};
const DEMO: DeploymentState = { kind: 'demo', info: DEMO_INFO };
const UNKNOWN: DeploymentState = { kind: 'unknown' };

const DATASETS = datasetListSchema.parse({
  items: [
    {
      dataset_id: 'RD-0001',
      symbol: 'SYNTH-IDX',
      total_rows: 1500,
      timeframes: [
        {
          timeframe: '1H',
          candles: 1200,
          first_open_time: '2026-01-02T07:00:00+00:00',
          last_open_time: '2026-03-30T14:00:00+00:00',
        },
        {
          timeframe: '1D',
          candles: 300,
          first_open_time: '2025-01-02T00:00:00+00:00',
          last_open_time: '2026-03-31T00:00:00+00:00',
        },
      ],
      provenance:
        'Historical market data supplied by the user, stored immutably and read by digest.',
    },
  ],
  total: 1,
  offset: 0,
  limit: 25,
});

const RUNS = runListSchema.parse({
  items: [
    {
      run_id: 'BR-0001',
      configuration: 'cfg',
      dataset_id: 'RD-0001',
      symbol: 'SYNTH-IDX',
      driver_timeframe: '1H',
      strategy_id: 'ema-crossover-atr',
      strategy_version: '1.0.0',
      status: 'COMPLETED',
      boundaries_evaluated: 900,
      position_count: 14,
      created_at: '2026-04-01T10:00:00+00:00',
      updated_at: '2026-04-01T10:01:00+00:00',
    },
  ],
  total: 1,
  offset: 0,
  limit: 5,
});

const POSITIONS = paperPositionListSchema.parse({
  items: [paperDto({ symbol: 'SYNTH-IDX' })],
  total: 1,
  offset: 0,
  limit: 20,
});

const EMPTY_PAGE = { items: [], total: 0, offset: 0, limit: 20 };

interface Routes {
  datasets?: unknown;
  positions?: unknown;
  performance?: unknown;
  runs?: unknown;
  validations?: unknown;
  validation?: unknown;
}

const HAPPY: Routes = {
  datasets: DATASETS,
  positions: POSITIONS,
  performance: performanceDto(),
  runs: RUNS,
  validations: validationList(1),
  validation: detailPayload(),
};

const EMPTY: Routes = {
  datasets: { ...EMPTY_PAGE, limit: 25 },
  positions: EMPTY_PAGE,
  performance: performanceDto({
    counts: { ...performanceDto().counts, total: 0, open_exposure: 0, closed: 0 },
  }),
  runs: { ...EMPTY_PAGE, limit: 5 },
  validations: EMPTY_PAGE,
};

const requests: { path: string; method: string }[] = [];

function stubApi(routes: Routes) {
  requests.length = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    requests.push({ path, method: init?.method ?? 'GET' });
    const payload = path.includes('/backtest/datasets')
      ? routes.datasets
      : path.includes('/backtest/runs')
        ? routes.runs
        : path.includes('/paper/positions')
          ? routes.positions
          : path.includes('/paper/performance')
            ? routes.performance
            : path.includes('/validation/runs/')
              ? routes.validation
              : path.includes('/validation/runs')
                ? routes.validations
                : undefined;
    if (payload === undefined) {
      return new Response(JSON.stringify({ detail: 'store unavailable' }), { status: 503 });
    }
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

function props(): DashboardProps & Record<string, ReturnType<typeof vi.fn>> {
  return {
    onAnalyse: vi.fn(),
    onPaper: vi.fn(),
    onPerformance: vi.fn(),
    onReplay: vi.fn(),
    onBacktest: vi.fn(),
    onLive: vi.fn(),
    onShadow: vi.fn(),
    onSources: vi.fn(),
    onValidation: vi.fn(),
  };
}

function tree(state: DeploymentState, handlers: DashboardProps = props()): ReactElement {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return (
    <QueryClientProvider client={client}>
      <DeploymentContext.Provider value={state}>
        <Dashboard {...handlers} />
      </DeploymentContext.Provider>
    </QueryClientProvider>
  );
}

function card(name: string) {
  // A module card is named by its whole visible text (badge, title,
  // description); it is found by its title.
  return (
    screen.getByRole('button', {
      name: (_accessible, element) =>
        element.querySelector('.module-card__title')?.textContent === name,
    }).textContent ?? ''
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  setActiveLocale('en');
});

describe('research at a glance reads real stored records', () => {
  it('shows datasets, simulated positions, backtest runs and validations from the server', async () => {
    stubApi(HAPPY);
    render(tree(DEMO));

    const datasets = screen.getByRole('region', { name: 'Stored datasets' });
    expect(await within(datasets).findByText('SYNTH-IDX')).toBeInTheDocument();
    expect(datasets).toHaveTextContent('1,500 candles');
    expect(datasets).toHaveTextContent('1,200 candles');
    expect(datasets).toHaveTextContent(/Latest stored candle: 31 Mar 2026/);

    const positions = screen.getByRole('region', { name: 'Simulated positions' });
    expect(await within(positions).findByText('Recorded')).toBeInTheDocument();
    expect(within(positions).getByText('6')).toBeInTheDocument();
    expect(await within(positions).findByText('Partially closed')).toBeInTheDocument();

    const runs = screen.getByRole('region', { name: 'Recent backtest runs' });
    expect(await within(runs).findByText('Completed')).toBeInTheDocument();
    expect(runs).toHaveTextContent('14 simulated trades');

    const validations = screen.getByRole('region', { name: 'Recent validations' });
    expect(await within(validations).findByText(/12 holdout trades/)).toBeInTheDocument();
    expect(
      (await within(validations).findAllByText('Insufficient evidence')).length,
    ).toBeGreaterThan(0);
  });

  it('issues only GET requests on load', async () => {
    stubApi(HAPPY);
    render(tree(DEMO));
    await screen.findAllByText('Insufficient evidence');

    expect(requests.length).toBeGreaterThanOrEqual(6);
    expect(new Set(requests.map((r) => r.method))).toEqual(new Set(['GET']));
  });

  it('says what to do next when nothing is stored, never inventing a metric', async () => {
    stubApi(EMPTY);
    render(tree(NORMAL));

    expect(await screen.findByText(/No dataset is stored yet/)).toBeInTheDocument();
    expect(
      await screen.findByText(/No simulated position yet. Opening one needs verified/),
    ).toBeInTheDocument();
    expect(await screen.findByText('No backtest has been run yet.')).toBeInTheDocument();
    expect(await screen.findByText('No validation has been published yet.')).toBeInTheDocument();
    expect(screen.queryByText('Recorded')).toBeNull();
  });

  it('shows a localized error with a retry and keeps the code in technical details', async () => {
    stubApi({});
    render(tree(NORMAL));

    const datasets = screen.getByRole('region', { name: 'Stored datasets' });
    const alert = await within(datasets).findByRole('alert');
    expect(alert).toHaveTextContent('This section could not be loaded.');
    expect(within(alert).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(within(alert).getByText('Technical details')).toBeInTheDocument();
  });
});

describe('module status follows the deployment answer', () => {
  it('normal: money modules need verified metadata; live and shadow are off', () => {
    stubApi(EMPTY);
    render(tree(NORMAL));
    for (const name of ['Paper Trading', 'Backtesting', 'Strategy Validation']) {
      expect(card(name)).toContain('Needs verified metadata');
    }
    expect(card('Live Simulation')).toContain('Off in this deployment');
    expect(card('Market Replay')).toContain('Available');
  });

  it('demo: money modules are synthetic, never plainly "available"', () => {
    stubApi(EMPTY);
    render(tree(DEMO));
    for (const name of ['Paper Trading', 'Backtesting', 'Strategy Validation']) {
      expect(card(name)).toContain('Synthetic demo');
      expect(card(name)).not.toContain('Available');
    }
    expect(card('Live Simulation')).toContain('Available');
  });

  it('unknown deployment never shows any capability as available', async () => {
    stubApi(EMPTY);
    render(tree(UNKNOWN));
    for (const name of [
      'Paper Trading',
      'Performance & Journal',
      'Market Replay',
      'Backtesting',
      'Strategy Validation',
      'Data Sources',
      'Live Simulation',
      'Shadow Mode',
    ]) {
      expect(card(name), name).toContain('Status unknown');
      expect(card(name), name).not.toMatch(/Available|Synthetic demo/);
    }
    await userEvent.click(screen.getByText('What works in this installation'));
    expect(screen.queryByRole('heading', { name: 'Available' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Available in Research Demo' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Unknown' })).toBeInTheDocument();
    expect(
      screen.getByText(/could not be confirmed/, { selector: 'p.overview-hero__mode' }),
    ).toBeVisible();
  });

  it('keeps unimplemented features in a compact "outside this release" list, not as cards', () => {
    stubApi(EMPTY);
    render(tree(NORMAL));
    expect(screen.queryByRole('button', { name: /Analysis history|Watchlist/ })).toBeNull();
    expect(screen.getByText('Analysis history')).toBeInTheDocument();
    expect(screen.getByText('Watchlist')).toBeInTheDocument();
    expect(screen.getByText('Outside this release')).toBeInTheDocument();
  });

  it('keeps engineering states out of primary text', () => {
    stubApi(EMPTY);
    const { container } = render(tree(NORMAL));
    const primary = container.cloneNode(true) as HTMLElement;
    primary.querySelectorAll('details').forEach((node) => node.remove());
    expect(primary.textContent).not.toMatch(
      /ENDPOINT_NOT_WIRED|NOT_IMPLEMENTED|Not implemented|Endpoint exists|Phase \d|LIVE_SIMULATION_ENABLED/,
    );
  });
});

describe('get started', () => {
  it('walks through the workflow with buttons that navigate', async () => {
    stubApi(EMPTY);
    const handlers = props();
    render(tree(DEMO, handlers));
    const guide = screen.getByRole('region', { name: 'Get started' });

    await userEvent.click(within(guide).getByRole('button', { name: 'Browse datasets' }));
    expect(handlers.onReplay).toHaveBeenCalledTimes(1);
    await userEvent.click(within(guide).getByRole('button', { name: 'Analyse a market' }));
    await userEvent.click(within(guide).getByRole('button', { name: 'Review the risk' }));
    expect(handlers.onAnalyse).toHaveBeenCalledTimes(2);
    await userEvent.click(within(guide).getByRole('button', { name: 'Open a simulated position' }));
    expect(handlers.onPaper).toHaveBeenCalledTimes(1);
    await userEvent.click(within(guide).getByRole('button', { name: 'Run a backtest' }));
    expect(handlers.onBacktest).toHaveBeenCalledTimes(1);
    await userEvent.click(within(guide).getByRole('button', { name: 'Read validations' }));
    expect(handlers.onValidation).toHaveBeenCalledTimes(1);
    expect(within(guide).getAllByRole('listitem')).toHaveLength(6);
  });

  it('is honest in the normal installation about steps that need verified information', () => {
    stubApi(EMPTY);
    render(tree(NORMAL));
    const guide = screen.getByRole('region', { name: 'Get started' });
    expect(within(guide).getAllByText('Needs verified contract information')).toHaveLength(4);
    expect(guide).toHaveTextContent(/Backtests price positions/);
  });
});

describe('Turkish', () => {
  for (const [label, state] of [
    ['normal', NORMAL],
    ['demo', DEMO],
    ['unknown', UNKNOWN],
  ] as const) {
    it(`renders the ${label} overview with no English left over`, async () => {
      stubApi(HAPPY);
      const { container } = renderTr(tree(state));

      expect(screen.getByRole('button', { name: 'Piyasa Analizini Başlat' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Başlarken' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Araştırma durumu' })).toBeInTheDocument();
      expect(await screen.findByText(/Ayrılmış Test Kümesinde 12 işlem/)).toBeInTheDocument();
      expect(await screen.findByText('1.500 mum')).toBeInTheDocument();
      expect((await screen.findAllByText('Yetersiz Kanıt')).length).toBeGreaterThan(0);
      await userEvent.click(screen.getByText('Bu kurulumda neler çalışıyor'));

      expect(englishLeftovers(container)).toEqual([]);
    });
  }

  it('renders empty and error states in Turkish', async () => {
    stubApi({ ...EMPTY, datasets: undefined });
    const { container } = renderTr(tree(NORMAL));

    expect(await screen.findByText(/Henüz geriye dönük test çalıştırılmadı/)).toBeInTheDocument();
    expect(await screen.findByText(/Bu bölüm yüklenemedi/)).toBeInTheDocument();
    expect(englishLeftovers(container)).toEqual([]);
  });
});
