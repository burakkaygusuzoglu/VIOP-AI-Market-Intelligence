import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import type { Candle, ChartSeries } from '../domain/models';
import { setActiveLocale } from '../i18n/locale';
import { englishLeftovers, renderTr } from '../test/i18n';
import { plannedChartLevels, positionChartLevels } from '../domain/chartLevels';
import { CandlestickChart } from './CandlestickChart';

afterEach(() => setActiveLocale('en'));

function candle(
  hour: number,
  open: string,
  high: string,
  low: string,
  close: string,
  volume = '1500',
): Candle {
  const hh = String(hour).padStart(2, '0');
  return {
    openTime: `2026-03-02T${hh}:00:00+00:00`,
    open,
    high,
    low,
    close,
    volume,
    isClosed: true,
  };
}

function series(overrides: Partial<ChartSeries> = {}): ChartSeries {
  return {
    timeframe: '1H',
    candles: [
      candle(10, '12450.25', '12480.50', '12440.00', '12470.75', '1500'),
      candle(11, '12470.75', '12475.00', '12420.10', '12430.30', '2100'),
      candle(12, '12430.30', '12500.00', '12425.00', '12495.85', '900'),
    ],
    zones: [{ id: 'z1', kind: 'SUPPORT', lower: '12420.00', upper: '12435.00', score: 60 }],
    analysedCount: 3,
    omittedCount: 0,
    windowPolicy: 'latest-400/v1',
    overlays: [{ key: 'ema20', label: 'EMA 20', values: [null, '12455.10', '12460.40'] }],
    ...overrides,
  };
}

function plot(): HTMLElement {
  return screen.getByRole('group', { name: /arrow keys/ });
}

describe('CandlestickChart geometry', () => {
  it('does not stretch: preserves the aspect ratio and keeps a readable body width', () => {
    const { container } = render(<CandlestickChart series={series()} symbol="SYNTH-IDX" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('preserveAspectRatio')).toBe('xMidYMid meet');
    const body = container.querySelector('.chart__body');
    const width = Number(body?.getAttribute('width'));
    expect(width).toBeGreaterThan(1);
    expect(width).toBeLessThanOrEqual(18);
  });

  it('draws a price axis whose labels are round scale values, hidden from assistive technology', () => {
    const { container } = render(<CandlestickChart series={series()} symbol="SYNTH-IDX" />);
    const axis = container.querySelector('.chart__axis--price');
    expect(axis?.getAttribute('aria-hidden')).toBe('true');
    const labels = [...(axis?.querySelectorAll('text') ?? [])].map((node) => node.textContent);
    expect(labels.length).toBeGreaterThanOrEqual(3);
    expect(labels.length).toBeLessThanOrEqual(10);
    // Built from integers, never a float rendering such as 12440.000000001.
    for (const label of labels) expect(label).toMatch(/^\d{1,3}(,\d{3})*(\.\d+)?$/);
    expect(container.querySelectorAll('.chart__grid').length).toBe(labels.length);
  });

  it('labels the time axis in UTC', () => {
    const { container } = render(<CandlestickChart series={series()} symbol="SYNTH-IDX" />);
    const labels = [...container.querySelectorAll('.chart__axis--time text')].map(
      (node) => node.textContent,
    );
    expect(labels).toContain('10:00');
    expect(labels).toContain('12:00');
  });

  it('draws a volume pane when candles carry volume', () => {
    const { container } = render(<CandlestickChart series={series()} symbol="SYNTH-IDX" />);
    expect(container.querySelectorAll('.chart__volume-bar')).toHaveLength(3);
  });

  it('draws no volume pane when no candle has volume', () => {
    const base = series();
    const noVolume = series({
      candles: base.candles.map((bar) => ({ ...bar, volume: '0' })),
    });
    const { container } = render(<CandlestickChart series={noVolume} symbol="SYNTH-IDX" />);
    expect(container.querySelector('.chart__volume')).toBeNull();
  });

  it('keeps zones, overlays and the accessible summary', () => {
    const { container } = render(<CandlestickChart series={series()} symbol="SYNTH-IDX" />);
    expect(container.querySelector('.chart__zone--support')).not.toBeNull();
    expect(container.querySelectorAll('.chart__overlay-line')).toHaveLength(1);
    expect(screen.getByRole('img', { name: /SYNTH-IDX 1H candlestick chart/ })).toBeInTheDocument();
    expect(container.querySelector('desc')?.textContent).toContain('12,420.10');
  });
});

