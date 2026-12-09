import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { QuantileBands, SampleGauge, StatusStrip, ValueBars } from './ResearchCharts';

describe('ValueBars', () => {
  it('draws one bar per computed value, from zero, and names an uncomputable one', () => {
    const { container } = render(
      <ValueBars
        label="Expectancy per window"
        valueLegend="Evaluation"
        compareLegend="Development"
        missing="not computable"
        rows={[
          { key: '1', label: 'Window 1', value: '12.5', compare: '20.0' },
          { key: '2', label: 'Window 2', value: '-4.25', compare: '3.0' },
          { key: '3', label: 'Window 3', value: null, compare: null },
        ]}
      />,
    );
    expect(screen.getByRole('img', { name: 'Expectancy per window' })).toBeInTheDocument();
    expect(container.querySelectorAll('.research-chart__bar--up')).toHaveLength(1);
    expect(container.querySelectorAll('.research-chart__bar--down')).toHaveLength(1);
    expect(container.querySelectorAll('.research-chart__bar--compare')).toHaveLength(2);
    expect(container.textContent).toContain('not computable');
    const values = [...container.querySelectorAll('.research-chart__value')].map(
      (n) => n.textContent,
    );
    expect(values).toEqual(['12.5', '-4.25', '—']);
  });
});

describe('QuantileBands', () => {
  it('quotes P5, P50 and P95 exactly and marks the observed value', () => {
    const { container } = render(
      <QuantileBands
        label="Sequence risk"
        observedLegend="Observed"
        adverseLegend="Most adverse"
        rows={[
          {
            key: 'dd',
            label: 'Maximum drawdown',
            p05: '10.0',
            p25: '20.0',
            p50: '30.0',
            p75: '40.0',
            p95: '55.5',
            adverse: '80.0',
            observed: '35.0',
          },
        ]}
      />,
    );
    const ticks = [...container.querySelectorAll('.research-chart__tick')].map(
      (n) => n.textContent,
    );
    expect(ticks).toEqual(['P5 10.0', 'P50 30.0', 'P95 55.5']);
    expect(container.querySelector('.research-chart__observed')).not.toBeNull();
    expect(container.querySelector('.research-chart__adverse')).not.toBeNull();
  });
});

describe('SampleGauge', () => {
  it('shows the trade count against the published thresholds', () => {
    const { container } = render(
      <SampleGauge
        trades={12}
        minimum={30}
        adequate={100}
        label="Holdout sample: 12 of 30"
        minimumLabel="minimum"
        adequateLabel="adequate"
      />,
    );
    expect(screen.getByRole('img', { name: 'Holdout sample: 12 of 30' })).toBeInTheDocument();
    expect(container.querySelector('.research-chart__fill--insufficient')).not.toBeNull();
    const labels = [...container.querySelectorAll('.research-chart__threshold text')].map(
      (n) => n.textContent,
    );
    expect(labels).toEqual(['minimum 30', 'adequate 100']);
  });
});

describe('StatusStrip', () => {
  it('states each status in words, not colour alone', () => {
    render(
      <StatusStrip
        label="Scorecard"
        items={[
          { key: 'a', label: 'Expectancy', status: 'WEAK', statusLabel: 'Weak' },
          {
            key: 'b',
            label: 'Sample',
            status: 'INSUFFICIENT_EVIDENCE',
            statusLabel: 'Insufficient evidence',
          },
        ]}
      />,
    );
    const list = screen.getByRole('list', { name: 'Scorecard' });
    expect(list).toHaveTextContent('ExpectancyWeak');
    expect(list).toHaveTextContent('SampleInsufficient evidence');
  });
});
