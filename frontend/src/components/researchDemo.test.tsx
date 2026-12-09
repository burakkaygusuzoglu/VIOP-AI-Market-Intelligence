import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { DeploymentResponse } from '../api/deployment';
import { mapAnalysis } from '../api/mapAnalysis';
import { analysisDto } from '../test/dto';
import { performanceDto } from '../test/performanceDto';
import { DeploymentContext, type DeploymentState } from './deploymentContext';
import { PerformanceOverview } from './PerformanceOverview';
import { RiskSummaryCard } from './RiskSummaryCard';

/**
 * WP1 - the Research Demo can never be mistaken for real market evidence.
 *
 * - The banner is on every screen in demo mode, has no control that hides it,
 *   and is absent in the normal application.
 * - If the mode cannot be confirmed, the shell says so rather than assuming
 *   the normal application.
 * - Every result surface the demo makes operational carries the badge.
 */

const DEMO: DeploymentResponse = {
  mode: 'RESEARCH_DEMO',
  synthetic_data: true,
  trust_policy: 'RESEARCH_DEMO',
  synthetic_symbols: ['SYNTH-FX', 'SYNTH-IDX'],
  disclosure: 'Research Demo - synthetic market data and TEST_FIXTURE contract metadata.',
  limitations: ['Instruments (SYNTH-*) and their contract specifications are invented.'],
};

const NORMAL: DeploymentResponse = {
  mode: 'NORMAL',
  synthetic_data: false,
  trust_policy: 'PRODUCTION',
  synthetic_symbols: [],
  disclosure: null,
  limitations: [],
};

function stubFetch(deployment: DeploymentResponse | 'fail' | 'invalid') {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : String(input);
    if (url.includes('/deployment')) {
      if (deployment === 'fail') return { ok: false, status: 503, json: async () => ({}) };
      if (deployment === 'invalid') {
        // 200 with a body that is not a deployment answer, e.g. a proxy page.
        return { ok: true, status: 200, json: async () => ({ mode: 'SOMETHING_ELSE' }) };
      }
      return { ok: true, status: 200, json: async () => deployment };
    }
    return { ok: false, status: 503, json: async () => ({ detail: 'not in this test' }) };
  });
}

function renderApp() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

function inDeployment(state: DeploymentState, node: ReactElement) {
  return render(<DeploymentContext.Provider value={state}>{node}</DeploymentContext.Provider>);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

// The dashboard module cards; each is named by its title.
const SCREENS = [
  'Start Market Analysis',
  'Paper Trading',
  'Performance & Journal',
  'Market Replay',
  'Backtesting',
  'Live Simulation',
  'Shadow Mode',
  'Data Sources',
  'Strategy Validation',
];

describe('the Research Demo banner', () => {
  it('is shown on the dashboard and on every screen, with nothing that hides it', async () => {
    stubFetch(DEMO);
    const user = userEvent.setup();
    renderApp();

    const banner = await screen.findByTestId('research-demo-banner');
    expect(banner).toHaveTextContent('RESEARCH DEMO');
    expect(banner).toHaveTextContent(/not real market evidence/i);
    expect(banner).toHaveTextContent('SYNTH-IDX');
    expect(banner.querySelectorAll('button')).toHaveLength(0);
    expect(screen.getByTestId('research-demo-navtag')).toHaveTextContent('RESEARCH DEMO');

    for (const name of SCREENS) {
      // The dashboard card, not the sidebar entry of the same name.
      await user.click(
        within(
          screen.getByRole('main').querySelector('.dashboard-screen') as HTMLElement,
        ).getByRole('button', {
          // A module card by its title; any other button by its name.
          name: (accessible, element) =>
            accessible === name ||
            element.querySelector('.module-card__title')?.textContent === name,
        }),
      );
      expect(screen.getByTestId('research-demo-banner')).toBeInTheDocument();
      // The primary navigation's Dashboard entry.
      const [back] = screen.getAllByRole('button', { name: 'Research Overview' });
      if (back === undefined) throw new Error('no way back to the dashboard');
      await user.click(back);
    }
  });

  it('is absent in the normal application', async () => {
    stubFetch(NORMAL);
    renderApp();

    await waitFor(() => expect(screen.getByText('Start Market Analysis')).toBeInTheDocument());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByTestId('research-demo-banner')).toBeNull();
    expect(screen.queryByText(/could not be confirmed/)).toBeNull();
    expect(screen.queryByTestId('research-demo-navtag')).toBeNull();
  });

  it('says so when the mode cannot be confirmed, rather than assuming normal', async () => {
    stubFetch('fail');
    renderApp();

    expect(await screen.findByText(/Deployment mode could not be confirmed/)).toBeInTheDocument();
  });
});