describe('CandlestickChart readout', () => {
  it('shows a hint until a candle is selected', () => {
    render(<CandlestickChart series={series()} symbol="SYNTH-IDX" />);
    expect(screen.getByText(/use the arrow keys/)).toBeInTheDocument();
  });

  it('selects candles with the keyboard and quotes their exact strings', () => {
    const { container } = render(<CandlestickChart series={series()} symbol="SYNTH-IDX" />);
    const target = plot();
    expect(target.tabIndex).toBe(0);

    fireEvent.keyDown(target, { key: 'ArrowLeft' });
    const readout = container.querySelector('.chart__readout');
    expect(readout?.textContent).toContain('12,495.85');
    expect(readout?.textContent).toContain('12,500.00');
    expect(readout?.textContent).toContain('900');
    expect(readout?.textContent).toContain('UTC');
    expect(container.querySelectorAll('.chart__candle--active')).toHaveLength(1);
    expect(container.querySelector('.chart__crosshair')?.textContent).toBe('12,495.85');

    fireEvent.keyDown(target, { key: 'ArrowLeft' });
    expect(readout?.textContent).toContain('12,430.30');

    fireEvent.keyDown(target, { key: 'Home' });
    expect(readout?.textContent).toContain('12,450.25');

    fireEvent.keyDown(target, { key: 'End' });
    expect(readout?.textContent).toContain('12,495.85');

    fireEvent.keyDown(target, { key: 'Escape' });
    expect(container.querySelector('.chart__candle--active')).toBeNull();
    expect(container.querySelector('.chart__crosshair')).toBeNull();
  });

  it('follows the pointer and clears when it leaves', () => {
    const { container } = render(<CandlestickChart series={series()} symbol="SYNTH-IDX" />);
    const svg = container.querySelector('svg') as SVGSVGElement;
    svg.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 1000, height: 380, right: 1000, bottom: 380 }) as DOMRect;

    // The plot spans x = 8..924; three candles, so x = 20 is the first one.
    // jsdom has no PointerEvent; a MouseEvent named `pointermove` carries the
    // coordinates React reads.
    fireEvent(svg, new MouseEvent('pointermove', { bubbles: true, clientX: 20, clientY: 100 }));
    expect(container.querySelector('.chart__readout')?.textContent).toContain('12,450.25');

    fireEvent.pointerLeave(svg);
    expect(container.querySelector('.chart__candle--active')).toBeNull();
  });

  it('marks a forming candle in the readout', () => {
    const base = series();
    const forming = series({
      candles: [...base.candles.slice(0, 2), { ...(base.candles[2] as Candle), isClosed: false }],
    });
    const { container } = render(<CandlestickChart series={forming} symbol="SYNTH-IDX" />);
    fireEvent.keyDown(plot(), { key: 'End' });
    expect(container.querySelector('.chart__readout-forming')?.textContent).toMatch(/Forming/);
  });
});

describe('CandlestickChart in Turkish', () => {
  it('localises labels and numbers and leaves no English behind', () => {
    const { container } = renderTr(<CandlestickChart series={series()} symbol="SYNTH-IDX" />);
    const target = screen.getByRole('group', { name: /ok tuşlarını/ });
    fireEvent.keyDown(target, { key: 'End' });

    const readout = container.querySelector('.chart__readout')?.textContent ?? '';
    expect(readout).toContain('Kapanış');
    expect(readout).toContain('12.495,85');
    expect(container.querySelector('.chart__volume')?.textContent).toContain('Hacim');
    for (const label of container.querySelectorAll('.chart__axis--price text')) {
      expect(label.textContent).not.toMatch(/\d,\d{3}\b/);
    }
    expect(englishLeftovers(container)).toEqual([]);
  });
});

function longSeries(n = 60): ChartSeries {
  const candles: Candle[] = [];
  for (let i = 0; i < n; i += 1) {
    const day = String(1 + Math.floor(i / 24)).padStart(2, '0');
    const hour = String(i % 24).padStart(2, '0');
    const base = 100 + i;
    candles.push({
      openTime: `2026-03-${day}T${hour}:00:00+00:00`,
      open: `${base}.00`,
      high: `${base + 1}.50`,
      low: `${base - 1}.25`,
      close: `${base}.75`,
      volume: '1000',
      isClosed: true,
    });
  }
  const rsi = candles.map((_, i) => (i < 14 ? null : `${40 + (i % 20)}.5`));
  return {
    timeframe: '1H',
    candles,
    zones: [],
    analysedCount: n,
    omittedCount: 0,
    windowPolicy: 'latest-400/v1',
    overlays: [{ key: 'ema20', label: 'EMA 20', values: candles.map((x) => x.close) }],
    oscillators: [
      { key: 'rsi', label: 'RSI 14', series: [{ key: 'rsi', label: 'RSI 14', values: rsi }] },
      {
        key: 'macd',
        label: 'MACD 12,26,9',
        series: [
          { key: 'macd', label: 'MACD', values: candles.map(() => '0.40') },
          { key: 'signal', label: 'Signal', values: candles.map(() => '0.25') },
          { key: 'histogram', label: 'Histogram', values: candles.map(() => '0.15') },
        ],
      },
    ],
  };
}

