import type { PaperEventDto, PaperPositionDto, PaperSummaryDto } from '../api/paper';
import { formatDecimal } from '../format/display';
import { paper as paperMessages } from '../i18n/messages/paper';

/**
 * Paper-trading read model (Phase 9).
 *
 * One source of truth, two densities. Beginner and Pro read the same object;
 * Pro shows more of it. Nothing here computes a number - every price, quantity
 * and P&L is the backend's exact string, and every explanation is assembled
 * from the fields the backend's ledger event already carries.
 */

export type PaperState =
  | 'PENDING_ENTRY'
  | 'OPEN'
  | 'PARTIALLY_CLOSED'
  | 'AMBIGUOUS_HALTED'
  | 'CLOSED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'UNKNOWN';

const STATES: readonly PaperState[] = [
  'PENDING_ENTRY',
  'OPEN',
  'PARTIALLY_CLOSED',
  'AMBIGUOUS_HALTED',
  'CLOSED',
  'CANCELLED',
  'REJECTED',
];

export function toPaperState(value: string): PaperState {
  return (STATES as readonly string[]).includes(value) ? (value as PaperState) : 'UNKNOWN';
}

/** The paper namespace's messages, in either language. */
export type PaperMessages = typeof paperMessages.en;

/** A state in words (colour only repeats it, §49). */
export function stateLabel(state: PaperState, m: PaperMessages = paperMessages.en): string {
  return m.state[state];
}

/** A direction in words; an unknown code is shown as sent. */
export function directionLabel(direction: string, m: PaperMessages = paperMessages.en): string {
  return (m.direction as Readonly<Record<string, string>>)[direction] ?? direction;
}

/** A position that will never fill anything again. */
export function isTerminal(state: PaperState): boolean {
  return state === 'CLOSED' || state === 'CANCELLED' || state === 'REJECTED';
}

/** A position that never got an entry fill. */
export function neverEntered(state: PaperState): boolean {
  return state === 'PENDING_ENTRY' || state === 'CANCELLED' || state === 'REJECTED';
}

export interface PaperActions {
  /** Whether the lifecycle state admits the action. The server still decides. */
  readonly canClose: boolean;
  readonly canMoveStop: boolean;
  readonly canCancel: boolean;
  readonly canObserve: boolean;
}

export function actionsFor(state: PaperState, closePending: boolean): PaperActions {
  const exposed = state === 'OPEN' || state === 'PARTIALLY_CLOSED' || state === 'AMBIGUOUS_HALTED';
  return {
    canClose: exposed && !closePending,
    canMoveStop: state === 'OPEN' || state === 'PARTIALLY_CLOSED',
    canCancel: state === 'PENDING_ENTRY',
    canObserve: state === 'PENDING_ENTRY' || exposed,
  };
}

export interface PaperSummary {
  readonly id: string;
  readonly symbol: string;
  readonly direction: string;
  readonly state: PaperState;
  readonly quantity: number;
  readonly remaining: number;
  readonly realizedGross: string;
  readonly realizedNet: string | null;
  readonly unrealizedGross: string | null;
  readonly updatedAt: string;
}

export interface PaperEventView {
  readonly sequence: number;
  readonly type: string;
  readonly marketTime: string | null;
  readonly title: string;
  /** Our own sentence, in the reader's language. */
  readonly detail: string;
  /** A sentence the engine wrote itself (a rejection reason), shown as written. */
  readonly reason: string | null;
  /** True for events a person must not miss: a rejection, an ambiguity, a stop. */
  readonly important: boolean;
  readonly data: Readonly<Record<string, string>>;
}

export interface PaperPosition extends PaperSummary {
  readonly dto: PaperPositionDto;
  readonly events: readonly PaperEventView[];
  readonly actions: PaperActions;
}

export function mapPaperSummary(dto: PaperSummaryDto): PaperSummary {
  return {
    id: dto.id,
    symbol: dto.symbol,
    direction: dto.direction,
    state: toPaperState(dto.state),
    quantity: dto.quantity,
    remaining: dto.remaining,
    realizedGross: dto.realized_gross,
    realizedNet: dto.realized_net,
    unrealizedGross: dto.unrealized_gross,
    updatedAt: dto.updated_at,
  };
}

