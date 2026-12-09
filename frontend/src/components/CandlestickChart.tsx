import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type {
  Candle,
  ChartLevel,
  ChartMarker,
  ChartOscillator,
  ChartOverlay,
  ChartSeries,
  Zone,
} from '../domain/models';
import { formatDecimal, formatTimestamp, formatValue, localizeDecimal } from '../format/display';
import { useLocale, useT } from '../i18n';
import { INTL_TAG, type Locale } from '../i18n/locale';
import './CandlestickChart.css';

/**
 * A real candlestick chart, drawn from real candles (§24, §25).
 *
 * ## Why SVG rather than a charting library (revisited for zoom and pan)
 *
 * §24 forbids a fake chart made of decorative divs and suggests a library such
 * as Lightweight Charts. This draws genuine OHLC geometry from the DTO's own
 * bars. The decision was revisited when zoom, pan and indicator panes became
 * requirements, because that is the point at which a library could earn its
 * place. It stayed SVG, for reasons that still hold:
 *
 * * zoom and pan here are a **window over candle indices** - which bars are
 *   drawn - plus the existing linear scale. That is a few dozen lines, not a
 *   rendering engine;
 * * a canvas chart is opaque to assistive technology and to tests. Every bar,
 *   level and marker here is a DOM node, so §25's textual alternative is the
 *   same data rather than a parallel description that can drift;
 * * every value a user reads is the backend's own string; a library's
 *   tooltips and price scales format floats, which this product forbids for
 *   displayed prices;
 * * the CSP stays as strict as it is (no inline styles or workers to allow).
 *
 * ## The geometry is not stretched
 *
 * The view box is as wide as the container really is (measured with a
 * `ResizeObserver`), so one view-box unit is one CSS pixel. Where the width
 * cannot be measured (tests, very old browsers) a fixed width is used and
 * `preserveAspectRatio="xMidYMid meet"` letterboxes it instead of distorting it.
 *
 * ## It cannot invent a price
 *
 * The candle, zone, overlay, oscillator, level and marker geometry reads only
 * the payload's own strings. It computes **pixel positions** from them, which
 * is geometry, not finance: no indicator, no average, no derived price is
 * produced. Axis labels are the drawing's own ruler (round 1/2/5 steps built
 * from integers) and hidden from assistive technology; the readout and the
 * crosshair tag quote the selected candle's exact backend strings.
 */

const FALLBACK_WIDTH = 1000;
const MIN_WIDTH = 320;
const VIEW_HEIGHT = 380;
const PANE_HEIGHT = 110;
const PADDING = { top: 12, right: 76, bottom: 26, left: 8 };
/** Share of the plot height given to volume, when there is volume to draw. */
const VOLUME_SHARE = 0.2;
const PANE_GAP = 8;
const PRICE_TICKS = 5;
const TIME_LABEL_SPACING = 150;
const MAX_BODY_WIDTH = 18;
const DAY_MS = 86_400_000;
/** The fewest candles a zoomed view shows. */
const MIN_VISIBLE = 12;
/** Below this many candles the view controls would have nothing to do. */
const CONTROLS_FROM = 24;

interface Scaled {
  readonly x: number;
  readonly openY: number;
  readonly highY: number;
  readonly lowY: number;
  readonly closeY: number;
  /** Top of the volume bar, or `null` when the bar has no drawable volume. */
  readonly volumeY: number | null;
  readonly rising: boolean;
  readonly candle: Candle;
}

interface Tick {
  readonly y: number;
  readonly label: string;
}

interface Geometry {
  readonly bars: readonly Scaled[];
  readonly bandWidth: number;
  readonly y: (price: number) => number;
  readonly highText: string;
  readonly lowText: string;
  readonly ticks: readonly Tick[];
  readonly priceBottom: number;
  readonly plotBottom: number;
  /** Top of the volume pane, or `null` when no candle carries volume. */
  readonly volumeTop: number | null;
}

/** The drawn window: `size` candles ending `offset` candles before the last. */
interface View {
  readonly size: number;
  readonly offset: number;
}

/**
 * Parse a decimal string for *drawing only*.
 *
 * This is the one place a price becomes a JavaScript number, and it is safe
 * because the result is a pixel coordinate that is thrown away on the next
 * render. Nothing computed here is ever displayed as a value, stored, or sent
 * back — every number the user reads comes from `display.ts` operating on the
 * exact string.
 */