describe('CandlestickChart view controls', () => {
  it('zooms, pans and resets over the candle window', async () => {
    const user = userEvent.setup();
    const { container } = render(<CandlestickChart series={longSeries()} symbol="SYNTH-IDX" />);
    const toolbar = screen.getByRole('toolbar', { name: 'Chart view' });
    expect(toolbar).toHaveTextContent('Showing candles 1–60 of 60');
    expect(screen.getByRole('button', { name: /Zoom out/ })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Zoom in/ }));
    expect(container.querySelectorAll('.chart__candle')).toHaveLength(30);
    expect(toolbar).toHaveTextContent('Showing candles 16–45 of 60');

    await user.click(screen.getByRole('button', { name: /Earlier candles/ }));
    expect(toolbar).toHaveTextContent('Showing candles 8–37 of 60');

    await user.click(screen.getByRole('button', { name: 'Show all' }));
    expect(container.querySelectorAll('.chart__candle')).toHaveLength(60);
  });

  it('zooms and pans from the keyboard and never leaves the data', () => {
    const { container } = render(<CandlestickChart series={longSeries()} symbol="SYNTH-IDX" />);
    const target = plot();
    fireEvent.keyDown(target, { key: '+' });
    fireEvent.keyDown(target, { key: '+' });
    expect(container.querySelectorAll('.chart__candle')).toHaveLength(15);
    for (let i = 0; i < 20; i += 1) fireEvent.keyDown(target, { key: 'PageUp' });
    expect(screen.getByRole('toolbar')).toHaveTextContent('Showing candles 1–15 of 60');
    for (let i = 0; i < 20; i += 1) fireEvent.keyDown(target, { key: 'PageDown' });
    expect(screen.getByRole('toolbar')).toHaveTextContent('Showing candles 46–60 of 60');
    fireEvent.keyDown(target, { key: '0' });
    expect(container.querySelectorAll('.chart__candle')).toHaveLength(60);
  });

  it('shows no view controls for a short series', () => {
    render(<CandlestickChart series={series()} symbol="SYNTH-IDX" />);
    expect(screen.queryByRole('toolbar')).toBeNull();
  });
});

describe('CandlestickChart indicator panes', () => {
  it('draws RSI and MACD panes from the backend series and quotes their values', () => {
    const { container } = render(<CandlestickChart series={longSeries()} symbol="SYNTH-IDX" />);
    expect(screen.getByRole('img', { name: 'RSI 14' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'MACD 12,26,9' })).toBeInTheDocument();
    expect(container.querySelectorAll('.chart__histogram-bar')).toHaveLength(60);
    // The RSI line breaks at its warm-up instead of drawing values never computed.
    expect(container.querySelectorAll('.chart__pane--rsi polyline')).toHaveLength(1);

    fireEvent.keyDown(plot(), { key: 'End' });
    const readout = container.querySelector('.chart__readout')?.textContent ?? '';
    expect(readout).toContain('RSI 14 59.5');
    expect(readout).toContain('MACD 0.40');
    expect(readout).toContain('Signal 0.25');
    expect(readout).toContain('EMA 20 159.75');
  });

  it('toggles an indicator from its legend entry', async () => {
    const user = userEvent.setup();
    render(<CandlestickChart series={longSeries()} symbol="SYNTH-IDX" />);
    const legend = screen.getByRole('group', { name: 'Indicators' });
    const rsi = within(legend).getByRole('button', { name: 'RSI 14' });
    expect(rsi).toHaveAttribute('aria-pressed', 'true');
    await user.click(rsi);
    expect(rsi).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('img', { name: 'RSI 14' })).toBeNull();
  });
});

