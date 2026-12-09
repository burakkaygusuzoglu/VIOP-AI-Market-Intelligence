import type { T } from '../i18n';
import { formatDecimal } from '../format/display';

/** Code-to-label helpers shared by the research screens. Presentation only. */

/** A code's label from a table, or the code itself when the table has none. */
export function labelOf(table: Readonly<Record<string, string>>, code: string): string {
  return table[code] ?? code;
}

/** A strategy parameter's readable name; the raw key stays an identifier. */
export function parameterLabel(t: T, name: string): string {
  return labelOf(t.backtest.strategy.param, name);
}

/** A strategy parameter's value: booleans as words, decimals localised. */
export function parameterValue(t: T, value: string): string {
  if (value === 'true') return t.common.yes;
  if (value === 'false') return t.common.no;
  return formatDecimal(value);
}

/** A simulation-assumption value: known codes in words, anything else as sent. */
export function simulationValue(t: T, value: string): string {
  if (value.trim() === '') return t.common.none;
  return labelOf(t.backtest.simulation.value, value);
}
