import { renderTurkish } from '../../serverTemplates';
import { SERVER_TEXT_TR } from '../../serverText';
/**
 * Every Turkish namespace in one module, so switching to Turkish costs one
 * request. Imported dynamically by `../../index.tsx` and statically only by
 * the test catalogue.
 */
import { analysisTr } from './analysis';
import { backtestTr } from './backtest';
import { capabilitiesTr } from './capabilities';
import { commonTr } from './common';
import { dashboardTr } from './dashboard';
import { errorsTr } from './errors';
import { liveTr } from './live';
import { paperTr } from './paper';
import { performanceTr } from './performance';
import { replayTr } from './replay';
import { shadowTr } from './shadow';
import { shellTr } from './shell';
import { sourcesTr } from './sources';
import { validationTr } from './validation';

/**
 * Turkish for a whole server sentence: a reviewed constant first, then the
 * engine-sentence catalogue. Loaded with the rest of the Turkish chunk.
 */
export function renderServerTurkish(text: string): string | null {
  return SERVER_TEXT_TR[text] ?? renderTurkish(text);
}

export const TR_NAMESPACES = {
  analysis: analysisTr,
  backtest: backtestTr,
  capabilities: capabilitiesTr,
  common: commonTr,
  dashboard: dashboardTr,
  errors: errorsTr,
  live: liveTr,
  paper: paperTr,
  performance: performanceTr,
  replay: replayTr,
  shadow: shadowTr,
  shell: shellTr,
  sources: sourcesTr,
  validation: validationTr,
};
