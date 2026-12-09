import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setActiveLocale } from '../i18n/locale';
import { englishLeftovers, renderTr } from '../test/i18n';
import { ResultCurve, type ResultPoint } from './ResultCurve';

afterEach(() => setActiveLocale('en'));

const POINTS: ResultPoint[] = [
  {
    key: 'a',
    time: '2026-03-02T12:00:00+00:00',
    amount: '100.00',
    cumulative: '100.00',
    drawdown: '0.00',
  },
  {
    key: 'b',
    time: '2026-03-03T12:00:00+00:00',
    amount: '-40.00',
    cumulative: '60.00',
    drawdown: '40.00',
  },
  {
    key: 'c',
    time: '2026-03-04T12:00:00+00:00',
    amount: '15.50',
    cumulative: '75.50',
    drawdown: '24.50',
  },
];

describe('ResultCurve', () => {
  it('labels the highest and lowest cumulative points on the axis without changing their value', () => {
    const { container } = render(
      <ResultCurve
        points={[
          {
            key: 'a',
            time: '2026-03-02T12:00:00+00:00',
            amount: '-240.000000000000000',
            cumulative: '-240.000000000000000',
            drawdown: '240.0',
          },
          {
            key: 'b',
            time: '2026-03-03T12:00:00+00:00',
            amount: '385.0',
            cumulative: '145.0',
            drawdown: '0.0',
          },
        ]}
      />,
    );
    const axis = [...container.querySelectorAll('.result-curve__axis')].map((n) => n.textContent);
    // Trailing fractional zeros dropped only: -240.000000000000000 is -240.
    expect(axis).toContain('145');
    expect(axis).toContain('-240');
    // The readout keeps the exact string.
    fireEvent.keyDown(screen.getByRole('group'), { key: 'Home' });
    expect(screen.getAllByText('-240.000000000000000', { selector: 'b' })).toHaveLength(2);
  });

  it('summarises the curve with the server strings, including the largest drawdown', () => {
    render(<ResultCurve points={POINTS} />);
    expect(
      screen.getByRole('img', {
        name: 'Cumulative realized P&L curve, 3 points. Last value 75.50. Largest drawdown 40.00.',
      }),
    ).toBeInTheDocument();
  });

  it('draws one bar and one dot per completed trade, and the drawdown pane', () => {
    const { container } = render(<ResultCurve points={POINTS} />);
    expect(container.querySelectorAll('.result-curve__bar')).toHaveLength(3);
    expect(container.querySelectorAll('.result-curve__bar--down')).toHaveLength(1);
    expect(container.querySelectorAll('.result-curve__dot')).toHaveLength(3);
    expect(container.querySelector('.result-curve__drawdown')).not.toBeNull();
  });

  it('omits the drawdown pane when the server sent no drawdown', () => {
    const { container } = render(
      <ResultCurve points={POINTS.map((point) => ({ ...point, drawdown: null }))} />,
    );
    expect(container.querySelector('.result-curve__drawdown')).toBeNull();
  });

  it('quotes the selected trade exactly from the keyboard', () => {
    const { container } = render(<ResultCurve points={POINTS} />);
    const plot = screen.getByRole('group', { name: /Result chart/ });
    fireEvent.keyDown(plot, { key: 'End' });
    fireEvent.keyDown(plot, { key: 'ArrowLeft' });
    const readout = container.querySelector('.result-curve__readout')?.textContent ?? '';
    expect(readout).toContain('Trade 2 of 3');
    expect(readout).toContain('-40.00');
    expect(readout).toContain('60.00');
    expect(readout).toContain('Drawdown 40.00');
  });

  it('renders nothing for no trades', () => {
    const { container } = render(<ResultCurve points={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('is fully Turkish in Turkish', () => {
    const { container } = renderTr(<ResultCurve points={POINTS} />);
    fireEvent.keyDown(screen.getByRole('group', { name: /Sonuç grafiği/ }), { key: 'End' });
    expect(container.textContent).toContain('İşlem 3 / 3');
    expect(container.textContent).toContain('75,50');
    expect(englishLeftovers(container)).toEqual([]);
  });
});
