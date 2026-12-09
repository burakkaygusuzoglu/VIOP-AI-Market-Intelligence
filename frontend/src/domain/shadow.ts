import type {
  ShadowDevelopmentDto,
  ShadowEntryDto,
  ShadowJournalPageDto,
  ShadowRunDto,
} from '../api/shadow';
import { shadow } from '../i18n/messages/shadow';

/**
 * What the Shadow research screen may say, and what it may hold.
 *
 * ## Words, not colours, and never money
 *
 * Every state has a sentence. A colour may accompany it; it never replaces it.
 * No function here produces a profit, a return, a win rate or a count of
 * "successful" signals: the backend does not know whether anybody could have
 * traded any of this, so the browser must not imply it did. A touched level is
 * described as a touched level.
 *
 * ## The browser computes nothing financial
 *
 * Prices arrive as exact decimal strings and are shown as written. Nothing is
 * parsed into a number, summed or compared - a rounding here would be a price
 * the rules never saw.
 *
 * ## Held entries are bounded, and say so
 *
 * The journal is paged from the server and the screen keeps at most
 * `MAX_HELD_ENTRIES`. When it has stopped loading, it says how many exist
 * rather than presenting what it holds as the whole record.
 */

export const JOURNAL_PAGE = 50;
export const OUTCOME_PAGE = 50;
export const MAX_HELD_ENTRIES = 500;
export const RUN_PAGE = 25;
/** Runs the history list holds. Past this it stops loading and says so. */
export const MAX_HELD_RUNS = 200;

/** The words for this module. English by default; the screen passes its locale's. */
export type ShadowText = typeof shadow.en;

export function labelOf(table: Readonly<Record<string, string>>, value: string | null): string {
  if (value === null) return '—';
  return table[value] ?? value;
}

/** One sentence for an entry, in the order a person reads it. */
export function describeEntry(entry: ShadowEntryDto, m: ShadowText = shadow.en): string {
  if (entry.kind === 'OPERATIONAL') return labelOf(m.labels.operational, entry.operational);
  return labelOf(m.labels.outcome, entry.outcome);
}

/**
 * What price did after a decision, as a sentence - or why nothing can be said.
 *
 * `null` means no development was published for this decision. That is not
 * "nothing happened": a quiet decision is never followed, and an intent may
 * still be pending. The caller says which.
 *
 * The unresolved reason is the server's own sentence; a screen that can mark
 * its language renders it separately (see `developmentParts`).
 */
export function describeDevelopment(
  development: ShadowDevelopmentDto | null,
  m: ShadowText = shadow.en,
): string {
  if (development === null) return m.describe.noDevelopment;
  const { label, reason } = developmentParts(development, m);
  if (reason !== null) return `${label}: ${reason}`;
  return label;
}

/** The development's own words, and the server's reason kept apart from them. */
export function developmentParts(
  development: ShadowDevelopmentDto,
  m: ShadowText = shadow.en,
): { readonly label: string; readonly reason: string | null; readonly reasonMissing: boolean } {
  const state = labelOf(m.labels.development, development.state);
  if (development.state === 'UNAVAILABLE' || development.state === 'INVALIDATED') {
    const reason = development.unresolved_reason;
    return {
      label: state,
      reason: reason ?? m.describe.noReason,
      reasonMissing: reason === null,
    };
  }
  if (development.state === 'PENDING') return { label: state, reason: null, reasonMissing: false };
  return {
    label: `${state}: ${labelOf(m.labels.level, development.event)}`,
    reason: null,
    reasonMissing: false,
  };
}

/** Why a decision has no development, stated rather than left blank. */
export function whyNoDevelopment(
  entry: ShadowEntryDto,
  run: ShadowRunDto,
  m: ShadowText = shadow.en,
): string {
  if (entry.outcome !== 'ENTRY_INTENT') return m.describe.notIntent;
  return run.status === 'OBSERVING' ? m.describe.windowOpen : m.describe.notPublished;
}

