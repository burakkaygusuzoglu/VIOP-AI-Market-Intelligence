/**
 * Both languages, statically, for tests and the parity check only.
 *
 * The application never imports this module: it would put Turkish back into
 * the initial bundle. `index.tsx` loads Turkish on demand instead.
 */
import { analysis } from './messages/analysis';
import { backtest } from './messages/backtest';
import { capabilities } from './messages/capabilities';
import { common } from './messages/common';
import { dashboard } from './messages/dashboard';
import { errors } from './messages/errors';
import { live } from './messages/live';
import { paper } from './messages/paper';
import { performance } from './messages/performance';
import { replay } from './messages/replay';
import { shadow } from './messages/shadow';
import { shell } from './messages/shell';
import { sources } from './messages/sources';
import { validation } from './messages/validation';
import { TR_NAMESPACES } from './messages/tr/turkish';
import type { T, TranslatedMessages } from './index';

const tr: TranslatedMessages = TR_NAMESPACES;

/** Each namespace's two languages, side by side. */
export const NAMESPACE_TABLE = {
  analysis: { en: analysis.en, tr: tr.analysis },
  backtest: { en: backtest.en, tr: tr.backtest },
  capabilities: { en: capabilities.en, tr: tr.capabilities },
  common: { en: common.en, tr: tr.common },
  dashboard: { en: dashboard.en, tr: tr.dashboard },
  errors: { en: errors.en, tr: tr.errors },
  live: { en: live.en, tr: tr.live },
  paper: { en: paper.en, tr: tr.paper },
  performance: { en: performance.en, tr: tr.performance },
  replay: { en: replay.en, tr: tr.replay },
  shadow: { en: shadow.en, tr: tr.shadow },
  shell: { en: shell.en, tr: tr.shell },
  sources: { en: sources.en, tr: tr.sources },
  validation: { en: validation.en, tr: tr.validation },
};

function pick(locale: 'en' | 'tr'): T {
  return Object.fromEntries(
    Object.entries(NAMESPACE_TABLE).map(([name, pair]) => [name, pair[locale]]),
  ) as T;
}

export const MESSAGES = { en: pick('en'), tr: pick('tr') };