describe('CandlestickChart levels and markers', () => {
  it('draws the user levels with their exact prices, inside the scale', () => {
    const levels = [
      { key: 'entry', kind: 'entry' as const, label: 'Your planned entry', price: '12490.25' },
      { key: 'stop', kind: 'stop' as const, label: 'Your stop', price: '12300.00' },
    ];
    const { container } = render(
      <CandlestickChart
        series={series()}
        symbol="SYNTH-IDX"
        levels={levels}
        levelsNote="The lines are the entry and stop you entered. The analysis does not propose prices."
      />,
    );
    const labels = [...container.querySelectorAll('.chart__level-label text')];
    const texts = labels.map((n) => n.textContent);
    expect(texts).toEqual(['Your planned entry 12,490.25', 'Your stop 12,300.00']);
    // Every label is drawn after every line, so no line crosses a label.
    const svg = container.querySelector('.chart__level')?.closest('svg');
    const order = [
      ...(svg?.querySelectorAll('.chart__level line, .chart__level-label text') ?? []),
    ];
    expect(order.map((n) => n.tagName.toLowerCase())).toEqual(['line', 'line', 'text', 'text']);
    // 12300 is below every candle; the scale widened to keep the line visible.
    const stop = Number(container.querySelector('.chart__level--stop line')?.getAttribute('y1'));
    expect(stop).toBeGreaterThan(0);
    expect(stop).toBeLessThan(380);
    expect(screen.getByText(/does not propose prices/)).toBeInTheDocument();
  });

  it('moves a label down rather than drawing it over a close neighbour', () => {
    const levels = [
      { key: 'entry', kind: 'entry' as const, label: 'Your planned entry', price: '12490.25' },
      { key: 'stop', kind: 'stop' as const, label: 'Your stop', price: '12489.75' },
    ];
    const { container } = render(
      <CandlestickChart series={series()} symbol="SYNTH-IDX" levels={levels} />,
    );
    const ys = [...container.querySelectorAll('.chart__level-label text')]
      .map((n) => Number(n.getAttribute('y')))
      .sort((a, b) => a - b);
    expect(ys).toHaveLength(2);
    expect((ys[1] ?? 0) - (ys[0] ?? 0)).toBeGreaterThanOrEqual(13);
  });

  it('marks fills on their own candle and drops fills outside the drawing', () => {
    const markers = [
      {
        key: 'in',
        time: '2026-03-02T11:30:00+00:00',
        price: '12440.00',
        kind: 'entry' as const,
        side: 'LONG' as const,
        label: 'Entry fill',
      },
      {
        key: 'later',
        time: '2026-03-09T11:00:00+00:00',
        price: '12440.00',
        kind: 'exit' as const,
        side: 'LONG' as const,
        label: 'Exit fill',
      },
    ];
    const { container } = render(
      <CandlestickChart series={series()} symbol="SYNTH-IDX" markers={markers} />,
    );
    expect(container.querySelectorAll('.chart__marker')).toHaveLength(1);
    fireEvent.keyDown(plot(), { key: 'Home' });
    fireEvent.keyDown(plot(), { key: 'ArrowRight' });
    expect(container.querySelector('.chart__readout')?.textContent).toContain(
      'Entry fill 12,440.00',
    );
  });

  it('draws no level the risk engine rejected', () => {
    const labels = { entry: 'e', stop: 's' };
    const planned = { entry: '100', stop: '99' };
    expect(plannedChartLevels(planned, 'INVALID', labels)).toEqual([]);
    expect(plannedChartLevels(planned, 'ALLOWED', labels).map((l) => l.kind)).toEqual([
      'entry',
      'stop',
    ]);
    expect(plannedChartLevels({ entry: '100', stop: null }, 'UNAVAILABLE', labels)).toHaveLength(1);
    expect(plannedChartLevels(undefined, 'ALLOWED', labels)).toEqual([]);
  });

  it('localises the view controls in Turkish', () => {
    const { container } = renderTr(<CandlestickChart series={longSeries()} symbol="SYNTH-IDX" />);
    expect(screen.getByRole('toolbar', { name: 'Grafik görünümü' })).toHaveTextContent(
      '60 mumdan 1–60 arası gösteriliyor',
    );
    expect(screen.getByRole('button', { name: /Yakınlaştır/ })).toBeInTheDocument();
    expect(englishLeftovers(container)).toEqual([]);
  });
});

describe('positionChartLevels', () => {
  const labels = {
    entry: (p: string) => `${p} entry`,
    stop: (p: string) => `${p} stop`,
    target: (p: string, i: number) => `${p} target ${i}`,
  };
  const base = {
    id: 'PP-0000000000000000abcdef',
    symbol: 'SYNTH-IDX',
    remaining: 1,
    entry_fill_price: '100.5',
    stop: '98.0',
    targets: [
      { index: 1, price: '104.0', filled: true },
      { index: 2, price: '106.0', filled: false },
    ],
  };

  it('draws the recorded entry fill, stop and unfilled targets of an open position', () => {
    const levels = positionChartLevels([base], 'SYNTH-IDX', labels);
    expect(levels.map((l) => [l.kind, l.price, l.label])).toEqual([
      ['entry', '100.5', '…abcdef entry'],
      ['stop', '98.0', '…abcdef stop'],
      ['target', '106.0', '…abcdef target 2'],
    ]);
  });

  it('draws nothing for a closed, unfilled or other-symbol position', () => {
    expect(positionChartLevels([{ ...base, remaining: 0 }], 'SYNTH-IDX', labels)).toEqual([]);
    expect(positionChartLevels([{ ...base, entry_fill_price: null }], 'SYNTH-IDX', labels)).toEqual(
      [],
    );
    expect(positionChartLevels([base], 'SYNTH-FX', labels)).toEqual([]);
  });
});