export function mapPaperPosition(
  dto: PaperPositionDto,
  m: PaperMessages = paperMessages.en,
): PaperPosition {
  const state = toPaperState(dto.state);
  return {
    ...mapPaperSummary(dto),
    dto,
    events: dto.key_events.map((event) => describeEvent(event, m)),
    actions: actionsFor(state, dto.close_pending),
  };
}

const yes = (value: string | undefined): boolean => value === 'true';

/**
 * A ledger event in words.
 *
 * Every figure in the sentence is a field of the event the backend recorded,
 * shown with the reader's decimal separator and otherwise unchanged; the
 * sentence only says which field is which. A reason the engine wrote itself -
 * a rejection - is kept apart in `reason` and shown as the engine wrote it.
 */
export function describeEvent(
  event: PaperEventDto,
  m: PaperMessages = paperMessages.en,
): PaperEventView {
  const d = event.data;
  const e = m.events;
  const n = (value: string | undefined): string =>
    value === undefined || value === '' ? '—' : formatDecimal(value);
  const base = {
    sequence: event.sequence,
    type: event.type,
    marketTime: event.market_time,
    data: d,
    reason: null,
    important: false,
  };
  switch (event.type) {
    case 'POSITION_CREATED': {
      const outcome = d.risk_outcome
        ? ((m.riskOutcome as Readonly<Record<string, string>>)[d.risk_outcome] ?? d.risk_outcome)
        : '—';
      return {
        ...base,
        title: e.createdTitle,
        detail: e.created(outcome, n(d.intended_entry), n(d.stop), d.rules_version ?? '—'),
      };
    }
    case 'ENTRY_FILLED':
      return {
        ...base,
        title: e.entryTitle,
        detail: e.entry(
          n(d.intended_entry),
          n(d.reference_price),
          n(d.slippage),
          n(d.fill_price),
          n(d.quantity),
        ),
      };
    case 'ENTRY_REJECTED':
      return {
        ...base,
        title: e.rejectedTitle,
        detail: '',
        reason: d.reason ?? null,
        important: true,
      };
    case 'TARGET_FILLED':
      return {
        ...base,
        title: e.targetTitle(d.target ?? '?'),
        detail: `${e.target(n(d.trigger_price), n(d.fill_price))}${yes(d.gap) ? e.targetGap : ''}${e.targetClosed(n(d.quantity), n(d.remaining))}`,
      };
    case 'STOP_FILLED':
      return {
        ...base,
        title: yes(d.ambiguous) ? e.stopAmbiguousTitle : e.stopTitle,
        detail: `${e.stop(n(d.trigger_price), n(d.fill_price))}${yes(d.gap) ? e.stopGap : ''}${e.stopClosed(n(d.quantity))}${yes(d.ambiguous) ? e.stopAmbiguous(d.targets_also_touched ?? '') : ''}`,
        important: true,
      };
    case 'SAME_BAR_AMBIGUITY':
      return {
        ...base,
        title: e.sameBarTitle,
        detail: d.policy === 'HALT' ? e.sameBarHalt : e.sameBarStopFirst,
        important: true,
      };
    case 'CLOSE_REQUESTED':
      return { ...base, title: e.closeRequestedTitle, detail: e.closeRequested(n(d.remaining)) };
    case 'MANUAL_EXIT_FILLED':
      return {
        ...base,
        title: e.manualExitTitle,
        detail: e.manualExit(n(d.reference_price), n(d.slippage), n(d.fill_price), n(d.quantity)),
      };
    case 'STOP_MOVED_TO_BREAKEVEN':
      return {
        ...base,
        title: e.breakevenTitle,
        detail: e.breakeven(n(d.from), n(d.to), n(d.protects)),
      };
    case 'POSITION_CANCELLED':
      return { ...base, title: e.cancelledTitle, detail: e.cancelled };
    case 'POSITION_CLOSED':
      return {
        ...base,
        title: e.closedTitle,
        detail: `${e.closed(n(d.realized_gross))}${d.realized_net ? e.closedNet(n(d.realized_net)) : ''}.`,
        important: true,
      };
    case 'OBSERVATION_APPLIED':
      return { ...base, title: e.observationTitle, detail: '' };
    default:
      return { ...base, title: e.otherTitle(event.type), detail: '' };
  }
}
