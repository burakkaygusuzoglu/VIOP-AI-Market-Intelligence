import type { MetricDto, PerformanceDto } from '../api/performance';
import { formatDecimal, formatTimestamp, formatValue, MISSING_DISPLAY } from '../format/display';
import { performance as perfMessages } from '../i18n/messages/performance';
import { activeLocale, INTL_TAG } from '../i18n/locale';

/**
 * Turning a performance response into words.
 *
 * This module names things and decides how to *say* them. It does not compute
 * any of them: there is no addition, no division and no comparison of amounts
 * anywhere in this file. A metric that arrives without a value is rendered as
 * the reason it has none, never as zero or a dash with no explanation.
 */

export const MISSING = MISSING_DISPLAY;

export type MetricStatus = MetricDto['status'];

/** The performance namespace's messages, in either language. */
export type PerformanceMessages = typeof perfMessages.en;

/** A code from a known table in words, or the code itself when it is new. */
export function codeLabel(table: Readonly<Record<string, string>>, code: string): string {
  return table[code] ?? code;
}

/** A metric status in words. */
export function statusLabel(
  status: MetricStatus,
  m: PerformanceMessages = perfMessages.en,
): string {
  return m.status[status];
}

/**
 * The server's exact decimal string, in the reader's separators, or the
 * missing-value dash. The digits are the server's own.
 */
export function metricText(metric: MetricDto): string {
  return metric.status === 'AVAILABLE' && metric.value !== null
    ? formatDecimal(metric.value)
    : MISSING;
}

/**
 * A percentage the server computed, shown with the display policy's precision
 * (33.3%, not 33.3333%). Rounding here is display only; the exact value is
 * offered beside it by the caller, and nothing is recomputed.
 */
export function percentText(metric: MetricDto): string {
  return metric.status === 'AVAILABLE' && metric.value !== null
    ? formatValue(metric.value, 'percentage')
    : MISSING;
}

/** The exact percentage behind a rounded one, for a tooltip. */
export function percentExact(
  metric: MetricDto,
  m: PerformanceMessages = perfMessages.en,
): string | undefined {
  return metric.status === 'AVAILABLE' && metric.value !== null
    ? m.exactPercent(formatDecimal(metric.value))
    : undefined;
}

/** Why a metric has no value. Always the server's sentence, never invented here. */
export function metricReason(metric: MetricDto): string | null {
  return metric.status === 'AVAILABLE' ? null : metric.reason;
}

export function isAvailable(metric: MetricDto): boolean {
  return metric.status === 'AVAILABLE';
}

export interface StreakSentence {
  readonly text: string;
  readonly kind: string | null;
}

/** "Currently on a 3-trade winning streak" - from the server's own counts. */
export function streakSentence(
  dto: PerformanceDto,
  m: PerformanceMessages = perfMessages.en,
): StreakSentence {
  const { current_kind: kind, current_length: length } = dto.streaks;
  if (kind === null || length === 0) {
    return { text: m.streak.none, kind: null };
  }
  return { text: kind === 'WIN' ? m.streak.winning(length) : m.streak.losing(length), kind };
}

/** The one-line summary of what the numbers are about. */
export function coverageSentence(
  dto: PerformanceDto,
  m: PerformanceMessages = perfMessages.en,
): string {
  const { covered, total } = dto.fee_coverage;
  const o = m.overview;
  if (total === 0) return o.coverageNone;
  if (covered === total) return o.coverageAll(total);
  if (covered === 0) return o.coverageNoFees(total);
  return o.coverageSome(covered, total);
}

/**
 * Kept for callers outside this area: an ISO market timestamp in the active
 * language, labelled UTC. Screens use `formatTimestamp` directly.
 */
export function formatMarketTime(iso: string | null): string {
  if (iso === null) return MISSING;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  const tag = INTL_TAG[activeLocale()];
  return `${parsed.toLocaleDateString(tag, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })} ${parsed.toLocaleTimeString(tag, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  })} UTC`;
}

export interface TimelineRow {
  readonly positionId: string;
  readonly when: string;
  readonly amount: string;
  readonly cumulative: string;
}

/**
 * The cumulative realized curve as rows.
 *
 * Presentation only: every amount is the server's string, in the server's
 * order. Nothing is re-accumulated here, which is why a chart and this table
 * can never disagree.
 */
export function timelineRows(dto: PerformanceDto): TimelineRow[] {
  return dto.timeline.map((point) => ({
    positionId: point.position_id,
    when: formatTimestamp(point.terminal_time),
    amount: point.amount,
    cumulative: point.cumulative,
  }));
}
