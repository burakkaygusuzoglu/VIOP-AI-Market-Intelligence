import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisRequestPayload } from '../api/analysis';
import { DeploymentContext, type DeploymentState } from '../components/deploymentContext';
import { AnalyzeMarket } from './AnalyzeMarket';

/**
 * The Research Demo's prefilled example. It loads the demo's own bundled
 * SYNTH-* CSVs into the form and stops there: nothing is analysed, saved or
 * opened until the user presses Analyse.
 */

const DEMO: DeploymentState = {
  kind: 'demo',
  info: {
    mode: 'RESEARCH_DEMO',
    synthetic_data: true,
    trust_policy: 'RESEARCH_DEMO',
    synthetic_symbols: ['SYNTH-IDX', 'SYNTH-FX'],
    disclosure: null,
    limitations: [],
  },
} as DeploymentState;

const CSV = 'open_time,open,high,low,close,volume\n2024-01-01T00:00:00Z,1,2,0.5,1.5,10\n';

function show(
  deployment: DeploymentState,
  onAnalyse = vi.fn<(p: AnalysisRequestPayload) => void>(),
) {
  render(
    <DeploymentContext.Provider value={deployment}>
      <AnalyzeMarket onAnalyse={onAnalyse} onCancel={() => {}} busy={false} error={null} />
    </DeploymentContext.Provider>,
  );
  return onAnalyse;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the bundled demo sample', () => {
  it('is not offered outside the Research Demo', () => {
    show({ kind: 'normal' });

    expect(screen.queryByRole('button', { name: /SYNTH-IDX sample/ })).toBeNull();
  });

  it('fills the form from the bundled files without analysing', async () => {
    const fetchMock = vi.fn(async () => new Response(CSV, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const onAnalyse = show(DEMO);

    await userEvent.click(screen.getByRole('button', { name: 'Load SYNTH-IDX sample' }));

    expect(await screen.findByText(/SYNTH-IDX sample loaded/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.map((call) => String((call as unknown[])[0]))).toEqual([
      '/demo-data/SYNTH-IDX_1D.csv',
      '/demo-data/SYNTH-IDX_1H.csv',
    ]);
    expect(screen.getByDisplayValue('SYNTH-IDX')).toBeInTheDocument();
    expect(screen.getByDisplayValue('100000')).toBeInTheDocument();
    expect(screen.getByDisplayValue('1000')).toBeInTheDocument();
    expect(onAnalyse).not.toHaveBeenCalled();
  });

  it('refuses a response that is not the bundled CSV', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<!doctype html><html></html>', { status: 200 })),
    );
    const onAnalyse = show(DEMO);

    await userEvent.click(screen.getByRole('button', { name: 'Load SYNTH-FX sample' }));

    await waitFor(() => expect(screen.getByText(/could not be loaded/)).toBeInTheDocument());
    expect(screen.queryByDisplayValue('SYNTH-FX')).toBeNull();
    expect(onAnalyse).not.toHaveBeenCalled();
  });
});
