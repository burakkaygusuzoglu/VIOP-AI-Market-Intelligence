import { useCallback, useId, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { formatDecimal, formatTimestamp } from '../format/display';
import { useT } from '../i18n';
import './ResultCurve.css';

/**
 * Cumulative realized result, per-trade result and drawdown, one point per
 * completed position, in closing order.
 *
 * Every value is the backend's own string: `cumulative` and `amount` from the
 * performance timeline, `drawdown` from the domain's `drawdown_curve` (whose
 * maximum is the reported maximum drawdown). The browser computes only pixel
 * positions. The horizontal axis is the trade sequence, not time: the points
 * are discrete closes, and spacing them by date would draw a slope between
 * trades that no trade produced.
 *
 * It is not an equity curve. The application holds no capital history, so the
 * line starts at zero and moves only by realized results.
 */

export interface ResultPoint {
  readonly key: string;
  readonly time: string;
  readonly amount: string;
  readonly cumulative: string;
  /** Distance below the running peak, or `null` when the server gave none. */
  readonly drawdown: string | null;
}

const FALLBACK_WIDTH = 720;
const MIN_WIDTH = 300;
const HEIGHT = 300;
const PAD = { top: 10, right: 70, bottom: 10, left: 8 };
const GAP = 14;
/** Each pane's title has a strip of its own above the plot. */
const TITLE = 14;
/** Shares of the inner height: cumulative line, trade bars, drawdown. */
const SHARES = [0.5, 0.25, 0.25] as const;

function num(value: string | null): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

interface Pane {
  /** Where the pane's title strip starts. */
  readonly labelTop: number;
  readonly top: number;
  readonly bottom: number;
  readonly y: (value: number) => number;
}

function pane(labelTop: number, total: number, min: number, max: number): Pane {
  const low = Math.min(min, 0);
  const high = Math.max(max, 0);
  const span = high - low || 1;
  const top = labelTop + TITLE;
  const height = Math.max(total - TITLE, 1);
  const bottom = top + height;
  // Every value zero: the zero line sits mid-pane rather than on its edge.
  if (high === low) return { labelTop, top, bottom, y: () => top + height / 2 };
  return { labelTop, top, bottom, y: (value) => top + ((high - value) / span) * height };
}

/**
 * An axis label: the payload's own decimal string with only its trailing
 * fractional zeros removed, which never changes the value ("-60.000" and
 * "-60" are the same number). The readout and the table keep the exact string.
 */
function axisDecimal(raw: string | null): string | null {
  if (raw === null || !/^-?\d+(\.\d+)?$/.test(raw)) return raw;
  return raw.includes('.') ? raw.replace(/0+$/, '').replace(/\.$/, '') : raw;
}

/** Index of the highest or lowest value; the label shows that point's own string. */
function extremeIndex(values: readonly number[], pick: 'max' | 'min'): number {
  let best = 0;
  values.forEach((value, index) => {
    const current = values[best] ?? 0;
    if (pick === 'max' ? value > current : value < current) best = index;
  });
  return best;
}

export function ResultCurve({ points }: { readonly points: readonly ResultPoint[] }) {
  const m = useT().performance.curve;
  const titleId = useId();
  const readoutId = useId();
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  const [selected, setSelected] = useState<number | null>(null);

  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const measured = entries[0]?.contentRect.width ?? 0;
      if (measured > 0) setWidth(Math.max(MIN_WIDTH, Math.round(measured)));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const count = points.length;
  if (count === 0) return null;

  const hasDrawdown = points.some((point) => point.drawdown !== null);
  const inner = HEIGHT - PAD.top - PAD.bottom - GAP * 2;
  const shares = hasDrawdown ? SHARES : ([0.62, 0.38, 0] as const);
  const cumulativeValues = points.map((point) => num(point.cumulative));
  const amounts = points.map((point) => num(point.amount));
  const drawdowns = points.map((point) => -num(point.drawdown));

  const top = pane(
    PAD.top,
    inner * shares[0],
    Math.min(...cumulativeValues),
    Math.max(...cumulativeValues),
  );
  const middle = pane(
    top.bottom + GAP,
    inner * shares[1],
    Math.min(...amounts),
    Math.max(...amounts),
  );
  const bottom = pane(middle.bottom + GAP, inner * shares[2], Math.min(...drawdowns), 0);

  const plotRight = width - PAD.right;
  const band = (plotRight - PAD.left) / count;
  const x = (index: number) => PAD.left + band * index + band / 2;
  const barWidth = Math.min(Math.max(band * 0.6, 1), 16);

  const line = [
    `${PAD.left},${top.y(0)}`,
    ...points.map((_, i) => `${x(i)},${top.y(cumulativeValues[i] ?? 0)}`),
  ].join(' ');
  const area = [
    `${x(0)},${bottom.y(0)}`,
    ...points.map((_, i) => `${x(i)},${bottom.y(drawdowns[i] ?? 0)}`),
    `${x(count - 1)},${bottom.y(0)}`,
  ].join(' ');

  const active = selected !== null && selected < count ? selected : null;
  const point = active !== null ? points[active] : undefined;
  const select = (index: number) => setSelected(Math.min(Math.max(index, 0), count - 1));

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const scale = Math.min(rect.width / width, rect.height > 0 ? rect.height / HEIGHT : Infinity);
    const offset = (rect.width - width * scale) / 2;
    const viewX = (event.clientX - rect.left - offset) / scale;
    const index = Math.floor((viewX - PAD.left) / band);
    if (Number.isFinite(index)) select(index);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    switch (event.key) {
      case 'ArrowLeft':
        select(active === null ? count - 1 : active - 1);
        break;
      case 'ArrowRight':
        select(active === null ? count - 1 : active + 1);
        break;
      case 'Home':
        select(0);
        break;
      case 'End':
        select(count - 1);
        break;
      case 'Escape':
        if (active === null) return;
        setSelected(null);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const last = points[count - 1];
  const paneLabel = (text: string, at: number) => (
    <text className="result-curve__pane-label" x={PAD.left + 2} y={at + 10}>
      {text}
    </text>
  );
  const zeroLabel = (p: Pane) => (
    <g aria-hidden="true">
      <line className="result-curve__zero" x1={PAD.left} x2={plotRight} y1={p.y(0)} y2={p.y(0)} />
      <text className="result-curve__axis" x={plotRight + 6} y={p.y(0)} dy="0.32em">
        0
      </text>
    </g>
  );

  return (
    <div className="result-curve" ref={measure}>
      <div className="result-curve__readout" id={readoutId} aria-live="polite">
        {point ? (
          <>
            <span className="result-curve__readout-label">
              {m.trade(String((active ?? 0) + 1), String(count))}
            </span>
            <time dateTime={point.time}>{formatTimestamp(point.time)}</time>
            <span>
              {m.result} <b>{formatDecimal(point.amount)}</b>
            </span>
            <span>
              {m.cumulative} <b>{formatDecimal(point.cumulative)}</b>
            </span>
            {point.drawdown !== null && (
              <span>
                {m.drawdown} <b>{formatDecimal(point.drawdown)}</b>
              </span>
            )}
          </>
        ) : (
          <span>{m.hint}</span>
        )}
      </div>
      <div
        className="result-curve__plot"
        tabIndex={0}
        role="group"
        aria-label={m.interact}
        aria-describedby={readoutId}
        onKeyDown={onKeyDown}
      >
        <svg
          viewBox={`0 0 ${width} ${HEIGHT}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-labelledby={titleId}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setSelected(null)}
        >
          <title id={titleId}>
            {m.summary(
              String(count),
              formatDecimal(last?.cumulative ?? null),
              hasDrawdown ? formatDecimal(maxDrawdown(points)) : null,
            )}
          </title>

          {paneLabel(m.cumulativePane, top.labelTop)}
          {zeroLabel(top)}
          {(['max', 'min'] as const).map((pick) => {
            const index = extremeIndex(cumulativeValues, pick);
            const value = cumulativeValues[index] ?? 0;
            const at = top.y(value);
            // Only when it would not sit on the zero label.
            if (Math.abs(at - top.y(0)) < 12) return null;
            return (
              <text
                key={pick}
                className="result-curve__axis"
                aria-hidden="true"
                x={plotRight + 6}
                y={at}
                dy="0.32em"
              >
                {formatDecimal(axisDecimal(points[index]?.cumulative ?? null))}
              </text>
            );
          })}
          <polyline className="result-curve__line" points={line} />
          {points.map((p, i) => (
            <circle
              key={p.key}
              className={`result-curve__dot result-curve__dot--${num(p.amount) >= 0 ? 'up' : 'down'}`}
              cx={x(i)}
              cy={top.y(cumulativeValues[i] ?? 0)}
              r={active === i ? 4.5 : 2.5}
            />
          ))}

          {paneLabel(m.resultPane, middle.labelTop)}
          {zeroLabel(middle)}
          {points.map((p, i) => {
            const value = amounts[i] ?? 0;
            const zero = middle.y(0);
            const at = middle.y(value);
            return (
              <rect
                key={p.key}
                className={`result-curve__bar result-curve__bar--${value >= 0 ? 'up' : 'down'}`}
                x={x(i) - barWidth / 2}
                y={Math.min(zero, at)}
                width={barWidth}
                height={Math.max(Math.abs(zero - at), 1)}
              />
            );
          })}

          {hasDrawdown && (
            <>
              {paneLabel(m.drawdownPane, bottom.labelTop)}
              {zeroLabel(bottom)}
              <polygon className="result-curve__drawdown" points={area} />
            </>
          )}

          {active !== null && (
            <line
              className="result-curve__cursor"
              aria-hidden="true"
              x1={x(active)}
              x2={x(active)}
              y1={PAD.top}
              y2={HEIGHT - PAD.bottom}
            />
          )}
        </svg>
      </div>
      <p className="result-curve__note">{m.axisNote}</p>
    </div>
  );
}

/**
 * The largest drawdown string the server sent. Chosen by comparison, never
 * computed: the displayed value is one of the payload's own strings.
 */
function maxDrawdown(points: readonly ResultPoint[]): string | null {
  let best: string | null = null;
  for (const point of points) {
    if (point.drawdown === null) continue;
    if (best === null || num(point.drawdown) > num(best)) best = point.drawdown;
  }
  return best;
}