describe('an invalid deployment answer', () => {
  it('is treated as unconfirmed, never as the normal application', async () => {
    stubFetch('invalid');
    renderApp();

    expect(await screen.findByText(/Deployment mode could not be confirmed/)).toBeInTheDocument();
  });
});

describe('the SYNTHETIC DEMO badge', () => {
  const demoState: DeploymentState = { kind: 'demo', info: DEMO };

  function demoRisk() {
    const dto = analysisDto();
    dto.risk.contract = {
      symbol: 'SYNTH-IDX',
      verified: false,
      multiplier: '10',
      multiplier_status: 'TEST_FIXTURE',
      tick_size: '0.5',
      tick_size_status: 'TEST_FIXTURE',
      asset_class: 'FUTURES',
      asset_class_status: 'UNVERIFIED',
    };
    dto.risk.available = true;
    dto.risk.outcome = 'ALLOWED';
    dto.risk.unavailable_reasons = [];
    dto.risk.facts = [
      {
        id: 'FACT-ALLOWED_CONTRACTS',
        label: 'Allowed contracts',
        raw: '10',
        unit: 'contracts',
        source: 'CALCULATED',
        currency: null,
      },
    ];
    return mapAnalysis(dto).risk;
  }

  it('marks a risk result computed from TEST_FIXTURE metadata, and says what it rests on', () => {
    const risk = demoRisk();
    inDeployment(demoState, <RiskSummaryCard risk={risk} />);

    expect(risk.facts.length).toBeGreaterThan(0);
    expect(screen.getByText('SYNTHETIC DEMO')).toBeInTheDocument();
    expect(screen.getByText(/invented for the Research Demo/)).toBeInTheDocument();
    expect(screen.queryByText(/are not performed/)).toBeNull();
  });

  it('marks a performance report', () => {
    inDeployment(demoState, <PerformanceOverview dto={performanceDto()} mode="BEGINNER" />);
    expect(screen.getByText('SYNTHETIC DEMO')).toBeInTheDocument();
  });

  it('marks a result as unconfirmed when the mode cannot be confirmed', () => {
    inDeployment({ kind: 'unknown' }, <RiskSummaryCard risk={demoRisk()} />);
    expect(screen.getByText('MODE UNCONFIRMED')).toBeInTheDocument();
    expect(screen.queryByText('SYNTHETIC DEMO')).toBeNull();
  });

  it('is absent outside the demo', () => {
    inDeployment({ kind: 'normal' }, <RiskSummaryCard risk={demoRisk()} />);
    expect(screen.queryByText('SYNTHETIC DEMO')).toBeNull();
  });

  /**
   * Every result surface that the demo makes operational. A source check,
   * because several of these only render after multi-step API flows; the
   * component behaviour itself is covered above.
   */
  it.each([
    'components/RiskSummaryCard.tsx',
    'components/PaperPositionDetail.tsx',
    'components/PerformanceOverview.tsx',
    'components/PerformanceBreakdowns.tsx',
    'components/JournalPanel.tsx',
    'screens/PaperTrading.tsx',
    'screens/Backtest.tsx',
    'screens/Validation.tsx',
    'screens/Replay.tsx',
  ])('is rendered by %s', (file) => {
    const source = readFileSync(join(process.cwd(), 'src', file), 'utf8');
    expect(source).toContain('<SyntheticDemoBadge />');
  });
});
