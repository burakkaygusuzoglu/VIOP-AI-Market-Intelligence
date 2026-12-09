import { useCallback, useState } from 'react';
import { formatDecimal } from '../format/display';
import './ResearchCharts.css';

/**
 * Small read-only research visuals: diverging value bars, quantile bands and a
 * sample-size gauge. Each draws only the published document's own strings and
 * sits next to the table holding the same numbers, which stays the text
 * alternative. Pixel positions are the only arithmetic.
 */

function num(value: string | null | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function useWidth(fallback: number): [number, (node: HTMLDivElement | null) => void] {
  const [width, setWidth] = useState(fallback);
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const measured = entries[0]?.contentRect.width ?? 0;
      if (measured > 0) setWidth(Math.max(280, Math.round(measured)));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [width, measure];
}

/* ---------------------------------------------------------------------- */

export interface ValueBarRow {
  readonly key: string;
  readonly label: string;
  /** The published value, or `null` when it could not be computed. */
  readonly value: string | null;
  /** A second published value drawn as an outline for comparison. */
  readonly compare?: string | null;
}

export interface ValueBarsProps {
  readonly rows: readonly ValueBarRow[];
  /** Accessible summary; the table next to the chart holds every value. */
  readonly label: string;
  readonly valueLegend: string;
  readonly compareLegend?: string;
  readonly missing: string;
}

const ROW = 26;
const LABEL_WIDTH = 150;
const VALUE_WIDTH = 92;

/** Horizontal bars from a zero line: positive right, negative left. */
export function ValueBars({ rows, label, valueLegend, compareLegend, missing }: ValueBarsProps) {
  const [width, measure] = useWidth(640);
  if (rows.length === 0) return null;
  const values = rows.flatMap((row) => [row.value, row.compare ?? null]).filter((v) => v !== null);
  const low = Math.min(0, ...values.map(num));
  const high = Math.max(0, ...values.map(num));
  const span = high - low || 1;
  const left = LABEL_WIDTH;
  const right = width - VALUE_WIDTH;
  const x = (value: number) => left + ((value - low) / span) * (right - left);
  const zero = x(0);
  const height = rows.length * ROW + 8;
  const hasCompare = rows.some((row) => row.compare !== undefined);

  return (
    <div className="research-chart" ref={measure}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={label}
        className="research-chart__svg"
      >
        <line className="research-chart__zero" x1={zero} x2={zero} y1={0} y2={height} />
        {rows.map((row, index) => {
          const top = 4 + index * ROW;
          const mid = top + ROW / 2;
          return (
            <g key={row.key}>
              <text className="research-chart__label" x={4} y={mid} dy="0.32em">
                {row.label.length > 22 ? `${row.label.slice(0, 21)}…` : row.label}
              </text>
              {row.compare != null && (
                <rect
                  className="research-chart__bar research-chart__bar--compare"
                  x={Math.min(zero, x(num(row.compare)))}
                  y={top + 3}
                  width={Math.max(Math.abs(x(num(row.compare)) - zero), 1)}
                  height={ROW - 6}
                />
              )}
              {row.value === null ? (
                <text className="research-chart__missing" x={zero + 6} y={mid} dy="0.32em">
                  {missing}
                </text>
              ) : (
                <rect
                  className={`research-chart__bar research-chart__bar--${
                    num(row.value) >= 0 ? 'up' : 'down'
                  }`}
                  x={Math.min(zero, x(num(row.value)))}
                  y={top + (hasCompare ? 8 : 5)}
                  width={Math.max(Math.abs(x(num(row.value)) - zero), 1)}
                  height={ROW - (hasCompare ? 16 : 10)}
                />
              )}
              <text
                className="research-chart__value"
                x={width - 4}
                y={mid}
                dy="0.32em"
                textAnchor="end"
              >
                {row.value === null ? '—' : formatDecimal(row.value)}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="research-chart__legend" aria-hidden="true">
        <span className="research-chart__key research-chart__key--value" /> {valueLegend}
        {hasCompare && compareLegend && (
          <>
            <span className="research-chart__key research-chart__key--compare" /> {compareLegend}
          </>
        )}
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------------- */

export interface QuantileRow {
  readonly key: string;
  readonly label: string;
  readonly p05: string;
  readonly p25: string;
  readonly p50: string;
  readonly p75: string;
  readonly p95: string;
  readonly adverse: string;
  /** The value the real trade sequence produced, when published. */
  readonly observed?: string | null;
}

/**
 * One band per measure, each on its own scale (a drawdown and a streak length
 * are different units): whisker P5-P95, box P25-P75, a tick at P50, a cross at
 * the most adverse simulated value and a diamond at the observed value.
 */
export function QuantileBands({
  rows,
  label,
  observedLegend,
  adverseLegend,
}: {
  readonly rows: readonly QuantileRow[];
  readonly label: string;
  readonly observedLegend: string;
  readonly adverseLegend: string;
}) {
  const [width, measure] = useWidth(640);
  if (rows.length === 0) return null;
  const bandHeight = 46;
  const height = rows.length * bandHeight + 4;
  const left = LABEL_WIDTH;
  const right = width - 16;

  return (
    <div className="research-chart" ref={measure}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={label}
        className="research-chart__svg"
      >
        {rows.map((row, index) => {
          const marks = [row.p05, row.p95, row.adverse, row.observed ?? null]
            .filter((v): v is string => v !== null)
            .map(num);
          const low = Math.min(...marks);
          const high = Math.max(...marks);
          const span = high - low || 1;
          const x = (value: string) => left + ((num(value) - low) / span) * (right - left);
          const top = 4 + index * bandHeight;
          const mid = top + 16;
          return (
            <g key={row.key}>
              <text className="research-chart__label" x={4} y={mid} dy="0.32em">
                {row.label}
              </text>
              <line
                className="research-chart__whisker"
                x1={x(row.p05)}
                x2={x(row.p95)}
                y1={mid}
                y2={mid}
              />
              <rect
                className="research-chart__box"
                x={Math.min(x(row.p25), x(row.p75))}
                y={mid - 7}
                width={Math.max(Math.abs(x(row.p75) - x(row.p25)), 1)}
                height={14}
              />
              <line
                className="research-chart__median"
                x1={x(row.p50)}
                x2={x(row.p50)}
                y1={mid - 9}
                y2={mid + 9}
              />
              <g className="research-chart__adverse">
                <line x1={x(row.adverse) - 4} x2={x(row.adverse) + 4} y1={mid - 4} y2={mid + 4} />
                <line x1={x(row.adverse) - 4} x2={x(row.adverse) + 4} y1={mid + 4} y2={mid - 4} />
              </g>
              {row.observed != null && (
                <polygon
                  className="research-chart__observed"
                  points={`${x(row.observed)},${mid - 7} ${x(row.observed) + 6},${mid} ${x(row.observed)},${mid + 7} ${x(row.observed) - 6},${mid}`}
                />
              )}
              {(
                [
                  ['P5', row.p05, 'start'],
                  ['P50', row.p50, 'middle'],
                  ['P95', row.p95, 'end'],
                ] as const
              ).map(([name, value, anchor]) => (
                <text
                  key={name}
                  className="research-chart__tick"
                  x={x(value)}
                  y={mid + 22}
                  textAnchor={anchor}
                >
                  {`${name} ${formatDecimal(value)}`}
                </text>
              ))}
            </g>
          );
        })}
      </svg>
      <p className="research-chart__legend" aria-hidden="true">
        <span className="research-chart__key research-chart__key--box" /> P25–P75
        <span className="research-chart__key research-chart__key--observed" /> {observedLegend}
        <span className="research-chart__key research-chart__key--adverse">×</span> {adverseLegend}
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------------- */

/**
 * Completed trades against the research-policy thresholds. The thresholds are
 * the published policy's own numbers; nothing here decides sufficiency - the
 * label shown next to it is the document's.
 */
export function SampleGauge({
  trades,
  minimum,
  adequate,
  label,
  minimumLabel,
  adequateLabel,
}: {
  readonly trades: number;
  readonly minimum: number;
  readonly adequate: number;
  readonly label: string;
  readonly minimumLabel: string;
  readonly adequateLabel: string;
}) {
  const [width, measure] = useWidth(640);
  const end = Math.max(adequate * 1.25, trades, 1);
  const left = 8;
  const right = width - 8;
  const x = (value: number) => left + (value / end) * (right - left);
  const height = 58;
  const tier = trades >= adequate ? 'adequate' : trades >= minimum ? 'limited' : 'insufficient';
  return (
    <div className="research-chart" ref={measure}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={label}
        className="research-chart__svg"
      >
        <rect
          className="research-chart__track"
          x={left}
          y={14}
          width={right - left}
          height={12}
          rx={3}
        />
        <rect
          className={`research-chart__fill research-chart__fill--${tier}`}
          x={left}
          y={14}
          width={Math.max(x(trades) - left, 2)}
          height={12}
          rx={3}
        />
        {(
          [
            [minimum, minimumLabel],
            [adequate, adequateLabel],
          ] as const
        ).map(([value, name]) => (
          <g key={name} className="research-chart__threshold">
            <line x1={x(value)} x2={x(value)} y1={8} y2={32} />
            <text x={x(value)} y={46} textAnchor="middle">
              {`${name} ${formatDecimal(String(value))}`}
            </text>
          </g>
        ))}
        <text className="research-chart__value" x={Math.min(x(trades) + 6, right - 40)} y={10}>
          {formatDecimal(String(trades))}
        </text>
      </svg>
    </div>
  );
}

/* ---------------------------------------------------------------------- */

export interface StatusItem {
  readonly key: string;
  readonly label: string;
  readonly status: string;
  readonly statusLabel: string;
}

/** One cell per scorecard dimension: its status word and a shape, never colour alone. */
export function StatusStrip({
  items,
  label,
}: {
  readonly items: readonly StatusItem[];
  readonly label: string;
}) {
  return (
    <ul className="status-strip" aria-label={label}>
      {items.map((item) => (
        <li key={item.key} className={`status-strip__cell status-strip__cell--${item.status}`}>
          <span className="status-strip__mark" aria-hidden="true" />
          <span className="status-strip__name">{item.label}</span>
          <span className="status-strip__status">{item.statusLabel}</span>
        </li>
      ))}
    </ul>
  );
}