function toPixelNumber(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * `n × 10^exponent` as a plain decimal string, built from the integer's digits.
 *
 * Axis labels must not come from formatting a float (`0.1 + 0.2` would print
 * as `0.30000000000000004`), so the label is the integer's digits with the
 * decimal point placed by string slicing.
 */
function scaledInteger(n: number, exponent: number): string {
  const sign = n < 0 ? '-' : '';
  const digits = String(Math.abs(Math.round(n)));
  if (exponent >= 0) return `${sign}${digits}${'0'.repeat(exponent)}`;
  const places = -exponent;
  const padded = digits.padStart(places + 1, '0');
  return `${sign}${padded.slice(0, -places)}.${padded.slice(-places)}`;
}

/** Round 1/2/5 gridline values covering `[min, max]`, about `target` of them. */
function niceTicks(min: number, max: number, target: number): { value: number; label: string }[] {
  const span = max - min;
  if (!(span > 0) || !Number.isFinite(span)) return [];
  const rough = span / target;
  let exponent = Math.floor(Math.log10(rough));
  const fraction = rough / 10 ** exponent;
  let mantissa = fraction < 1.5 ? 1 : fraction < 3 ? 2 : fraction < 7 ? 5 : 10;
  if (mantissa === 10) {
    mantissa = 1;
    exponent += 1;
  }
  const step = mantissa * 10 ** exponent;
  const first = Math.ceil(min / step - 1e-9);
  const last = Math.floor(max / step + 1e-9);
  const ticks: { value: number; label: string }[] = [];
  for (let k = first; k <= last && ticks.length < target * 3; k += 1) {
    ticks.push({ value: k * step, label: scaledInteger(k * mantissa, exponent) });
  }
  return ticks;
}

function bandX(index: number, bandWidth: number): number {
  return PADDING.left + index * bandWidth + bandWidth / 2;
}

function computeGeometry(
  candles: readonly Candle[],
  levels: readonly ChartLevel[],
  width: number,
): Geometry {
  const plotBottom = VIEW_HEIGHT - PADDING.bottom;
  const empty: Geometry = {
    bars: [],
    bandWidth: 0,
    y: () => 0,
    highText: '',
    lowText: '',
    ticks: [],
    priceBottom: plotBottom,
    plotBottom,
    volumeTop: null,
  };
  if (candles.length === 0) return empty;

  // The *displayed* extremes are the exact backend strings from the bars
  // that hold them. Only the selection uses a parsed number; the value the
  // user reads is never float-derived, and never re-rounded here (§5).
  let highest = candles[0] as Candle;
  let lowest = candles[0] as Candle;
  let maxVolume = 0;
  for (const candle of candles) {
    if (toPixelNumber(candle.high) > toPixelNumber(highest.high)) highest = candle;
    if (toPixelNumber(candle.low) < toPixelNumber(lowest.low)) lowest = candle;
    maxVolume = Math.max(maxVolume, toPixelNumber(candle.volume));
  }
  // A level the user entered stays on screen: the scale widens to include it
  // rather than letting the line fall silently outside the plot.
  let rawMin = toPixelNumber(lowest.low);
  let rawMax = toPixelNumber(highest.high);
  for (const level of levels) {
    rawMin = Math.min(rawMin, toPixelNumber(level.price));
    rawMax = Math.max(rawMax, toPixelNumber(level.price));
  }
  // A flat series would divide by zero; pad it so the line sits mid-plot.
  const pad = rawMax === rawMin ? Math.max(Math.abs(rawMax) * 0.01, 1) : (rawMax - rawMin) * 0.05;
  const min = rawMin - pad;
  const max = rawMax + pad;

  // Volume gets its own pane only when some candle actually carries some. A
  // series of zeros or unreadable volumes draws no pane rather than a row of
  // empty bars that would read as "measured: nothing traded".
  const hasVolume = maxVolume > 0;
  const innerHeight = plotBottom - PADDING.top;
  const volumeHeight = hasVolume ? innerHeight * VOLUME_SHARE : 0;
  const volumeTop = hasVolume ? plotBottom - volumeHeight : null;
  const priceBottom = hasVolume ? plotBottom - volumeHeight - PANE_GAP : plotBottom;
  const priceHeight = priceBottom - PADDING.top;

  const plotWidth = width - PADDING.left - PADDING.right;
  const bandWidth = plotWidth / candles.length;

  const y = (price: number) => PADDING.top + ((max - price) / (max - min)) * priceHeight;

  const bars = candles.map((candle, index): Scaled => {
    const open = toPixelNumber(candle.open);
    const close = toPixelNumber(candle.close);
    const volume = toPixelNumber(candle.volume);
    return {
      x: bandX(index, bandWidth),
      openY: y(open),
      highY: y(toPixelNumber(candle.high)),
      lowY: y(toPixelNumber(candle.low)),
      closeY: y(close),
      volumeY: hasVolume && volume > 0 ? plotBottom - (volume / maxVolume) * volumeHeight : null,
      rising: close >= open,
      candle,
    };
  });

  const ticks = niceTicks(min, max, PRICE_TICKS).map((tick) => ({
    y: y(tick.value),
    label: tick.label,
  }));

  return {
    bars,
    bandWidth,
    y,
    highText: highest.high,
    lowText: lowest.low,
    ticks,
    priceBottom,
    plotBottom,
    volumeTop,
  };
}

/**
 * Split a per-bar series into drawable runs.
 *
 * A `null` is a candle the indicator had no value for - its warm-up had not
 * elapsed. The line stops and restarts rather than spanning the gap: a segment
 * drawn across missing values would depict a number that was never computed.
 */
function lineSegments(
  values: readonly (string | null)[],
  bandWidth: number,
  y: (value: number) => number,
): string[] {
  const segments: string[] = [];
  let current: string[] = [];
  values.forEach((value, index) => {
    if (value === null) {
      if (current.length > 1) segments.push(current.join(' '));
      current = [];
      return;
    }
    current.push(`${bandX(index, bandWidth)},${y(toPixelNumber(value))}`);
  });
  if (current.length > 1) segments.push(current.join(' '));
  return segments;
}

/** Which candles get a time label: evenly spread, never crowded. */
function timeLabelIndices(count: number, plotWidth: number): number[] {
  if (count === 0) return [];
  if (count === 1) return [0];
  const slots = Math.max(2, Math.min(count, Math.floor(plotWidth / TIME_LABEL_SPACING)));
  const indices = new Set<number>();
  for (let i = 0; i < slots; i += 1) {
    indices.add(Math.round((i * (count - 1)) / (slots - 1)));
  }
  return [...indices];
}

/**
 * A compact UTC time-axis formatter.
 *
 * The axis has no room for `formatTimestamp`'s full "2 Mar 2026, 10:00 UTC", so
 * it shows only what changes across the visible span. Always UTC, like every
 * other time in the product; the readout gives the full timestamp with its zone.
 */
function axisTimeFormatter(candles: readonly Candle[], locale: Locale): (iso: string) => string {
  const times = candles.map((candle) => new Date(candle.openTime).getTime());
  const first = times[0] ?? Number.NaN;
  const second = times[1] ?? Number.NaN;
  const last = times[times.length - 1] ?? Number.NaN;
  const span = last - first;
  const intraday = Number.isFinite(second - first) ? second - first < DAY_MS : span < DAY_MS;

  const options: Intl.DateTimeFormatOptions = { timeZone: 'UTC' };
  if (intraday) {
    options.hour = '2-digit';
    options.minute = '2-digit';
    options.hourCycle = 'h23';
    if (span >= DAY_MS) {
      options.day = 'numeric';
      options.month = 'short';
    }
  } else {
    options.day = 'numeric';
    options.month = 'short';
    if (span > 300 * DAY_MS) options.year = '2-digit';
  }
  const formatter = new Intl.DateTimeFormat(INTL_TAG[locale], options);
  return (iso) => {
    const parsed = new Date(iso);
    return Number.isNaN(parsed.getTime()) ? iso.slice(0, 16) : formatter.format(parsed);
  };
}

/**
 * The candle a recorded event belongs to: the last one opening at or before
 * it. A time comparison, not a price calculation; an event outside the drawn
 * candles has no candle and is not drawn.
 */
function candleIndexOf(candles: readonly Candle[], iso: string): number | null {
  const at = new Date(iso).getTime();
  if (Number.isNaN(at) || candles.length === 0) return null;
  const firstOpen = new Date((candles[0] as Candle).openTime).getTime();
  if (at < firstOpen) return null;
  let found = 0;
  for (let index = 0; index < candles.length; index += 1) {
    if (new Date((candles[index] as Candle).openTime).getTime() <= at) found = index;
  }
  if (found === candles.length - 1 && candles.length > 1) {
    // Past the last candle by more than one bar is outside the drawing.
    const lastOpen = new Date((candles[candles.length - 1] as Candle).openTime).getTime();
    const step = lastOpen - new Date((candles[candles.length - 2] as Candle).openTime).getTime();
    if (at >= lastOpen + step) return null;
  }
  return found;
}

function clampView(view: View, count: number): View {
  const size = Math.min(Math.max(view.size, Math.min(MIN_VISIBLE, count)), count);
  const offset = Math.min(Math.max(view.offset, 0), count - size);
  return { size, offset };
}

function sliceValues(values: readonly (string | null)[], start: number, end: number) {
  return values.slice(start, end);
}

/* ---------------------------------------------------------------------- */
/* Oscillator pane                                                        */
/* ---------------------------------------------------------------------- */

interface PaneProps {
  readonly pane: ChartOscillator;
  readonly start: number;
  readonly end: number;
  readonly width: number;
  readonly bandWidth: number;
  readonly activeIndex: number | null;
  readonly guidesLabel: string;
}

/**
 * RSI or MACD below the price chart, sharing its horizontal scale. RSI uses its
 * fixed 0-100 range with guides at 30 and 70; MACD scales to the visible
 * values and always includes zero. The values are the backend's own series.
 */
function OscillatorPane({
  pane,
  start,
  end,
  width,
  bandWidth,
  activeIndex,
  guidesLabel,
}: PaneProps) {
  // The title has a strip of its own above the plot, so no guide line or
  // series can run through it.
  const titleY = 12;
  const top = 22;
  const bottom = PANE_HEIGHT - 8;
  const plotRight = width - PADDING.right;
  const lines = pane.series.map((line) => ({
    ...line,
    values: sliceValues(line.values, start, end),
  }));
  const isRsi = pane.key === 'rsi';
  let min = 0;
  let max = 100;
  if (!isRsi) {
    min = 0;
    max = 0;
    for (const line of lines) {
      for (const value of line.values) {
        if (value === null) continue;
        min = Math.min(min, toPixelNumber(value));
        max = Math.max(max, toPixelNumber(value));
      }
    }
    if (max === min) max = min + 1;
    const pad = (max - min) * 0.08;
    min -= pad;
    max += pad;
  }
  const y = (value: number) => top + ((max - value) / (max - min)) * (bottom - top);
  const histogram = lines.find((line) => line.key === 'histogram');
  const drawn = lines.filter((line) => line.key !== 'histogram');
  const barWidth = Math.min(Math.max(bandWidth * 0.6, 1), MAX_BODY_WIDTH);

  return (
    <svg
      className={`chart__pane chart__pane--${pane.key}`}
      viewBox={`0 0 ${width} ${PANE_HEIGHT}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={pane.label}
    >
      <g className="chart__axis" aria-hidden="true">
        {(isRsi ? [30, 70] : [0]).map((guide) => (
          <g key={guide}>
            <line
              className={isRsi ? 'chart__guide' : 'chart__grid'}
              x1={PADDING.left}
              x2={plotRight}
              y1={y(guide)}
              y2={y(guide)}
            />
            <text className="chart__axis-label" x={plotRight + 6} y={y(guide)} dy="0.32em">
              {guide}
            </text>
          </g>
        ))}
        <text className="chart__pane-title" x={PADDING.left + 4} y={titleY}>
          {pane.label}
          {isRsi ? ` · ${guidesLabel}` : ''}
        </text>
      </g>
      {histogram && (
        <g className="chart__histogram" aria-hidden="true">
          {histogram.values.map((value, index) => {
            if (value === null) return null;
            const v = toPixelNumber(value);
            const zero = y(0);
            const at = y(v);
            return (
              <rect
                key={index}
                className={`chart__histogram-bar chart__histogram-bar--${v >= 0 ? 'up' : 'down'}`}
                x={bandX(index, bandWidth) - barWidth / 2}
                y={Math.min(zero, at)}
                width={barWidth}
                height={Math.max(Math.abs(zero - at), 1)}
              />
            );
          })}
        </g>
      )}
      {drawn.map((line, index) => (
        <g key={line.key} className={`chart__pane-line chart__pane-line--${index}`}>
          {lineSegments(line.values, bandWidth, y).map((segment, k) => (
            <polyline key={k} points={segment} />
          ))}
        </g>
      ))}
      {activeIndex !== null && (
        <line
          className="chart__pane-cursor"
          aria-hidden="true"
          x1={bandX(activeIndex, bandWidth)}
          x2={bandX(activeIndex, bandWidth)}
          y1={top}
          y2={bottom}
        />
      )}
    </svg>
  );
}

/* ---------------------------------------------------------------------- */
/* The chart                                                              */
/* ---------------------------------------------------------------------- */

export interface CandlestickChartProps {
  readonly series: ChartSeries | null;
  readonly symbol: string;
  /** Real price levels to draw (the user's own entry and stop, a fill). */
  readonly levels?: readonly ChartLevel[];
  /** Recorded fills to mark on their candles. */
  readonly markers?: readonly ChartMarker[];
  /** One sentence saying whose levels the lines are. */
  readonly levelsNote?: string;
}

export function CandlestickChart({
  series,
  symbol,
  levels = [],
  markers = [],
  levelsNote,
}: CandlestickChartProps) {
  const c = useT().analysis.chart;
  const confirmation = useT().analysis.confirmation;
  const { locale } = useLocale();
  const titleId = useId();
  const descId = useId();
  const readoutId = useId();
  const [width, setWidth] = useState(FALLBACK_WIDTH);
  /** Absolute candle index of the selection. */
  const [selected, setSelected] = useState<number | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(() => new Set());
  const drag = useRef<{ x: number; offset: number; moved: boolean } | null>(null);

  // React 19 callback ref with cleanup: re-attaches when the empty state is
  // replaced by the chart, which a mount-only effect would miss.
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const measured = entries[0]?.contentRect.width ?? 0;
      if (measured > 0) setWidth(Math.max(MIN_WIDTH, Math.round(measured)));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const all = useMemo(() => series?.candles ?? [], [series]);
  const total = all.length;
  // The window follows the newest candle (offset 0) unless the user moved it,
  // so a replay step keeps a zoomed view anchored to the latest revealed bar.
  const effective = view === null ? { size: total, offset: 0 } : clampView(view, total);
  const start = Math.max(total - effective.offset - effective.size, 0);
  const end = total - effective.offset;

  const visible = useMemo(() => all.slice(start, end), [all, start, end]);
  const visibleLevels = levels;
  const geometry = useMemo(
    () => computeGeometry(visible, visibleLevels, width),
    [visible, visibleLevels, width],
  );
  const formatAxisTime = useMemo(() => axisTimeFormatter(visible, locale), [visible, locale]);

  if (!series || total === 0) {
    return (
      <div className="chart chart--empty" ref={measure}>
        <p className="chart__empty">{c.empty}</p>
      </div>
    );
  }

  const { bars, bandWidth, highText, lowText, ticks, y, priceBottom, plotBottom } = geometry;
  const zones: readonly Zone[] = series.zones;
  const volumeTop = geometry.volumeTop;
  const count = bars.length;
  // Pixel placement only: each label sits just above its line unless the
  // label above it is too close, in which case it moves down to clear it.
  const LABEL_GAP = 13;
  let previousLabel = -Infinity;
  const placedLevels = visibleLevels
    .map((level) => ({ level, at: y(toPixelNumber(level.price)) }))
    .sort((a, b) => a.at - b.at)
    .map((row) => {
      const labelY = Math.max(row.at - 4, previousLabel + LABEL_GAP);
      previousLabel = labelY;
      return { ...row, labelY };
    });
  const first = visible[0];
  const last = visible[count - 1];
  const bodyWidth = Math.min(Math.max(bandWidth * 0.7, 1), MAX_BODY_WIDTH);
  const plotRight = width - PADDING.right;
  const plotWidth = plotRight - PADDING.left;
  const zoomed = effective.size < total;
  const showControls = total >= CONTROLS_FROM;

  const activeAbsolute = selected !== null && selected >= start && selected < end ? selected : null;
  const activeIndex = activeAbsolute !== null ? activeAbsolute - start : null;
  const active = activeIndex !== null ? bars[activeIndex] : undefined;

  const overlays: readonly ChartOverlay[] = series.overlays.map((overlay) => ({
    ...overlay,
    values: sliceValues(overlay.values, start, end),
  }));
  const oscillators = series.oscillators ?? [];

  const placedMarkers = markers
    .map((marker) => ({ marker, index: candleIndexOf(visible, marker.time) }))
    .filter((item): item is { marker: ChartMarker; index: number } => item.index !== null);

  const select = (index: number) => setSelected(Math.min(Math.max(index, 0), total - 1));

  const changeView = (next: View) => {
    const clamped = clampView(next, total);
    setView(clamped.size >= total ? null : clamped);
  };
  const zoom = (factor: number) => {
    const size = Math.round(effective.size * factor);
    // Zoom about the selected candle when there is one, else the window centre.
    const centre = activeAbsolute ?? start + effective.size / 2;
    const nextSize = Math.min(Math.max(size, Math.min(MIN_VISIBLE, total)), total);
    const nextStart = Math.round(centre - nextSize / 2);
    changeView({ size: nextSize, offset: total - nextStart - nextSize });
  };
  const pan = (direction: -1 | 1) => {
    const step = Math.max(1, Math.round(effective.size / 4));
    // Earlier candles (-1) move the window away from the newest bar.
    changeView({ size: effective.size, offset: effective.offset - direction * step });
  };

  const viewX = (event: PointerEvent<SVGSVGElement>): number | null => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || bandWidth <= 0) return null;
    // `meet` may letterbox horizontally before the width is measured.
    const scale = Math.min(
      rect.width / width,
      rect.height > 0 ? rect.height / VIEW_HEIGHT : Infinity,
    );
    const offset = (rect.width - width * scale) / 2;
    return (event.clientX - rect.left - offset) / scale;
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (!zoomed || event.button !== 0) return;
    drag.current = { x: event.clientX, offset: effective.offset, moved: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const dragging = drag.current;
    if (dragging !== null && bandWidth > 0) {
      const bars = Math.round((event.clientX - dragging.x) / bandWidth);
      if (bars !== 0) dragging.moved = true;
      // Dragging right reveals earlier candles.
      changeView({ size: effective.size, offset: dragging.offset + bars });
      return;
    }
    const x = viewX(event);
    if (x === null) return;
    const index = Math.floor((x - PADDING.left) / bandWidth);
    if (Number.isFinite(index)) select(start + Math.min(Math.max(index, 0), count - 1));
  };

  const endDrag = (event: PointerEvent<SVGSVGElement>) => {
    if (drag.current === null) return;
    drag.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 10 : 1;
    switch (event.key) {
      case 'ArrowLeft':
        select(activeAbsolute === null ? end - 1 : activeAbsolute - step);
        break;
      case 'ArrowRight':
        select(activeAbsolute === null ? end - 1 : activeAbsolute + step);
        break;
      case 'Home':
        select(start);
        break;
      case 'End':
        select(end - 1);
        break;
      case 'Escape':
        if (activeAbsolute === null) return;
        setSelected(null);
        break;
      case '+':
      case '=':
        zoom(0.5);
        break;
      case '-':
      case '_':
        zoom(2);
        break;
      case 'PageUp':
        pan(-1);
        break;
      case 'PageDown':
        pan(1);
        break;
      case '0':
        setView(null);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const toggle = (key: string) =>
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const timeIndices = timeLabelIndices(count, plotWidth);
  const activeMarkers =
    activeIndex === null ? [] : placedMarkers.filter((item) => item.index === activeIndex);

  return (
    <div className="chart" ref={measure}>
      {showControls && (
        <div className="chart__toolbar" role="toolbar" aria-label={c.controls}>
          <button type="button" onClick={() => pan(-1)} disabled={start <= 0}>
            <span aria-hidden="true">‹ </span>
            {c.panEarlier}
          </button>
          <button type="button" onClick={() => zoom(0.5)} disabled={effective.size <= MIN_VISIBLE}>
            <span aria-hidden="true">+ </span>
            {c.zoomIn}
          </button>
          <button type="button" onClick={() => zoom(2)} disabled={!zoomed}>
            <span aria-hidden="true">− </span>
            {c.zoomOut}
          </button>
          <button type="button" onClick={() => pan(1)} disabled={effective.offset <= 0}>
            {c.panLater}
            <span aria-hidden="true"> ›</span>
          </button>
          <button type="button" onClick={() => setView(null)} disabled={!zoomed}>
            {c.reset}
          </button>
          <span className="chart__toolbar-status" aria-live="polite">
            {c.showing(start + 1, end, total)}
          </span>
        </div>
      )}

      {/* The readout quotes the selected candle's exact strings: the values
          the backend sent, formatted for the locale, never recomputed. */}
      <div className="chart__readout" id={readoutId} aria-live="polite">
        {active ? (
          <>
            <span className="chart__readout-label">{c.readout.label}</span>
            <time className="chart__readout-time" dateTime={active.candle.openTime}>
              {formatTimestamp(active.candle.openTime)}
            </time>
            <span className="chart__readout-values">
              <span>
                {c.readout.open} <b>{formatDecimal(active.candle.open)}</b>
              </span>
              <span>
                {c.readout.high} <b>{formatDecimal(active.candle.high)}</b>
              </span>
              <span>
                {c.readout.low} <b>{formatDecimal(active.candle.low)}</b>
              </span>
              <span>
                {c.readout.close}{' '}
                <b className={`chart__readout-close--${active.rising ? 'up' : 'down'}`}>
                  {formatDecimal(active.candle.close)}
                </b>
              </span>
              {volumeTop !== null && (
                <span>
                  {c.readout.volume} <b>{formatDecimal(active.candle.volume)}</b>
                </span>
              )}
              {activeIndex !== null &&
                overlays
                  .filter((overlay) => !hidden.has(overlay.key))
                  .map((overlay) => {
                    const value = overlay.values[activeIndex];
                    return value == null ? null : (
                      <span key={overlay.key}>
                        {overlay.label} <b>{formatDecimal(value)}</b>
                      </span>
                    );
                  })}
              {activeAbsolute !== null &&
                oscillators
                  .filter((pane) => !hidden.has(pane.key))
                  .flatMap((pane) =>
                    pane.series.map((line) => {
                      const value = line.values[activeAbsolute];
                      const label = pane.key === 'rsi' ? pane.label : line.label;
                      return value == null ? null : (
                        <span key={`${pane.key}-${line.key}`}>
                          {label} <b>{formatDecimal(value)}</b>
                        </span>
                      );
                    }),
                  )}
              {activeMarkers.map(({ marker }) => (
                <span key={marker.key} className="chart__readout-marker">
                  {marker.label} <b>{formatDecimal(marker.price)}</b>
                </span>
              ))}
            </span>
            {!active.candle.isClosed && (
              <span className="chart__readout-forming">
                {confirmation.FORMING} · {c.readout.forming}
              </span>
            )}
          </>
        ) : (
          <span className="chart__readout-hint">
            {c.hint}
            {zoomed ? ` ${c.dragHint}` : ''}
          </span>
        )}
      </div>

      {/* Focusable so the readout is reachable without a pointer: arrow keys
          move the selection candle by candle; +/- zoom; PageUp/PageDown pan. */}
      <div
        className={`chart__plot${zoomed ? ' chart__plot--zoomed' : ''}`}
        tabIndex={0}
        role="group"
        aria-label={c.interact(symbol, series.timeframe)}
        aria-describedby={readoutId}
        onKeyDown={onKeyDown}
      >
        <svg
          className="chart__svg"
          viewBox={`0 0 ${width} ${VIEW_HEIGHT}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-labelledby={`${titleId} ${descId}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onPointerLeave={(event) => {
            if (drag.current === null) setSelected(null);
            else endDrag(event);
          }}
        >
          {/* One template string, not four children: a `<title>` can only hold
              text, and React warns about multiple children. */}
          <title id={titleId}>{c.title(symbol, series.timeframe)}</title>
          {/* The accessible summary §25 requires; the caption repeats it. */}
          <desc id={descId}>
            {c.description(count, formatValue(lowText, 'price'), formatValue(highText, 'price')) +
              (zones.length > 0 ? ` ${c.zones(zones.length)}` : '')}
          </desc>

          <g className="chart__axis chart__axis--price" aria-hidden="true">
            {ticks.map((tick) => (
              <g key={tick.label}>
                <line
                  className="chart__grid"
                  x1={PADDING.left}
                  x2={plotRight}
                  y1={tick.y}
                  y2={tick.y}
                />
                <text className="chart__axis-label" x={plotRight + 6} y={tick.y} dy="0.32em">
                  {localizeDecimal(tick.label, locale)}
                </text>
              </g>
            ))}
            <line
              className="chart__axis-line"
              x1={plotRight}
              x2={plotRight}
              y1={PADDING.top}
              y2={plotBottom}
            />
          </g>

          <g className="chart__axis chart__axis--time" aria-hidden="true">
            <line
              className="chart__axis-line"
              x1={PADDING.left}
              x2={plotRight}
              y1={plotBottom}
              y2={plotBottom}
            />
            {timeIndices.map((index, position) => {
              const bar = bars[index];
              if (!bar) return null;
              const anchor =
                timeIndices.length === 1
                  ? 'middle'
                  : position === 0
                    ? 'start'
                    : position === timeIndices.length - 1
                      ? 'end'
                      : 'middle';
              return (
                <text
                  key={bar.candle.openTime}
                  className="chart__axis-label"
                  x={anchor === 'start' ? Math.max(bar.x, PADDING.left) : bar.x}
                  y={plotBottom + 16}
                  textAnchor={anchor}
                >
                  {formatAxisTime(bar.candle.openTime)}
                </text>
              );
            })}
          </g>

          {zones.map((zone) => {
            const upper = y(toPixelNumber(zone.upper));
            const lower = y(toPixelNumber(zone.lower));
            return (
              <rect
                key={zone.id}
                className={`chart__zone chart__zone--${zone.kind.toLowerCase()}`}
                x={PADDING.left}
                y={Math.min(upper, lower)}
                width={plotWidth}
                height={Math.max(Math.abs(lower - upper), 1)}
              />
            );
          })}

          {active && (
            <rect
              className="chart__highlight"
              aria-hidden="true"
              x={active.x - bandWidth / 2}
              y={PADDING.top}
              width={bandWidth}
              height={plotBottom - PADDING.top}
            />
          )}

          {/* §11: indicator overlays from the backend's own per-bar series. */}
          {overlays.map((overlay, overlayIndex) =>
            hidden.has(overlay.key) ? null : (
              <g key={overlay.key} className={`chart__overlay chart__overlay--${overlayIndex % 4}`}>
                {lineSegments(overlay.values, bandWidth, y).map((segment, index) => (
                  <polyline key={index} className="chart__overlay-line" points={segment} />
                ))}
              </g>
            ),
          )}

          {volumeTop !== null && (
            <g className="chart__volume" aria-hidden="true">
              <text className="chart__axis-label" x={plotRight + 6} y={volumeTop} dy="0.8em">
                {c.volumePane}
              </text>
              {bars.map((bar) =>
                bar.volumeY === null ? null : (
                  <rect
                    key={bar.candle.openTime}
                    className={`chart__volume-bar chart__volume-bar--${bar.rising ? 'up' : 'down'}`}
                    x={bar.x - bodyWidth / 2}
                    y={bar.volumeY}
                    width={bodyWidth}
                    height={Math.max(plotBottom - bar.volumeY, 1)}
                  />
                ),
              )}
            </g>
          )}

          {bars.map((bar, index) => (
            <g
              key={bar.candle.openTime}
              className={`chart__candle chart__candle--${bar.rising ? 'up' : 'down'}${
                index === activeIndex ? ' chart__candle--active' : ''
              }`}
              data-forming={bar.candle.isClosed ? undefined : 'true'}
            >
              <line className="chart__wick" x1={bar.x} x2={bar.x} y1={bar.highY} y2={bar.lowY} />
              <rect
                className="chart__body"
                x={bar.x - bodyWidth / 2}
                y={Math.min(bar.openY, bar.closeY)}
                width={bodyWidth}
                height={Math.max(Math.abs(bar.closeY - bar.openY), 1)}
              />
            </g>
          ))}

          {/* Real levels only: the price is the record's own string, and the
              label names whose level it is. Dash patterns differ by kind so the
              lines are told apart without colour. */}
          {/* All lines first, then all labels, so no line crosses a label. A
              label that would collide with the one above it moves down. */}
          {placedLevels.map(({ level, at }) => (
            <g key={level.key} className={`chart__level chart__level--${level.kind}`}>
              <line x1={PADDING.left} x2={plotRight} y1={at} y2={at} />
            </g>
          ))}
          {placedLevels.map(({ level, labelY }) => (
            <g
              key={`${level.key}-label`}
              className={`chart__level-label chart__level--${level.kind}`}
            >
              <text x={PADDING.left + 4} y={labelY}>
                {`${level.label} ${formatDecimal(level.price)}`}
              </text>
            </g>
          ))}

          {placedMarkers.map(({ marker, index }) => {
            const bar = bars[index];
            if (!bar) return null;
            const at = y(toPixelNumber(marker.price));
            const size = 6;
            const up = marker.kind === 'entry' ? marker.side !== 'SHORT' : marker.side === 'SHORT';
            const points = up
              ? `${bar.x},${at - size} ${bar.x - size},${at + size} ${bar.x + size},${at + size}`
              : `${bar.x},${at + size} ${bar.x - size},${at - size} ${bar.x + size},${at - size}`;
            return (
              <g key={marker.key} className={`chart__marker chart__marker--${marker.kind}`}>
                <title>{`${marker.label} ${formatDecimal(marker.price)}`}</title>
                {marker.kind === 'entry' ? (
                  <polygon points={points} />
                ) : (
                  <rect x={bar.x - size} y={at - size} width={size * 2} height={size * 2} />
                )}
              </g>
            );
          })}

          {/* The crosshair: a vertical line through the selected candle and a
              tag on the price axis at its close - the candle's own string. */}
          {active && (
            <g className="chart__crosshair" aria-hidden="true">
              <line x1={active.x} x2={active.x} y1={PADDING.top} y2={plotBottom} />
              <line x1={PADDING.left} x2={plotRight} y1={active.closeY} y2={active.closeY} />
              <rect
                className="chart__crosshair-tag"
                x={plotRight + 1}
                y={Math.min(Math.max(active.closeY - 9, PADDING.top), priceBottom - 18)}
                width={PADDING.right - 2}
                height={18}
                rx={3}
              />
              <text
                className="chart__crosshair-label"
                x={plotRight + 6}
                y={Math.min(Math.max(active.closeY, PADDING.top + 9), priceBottom - 9)}
                dy="0.32em"
              >
                {formatDecimal(active.candle.close)}
              </text>
            </g>
          )}
        </svg>

        {oscillators
          .filter((pane) => !hidden.has(pane.key))
          .map((pane) => (
            <OscillatorPane
              key={pane.key}
              pane={pane}
              start={start}
              end={end}
              width={width}
              bandWidth={bandWidth}
              activeIndex={activeIndex}
              guidesLabel={c.rsiGuides}
            />
          ))}
      </div>

      {/* §25: the critical information exists outside the graphic. */}
      <figcaption className="chart__caption">
        <span>
          {c.candles(count)} · {first?.openTime.slice(0, 10)} → {last?.openTime.slice(0, 10)} ·{' '}
          {c.range(formatValue(lowText, 'price'), formatValue(highText, 'price'))}
          {/* §4: the drawn window is not the analysed dataset, and the caption
              says so rather than describing itself as the whole picture. */}
          {series.omittedCount > 0 && (
            <>
              {' · '}
              <span className="chart__window">
                {c.window(series.analysedCount, total, series.omittedCount)}
              </span>
            </>
          )}
          {levelsNote !== undefined && visibleLevels.length > 0 && (
            <>
              {' · '}
              <span className="chart__levels-note">{levelsNote}</span>
            </>
          )}
        </span>
        <span className="chart__legend">
          <span className="chart__swatch chart__swatch--support" aria-hidden="true" /> {c.support}
          <span className="chart__swatch chart__swatch--resistance" aria-hidden="true" />{' '}
          {c.resistance}
          {placedMarkers.length > 0 && (
            <span className="chart__legend-item">
              <span className="chart__swatch chart__swatch--marker" aria-hidden="true" />
              {c.markers.legend}
            </span>
          )}
        </span>
        {(overlays.length > 0 || oscillators.length > 0) && (
          <span
            className="chart__legend chart__legend--toggles"
            role="group"
            aria-label={c.indicators}
          >
            {overlays.map((overlay, index) => (
              <button
                key={overlay.key}
                type="button"
                className="chart__legend-item chart__toggle"
                aria-pressed={!hidden.has(overlay.key)}
                onClick={() => toggle(overlay.key)}
              >
                <span
                  className={`chart__swatch chart__swatch--overlay chart__swatch--${index % 4}`}
                  aria-hidden="true"
                />
                {overlay.label}
              </button>
            ))}
            {oscillators.map((pane) => (
              <button
                key={pane.key}
                type="button"
                className="chart__legend-item chart__toggle"
                aria-pressed={!hidden.has(pane.key)}
                onClick={() => toggle(pane.key)}
              >
                {pane.label}
              </button>
            ))}
          </span>
        )}
      </figcaption>
    </div>
  );
}
