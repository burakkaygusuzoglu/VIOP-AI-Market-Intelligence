import type { FinalAction, SystemStatus } from '../domain/models';
import { ACTION_TONE } from '../domain/models';
import { useT } from '../i18n';
import { ServerText } from './ServerText';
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
 * copy, because a user who reads "wait" as "refused" will stop watching a
 * setup that was about to trigger.
 *
 * **A system failure rendered as a market view.** A provider timeout is not
 * bearish. When `systemStatus` is set, the card renders a system panel with a
 * neutral tone and no directional language at all - and it still shows which
 * actions deterministic policy permits, because that answer never needed a
 * model.
 */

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
  const f = useT().analysis.finalAction;
  // A system status always wins the headline. If synthesis did not happen,
  // showing an action here - any action - would attribute a market view to a
  // system that produced none.
  if (systemStatus !== null || action === null) {
    const status: SystemStatus = systemStatus ?? 'ANALYSIS_UNAVAILABLE';
    return (
      <section className="action-card action-card--system" aria-labelledby="final-state-heading">
        <p className="action-card__kicker">{f.kickerSystem}</p>
        <h2 className="action-card__headline" id="final-state-heading">
          {f.statusHeadline[status]}
        </h2>
        <p className="action-card__meaning">{f.statusMeaning[status]}</p>
        {detail && <ServerText as="p" className="action-card__detail" text={detail} />}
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
      <p className="action-card__kicker">{f.kickerFinal}</p>
      <h2 className="action-card__headline" id="final-state-heading">
        {f.headline[action]}
      </h2>
      <p className="action-card__meaning">{f.meaning[action]}</p>
      {detail && <ServerText as="p" className="action-card__detail" text={detail} />}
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
  const f = useT().analysis.finalAction;
  if (actions.length === 0) return null;
  return (
    <p className="action-card__allowed">
      <span className="action-card__allowed-label">{f.permitted}</span>{' '}
      {actions.map((item) => f.headline[item]).join(' · ')}
    </p>
  );
}
