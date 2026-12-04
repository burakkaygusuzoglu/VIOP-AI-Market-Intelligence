import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { formatMarketTime } from './domain/performance';
import { formatTimestamp } from './format/display';
import { en } from './i18n/en';
import { DeploymentContext } from './components/deploymentContext';
import { Dashboard } from './screens/Dashboard';

/**
 * v1.0.0 shell: product identity, one persistent primary navigation, and
 * English formatting everywhere.
 */

function renderApp() {
  vi.stubGlobal('fetch', async () => ({ ok: false, status: 503, json: async () => ({}) }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('identity', () => {
  it('uses the v1.0.0 product name and subtitle', () => {
    renderApp();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('VIOP Intelligence');
    expect(
      screen.getByText('AI-Assisted Market Intelligence & Strategy Research Platform'),
    ).toBeInTheDocument();
    expect(en.appName).toBe('VIOP Intelligence');
  });
});

describe('primary navigation', () => {
  it('lists every screen once and marks the current one', async () => {
    const user = userEvent.setup();
    renderApp();
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    const items = within(nav).getAllByRole('button');
    expect(items.map((item) => item.textContent)).toEqual([
      'Dashboard',
      'Market Analysis',
      'Paper Trading',
      'Performance & Journal',
      'Replay',
      'Backtesting',
      'Strategy Validation',
      'Data Sources',
      'Live Simulation',
      'Shadow Mode',
    ]);
    expect(within(nav).getByRole('button', { name: 'Dashboard' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await user.click(within(nav).getByRole('button', { name: 'Backtesting' }));

    expect(within(nav).getByRole('button', { name: 'Backtesting' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('button', { name: 'Dashboard' })).not.toHaveAttribute(
      'aria-current',
    );
  });
});

describe('English date formatting', () => {
  it('formats timestamps in English and names the zone', () => {
    expect(formatTimestamp('2025-04-16T09:30:00Z')).toBe('16 Apr 2025, 09:30 UTC');
    expect(formatMarketTime('2025-04-16T09:30:00Z')).toBe('16 Apr 2025 09:30 UTC');
  });
});

describe('Research Overview cards report the real runtime', () => {
  const noop = () => undefined;
  const props = {
    onAnalyse: noop,
    onPaper: noop,
    onPerformance: noop,
    onReplay: noop,
    onBacktest: noop,
    onLive: noop,
    onShadow: noop,
    onSources: noop,
    onValidation: noop,
  };
  const runtimeOff = {
    live_simulation: false,
    shadow_mode: false,
    vision: false,
    synthesis: false,
  };
  const base = {
    synthetic_data: false,
    trust_policy: 'PRODUCTION',
    synthetic_symbols: [],
    disclosure: null,
    limitations: [],
    runtime: runtimeOff,
  };

  function card(name: string) {
    return screen.getByRole('button', { name }).textContent ?? '';
  }

  it('normal: money modules need verified metadata; live and shadow are off', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DeploymentContext.Provider value={{ kind: 'normal', info: { ...base, mode: 'NORMAL' } }}>
          <Dashboard {...props} />
        </DeploymentContext.Provider>
      </QueryClientProvider>,
    );
    for (const name of ['Paper Trading', 'Backtesting', 'Strategy Validation']) {
      expect(card(name)).toContain('Needs verified metadata');
    }
    expect(card('Live Simulation')).toContain('Off in this deployment');
    expect(card('Shadow Mode')).toContain('Off in this deployment');
    expect(screen.queryByText(/[A-Z]{4,} \(SIMULATION\)/)).toBeNull();
  });

  it('demo: money modules are labelled synthetic, never "available"', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DeploymentContext.Provider
          value={{ kind: 'demo', info: { ...base, mode: 'RESEARCH_DEMO', synthetic_data: true } }}
        >
          <Dashboard {...props} />
        </DeploymentContext.Provider>
      </QueryClientProvider>,
    );
    for (const name of ['Paper Trading', 'Backtesting', 'Strategy Validation']) {
      expect(card(name)).toContain('Synthetic demo');
      expect(card(name)).not.toContain('Available');
    }
  });
});
