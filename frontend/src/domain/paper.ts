import type { PaperEventDto, PaperPositionDto, PaperSummaryDto } from '../api/paper';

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

/** A label plus a word that says the same thing without colour (§49). */
export const STATE_LABEL: Record<PaperState, string> = {
  PENDING_ENTRY: 'Entry pending',
  OPEN: 'Open',
  PARTIALLY_CLOSED: 'Partially closed',
  AMBIGUOUS_HALTED: 'Ambiguous bar — halted',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
  REJECTED: 'Entry rejected',
  UNKNOWN: 'Unknown state',
};

export const DIRECTION_LABEL: Record<string, string> = {
  LONG: 'Long',
  SHORT: 'Short',
};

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
  readonly detail: string;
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

export function mapPaperPosition(dto: PaperPositionDto): PaperPosition {
  const state = toPaperState(dto.state);
  return {
    ...mapPaperSummary(dto),
    dto,
    events: dto.key_events.map(describeEvent),
    actions: actionsFor(state, dto.close_pending),
  };
}

const yes = (value: string | undefined): boolean => value === 'true';

/**
 * A ledger event in words.
 *
 * Every figure in the sentence is a field of the event the backend recorded;
 * the sentence only says which field is which. A reason the engine wrote itself
 * - a rejection, an ambiguity - is shown as the engine wrote it.
 */
export function describeEvent(event: PaperEventDto): PaperEventView {
  const d = event.data;
  const base = {
    sequence: event.sequence,
    type: event.type,
    marketTime: event.market_time,
    data: d,
  };
  switch (event.type) {
    case 'POSITION_CREATED':
      return {
        ...base,
        title: 'Simulated position created',
        detail: `Risk Engine outcome: ${d.risk_outcome ?? '—'}. Planned entry ${d.intended_entry ?? '—'}, stop ${d.stop ?? '—'}. Rules: ${d.rules_version ?? '—'}.`,
        important: false,
      };
    case 'ENTRY_FILLED':
      return {
        ...base,
        title: 'Entry simulated',
        detail: `Planned ${d.intended_entry ?? '—'}; next bar open ${d.reference_price ?? '—'}, slippage ${d.slippage ?? '—'} → simulated fill ${d.fill_price ?? '—'} (${d.quantity ?? '—'} units).`,
        important: false,
      };
    case 'ENTRY_REJECTED':
      return {
        ...base,
        title: 'Entry rejected — no position opened',
        detail: d.reason ?? '',
        important: true,
      };
    case 'TARGET_FILLED':
      return {
        ...base,
        title: `Target ${d.target ?? '?'} simulated`,
        detail: `Target price ${d.trigger_price ?? '—'} → fill ${d.fill_price ?? '—'}${yes(d.gap) ? ' (opening gap; no price improvement assumed)' : ''}. ${d.quantity ?? '—'} units closed, ${d.remaining ?? '—'} remaining.`,
        important: false,
      };
    case 'STOP_FILLED':
      return {
        ...base,
        title: yes(d.ambiguous) ? 'Stop simulated — ambiguous bar' : 'Stop simulated',
        detail: `Trigger ${d.trigger_price ?? '—'} → fill ${d.fill_price ?? '—'}${yes(d.gap) ? ' (the open was beyond the stop; the first available price was used)' : ''}. ${d.quantity ?? '—'} units closed.${yes(d.ambiguous) ? ` Target ${d.targets_also_touched ?? ''} was also seen in the same bar; the order is unknown, so the stop was assumed first.` : ''}`,
        important: true,
      };
    case 'SAME_BAR_AMBIGUITY':
      return {
        ...base,
        title: 'Stop and target in the same bar',
        detail: `OHLC data does not record the order within a bar. Policy applied: ${d.policy === 'HALT' ? 'halt (no fill simulated)' : 'stop first'}.`,
        important: true,
      };
    case 'CLOSE_REQUESTED':
      return {
        ...base,
        title: 'Close requested',
        detail: `The remaining ${d.remaining ?? '—'} units will be simulated at the next bar's open.`,
        important: false,
      };
    case 'MANUAL_EXIT_FILLED':
      return {
        ...base,
        title: 'Manual exit simulated',
        detail: `Open ${d.reference_price ?? '—'}, slippage ${d.slippage ?? '—'} → fill ${d.fill_price ?? '—'}. ${d.quantity ?? '—'} units closed.`,
        important: false,
      };
    case 'STOP_MOVED_TO_BREAKEVEN':
      return {
        ...base,
        title: 'Stop moved to breakeven',
        detail: `${d.from ?? '—'} → ${d.to ?? '—'}; protects the remaining ${d.protects ?? '—'} units.`,
        important: false,
      };
    case 'POSITION_CANCELLED':
      return {
        ...base,
        title: 'Cancelled',
        detail: 'Cancelled before the entry was filled.',
        important: false,
      };
    case 'POSITION_CLOSED':
      return {
        ...base,
        title: 'Position closed',
        detail: `Realized gross P&L ${d.realized_gross ?? '—'}${d.realized_net ? `, net ${d.realized_net}` : ''}.`,
        important: true,
      };
    default:
      return { ...base, title: event.type, detail: '', important: false };
  }
}
