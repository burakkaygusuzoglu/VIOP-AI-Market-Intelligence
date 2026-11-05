import type { FinalAction, SystemStatus } from '../domain/models';
import { ACTION_TONE } from '../domain/models';
import './FinalActionCard.css';

/**
 * The final state, or an honest reason there is none (§8, §23).
 *
 * Two things this component exists to prevent:
 *
 * **WAIT rendered as NO_TRADE.** They are not degrees of the same caution.
 * WAIT means a setup may exist and something has not happened yet; NO_TRADE
 * means a deterministic blocker prevents the trade and waiting will not fix
 * it. They get different tones, different headlines and different explanatory
 * copy, because a user who reads "bekle" as "reddedildi" will stop watching a
 * setup that was about to trigger.
 *
 * **A system failure rendered as a market view.** A provider timeout is not
 * bearish. When `systemStatus` is set, the card renders a system panel with a
 * neutral tone and no directional language at all - and it still shows which
 * actions deterministic policy permits, because that answer never needed a
 * model.
 */

const ACTION_HEADLINE: Record<FinalAction, string> = {
  LONG: 'LONG',
  SHORT: 'SHORT',
  WAIT: 'WAIT',
  NO_TRADE: 'NO TRADE',
};

const ACTION_MEANING: Record<FinalAction, string> = {
  LONG: 'Conditions support a trade on the long side.',
  SHORT: 'Conditions support a trade on the short side.',
  WAIT: 'A setup may be forming, but a confirmation is still pending. It has not been rejected.',
  NO_TRADE: 'A deterministic blocker makes a trade unsuitable. Waiting does not resolve it.',
};

const STATUS_HEADLINE: Record<SystemStatus, string> = {
  NOT_CONFIGURED: 'SYNTHESIS NOT CONFIGURED',
  PROVIDER_FAILURE: 'SYNTHESIS SERVICE DID NOT RESPOND',
  INVALID_OUTPUT: 'SYNTHESIS RESULT NOT ACCEPTED',
  CONTEXT_TOO_LARGE: 'ANALYSIS CONTEXT TOO LARGE',
  CONTEXT_UNAVAILABLE: 'SYNTHESIS CONTEXT COULD NOT BE BUILT',
  ANALYSIS_UNAVAILABLE: 'NO ANALYSIS PRODUCED YET',
};

const STATUS_MEANING: Record<SystemStatus, string> = {
  NOT_CONFIGURED: 'This is a system status, not a market opinion.',
  PROVIDER_FAILURE: 'This is a system status. It says nothing about the market.',
  INVALID_OUTPUT: 'The model did not return a valid result; no trade decision was accepted.',
  CONTEXT_TOO_LARGE: 'The request exceeded the safe limit. This is a system status.',
  CONTEXT_UNAVAILABLE:
    'The context required for synthesis could not be assembled. The deterministic analysis is unaffected and shown above; this is a system status, not a market opinion.',
  ANALYSIS_UNAVAILABLE: 'There is no deterministic analysis to show. This is not a market opinion.',
};

export interface FinalActionCardProps {
  readonly action: FinalAction | null;
  readonly systemStatus: SystemStatus | null;
  readonly allowedActions: readonly FinalAction[];
  readonly detail?: string;
}

export function FinalActionCard({
  action,
  systemStatus,
  allowedActions,
  detail,
}: FinalActionCardProps) {
  // A system status always wins the headline. If synthesis did not happen,
  // showing an action here - any action - would attribute a market view to a
  // system that produced none.
  if (systemStatus !== null || action === null) {
    const status: SystemStatus = systemStatus ?? 'ANALYSIS_UNAVAILABLE';
    return (
      <section className="action-card action-card--system" aria-labelledby="final-state-heading">
        <p className="action-card__kicker">Sistem durumu</p>
        <h2 className="action-card__headline" id="final-state-heading">
          {STATUS_HEADLINE[status]}
        </h2>
        <p className="action-card__meaning">{STATUS_MEANING[status]}</p>
        {detail && <p className="action-card__detail">{detail}</p>}
        <AllowedActions actions={allowedActions} />
      </section>
    );
  }

  const tone = ACTION_TONE[action];
  return (
    <section
      className={`action-card action-card--${tone}`}
      aria-labelledby="final-state-heading"
      data-action={action}
    >
      <p className="action-card__kicker">Final state</p>
      <h2 className="action-card__headline" id="final-state-heading">
        {ACTION_HEADLINE[action]}
      </h2>
      <p className="action-card__meaning">{ACTION_MEANING[action]}</p>
      {detail && <p className="action-card__detail">{detail}</p>}
      <AllowedActions actions={allowedActions} />
    </section>
  );
}

/**
 * What deterministic policy permitted, shown alongside every state.
 *
 * Present even on failure: the envelope is computed without a model, so it is
 * the honest fallback when synthesis is unavailable.
 */
function AllowedActions({ actions }: { readonly actions: readonly FinalAction[] }) {
  if (actions.length === 0) return null;
  return (
    <p className="action-card__allowed">
      <span className="action-card__allowed-label">Permitted states:</span>{' '}
      {actions.map((item) => ACTION_HEADLINE[item]).join(' · ')}
    </p>
  );
}

export const ACTION_HEADLINE_TEXT = ACTION_HEADLINE;
export const SYSTEM_HEADLINE_TEXT = STATUS_HEADLINE;