export function isSuperseding(entry: ShadowEntryDto): boolean {
  return entry.operational === 'DECISION_SUPERSEDED';
}

/**
 * Which decisions a superseding entry names: every decision at or after its
 * boundary read the contested candle. Boundaries are ISO strings from the same
 * server clock format, so string order is time order.
 */
export function supersededBoundaries(entries: readonly ShadowEntryDto[]): readonly string[] {
  return entries
    .filter(isSuperseding)
    .map((entry) => entry.market_boundary)
    .filter((boundary): boundary is string => boundary !== null);
}

export function isSuperseded(entry: ShadowEntryDto, contested: readonly string[]): boolean {
  if (entry.kind !== 'DECISION' || entry.market_boundary === null) return false;
  const boundary = entry.market_boundary;
  return contested.some((from) => boundary >= from);
}

// ----------------------------------------------------------------------
// Held journal state
// ----------------------------------------------------------------------

export interface HeldJournal {
  readonly runId: string;
  readonly ticket: number;
  readonly entries: readonly ShadowEntryDto[];
  readonly total: number;
  readonly nextAfter: number | null;
  /** True when the screen stopped loading because it reached its own bound. */
  readonly capped: boolean;
}

export function emptyJournal(runId: string, ticket: number): HeldJournal {
  return { runId, ticket, entries: [], total: 0, nextAfter: 0, capped: false };
}

/**
 * Add one page, or refuse it.
 *
 * A page for another run, or from an older request ticket, is dropped: a slow
 * answer for the run a person left must not appear under the run they chose.
 * Entries already held are not duplicated when a page overlaps.
 */
export function withPage(
  held: HeldJournal,
  page: ShadowJournalPageDto,
  runId: string,
  ticket: number,
): HeldJournal {
  if (runId !== held.runId || ticket !== held.ticket || page.run_id !== held.runId) return held;
  const known = new Set(held.entries.map((entry) => entry.sequence));
  const fresh = page.items.filter((entry) => !known.has(entry.sequence));
  const merged = [...held.entries, ...fresh].sort((a, b) => a.sequence - b.sequence);
  const capped = merged.length >= MAX_HELD_ENTRIES;
  const exhausted = page.items.length === 0 || page.next_after === null;
  return {
    ...held,
    entries: capped ? merged.slice(0, MAX_HELD_ENTRIES) : merged,
    total: page.total,
    nextAfter: capped || exhausted ? null : page.next_after,
    capped,
  };
}

export function heldSummary(held: HeldJournal, m: ShadowText = shadow.en): string {
  if (held.capped) return m.held.capped(held.entries.length, held.total);
  if (held.nextAfter !== null && held.entries.length < held.total) {
    return m.held.partial(held.entries.length, held.total);
  }
  return m.held.all(held.total);
}

/** Add one page of run history; runs already held are not duplicated. */
export function withRunPage(
  held: readonly ShadowRunDto[],
  page: readonly ShadowRunDto[],
): readonly ShadowRunDto[] {
  const known = new Set(held.map((run) => run.run_id));
  return [...held, ...page.filter((run) => !known.has(run.run_id))].slice(0, MAX_HELD_RUNS);
}

export function decisionsOf(entries: readonly ShadowEntryDto[]): readonly ShadowEntryDto[] {
  return entries.filter((entry) => entry.kind === 'DECISION');
}

/**
 * How many held decisions carry each outcome - a count of *answers*, never of
 * trades. There is no win rate: nothing here was a trade.
 */
export function outcomeCounts(
  entries: readonly ShadowEntryDto[],
): Readonly<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const entry of decisionsOf(entries)) {
    const key = entry.outcome ?? 'UNKNOWN';
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/** A fresh idempotency key for a creation attempt. Kept until it succeeds. */
export function newAttemptKey(): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
  return `ui-${random}`.slice(0, 64);
}
