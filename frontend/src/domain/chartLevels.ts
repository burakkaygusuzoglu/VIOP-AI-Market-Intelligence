import type { ChartLevel } from './models';

/** The entry and stop the user submitted, as typed (canonical decimal strings). */
export interface PlannedLevels {
  readonly entry: string | null;
  readonly stop: string | null;
}

/**
 * The levels the chart may draw: the user's own entry and stop, and only when
 * the risk engine did not reject them as invalid (off-grid, wrong side of the
 * entry, zero distance). The analysis never proposes a price, so there is no
 * target level to draw.
 */
export function plannedChartLevels(
  planned: PlannedLevels | undefined,
  riskOutcome: string,
  labels: { readonly entry: string; readonly stop: string },
): ChartLevel[] {
  if (planned === undefined || riskOutcome === 'INVALID') return [];
  const levels: ChartLevel[] = [];
  if (planned.entry) {
    levels.push({ key: 'entry', kind: 'entry', label: labels.entry, price: planned.entry });
  }
  if (planned.stop) {
    levels.push({ key: 'stop', kind: 'stop', label: labels.stop, price: planned.stop });
  }
  return levels;
}

/** The recorded levels of a simulated position, as the paper ledger holds them. */
export interface PositionLevelSource {
  readonly id: string;
  readonly symbol: string;
  readonly remaining: number;
  readonly entry_fill_price: string | null;
  readonly stop: string;
  readonly targets: readonly { index: number; price: string; filled: boolean }[];
}

/**
 * Levels of the **open** positions on a symbol: the recorded entry fill, the
 * current stop and each target not yet filled. Every price is the ledger's own
 * string. A closed position has no live level and draws nothing.
 */
export function positionChartLevels(
  positions: readonly PositionLevelSource[],
  symbol: string,
  labels: {
    readonly entry: (position: string) => string;
    readonly stop: (position: string) => string;
    readonly target: (position: string, index: number) => string;
  },
): ChartLevel[] {
  const levels: ChartLevel[] = [];
  for (const position of positions) {
    if (position.symbol !== symbol || position.remaining <= 0) continue;
    if (position.entry_fill_price === null) continue;
    const name = `…${position.id.slice(-6)}`;
    levels.push({
      key: `${position.id}-entry`,
      kind: 'entry',
      label: labels.entry(name),
      price: position.entry_fill_price,
    });
    levels.push({
      key: `${position.id}-stop`,
      kind: 'stop',
      label: labels.stop(name),
      price: position.stop,
    });
    for (const target of position.targets) {
      if (target.filled) continue;
      levels.push({
        key: `${position.id}-target-${target.index}`,
        kind: 'target',
        label: labels.target(name, target.index),
        price: target.price,
      });
    }
  }
  return levels;
}
