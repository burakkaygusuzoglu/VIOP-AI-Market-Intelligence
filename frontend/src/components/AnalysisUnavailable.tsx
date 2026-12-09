import { CAPABILITIES } from '../domain/capabilities';
import type { SystemStatus } from '../domain/models';
import { useT } from '../i18n';
import { FinalActionCard } from './FinalActionCard';
import './AnalysisUnavailable.css';

/**
 * What the product honestly shows today (§3, §39).
 *
 * There is no runtime path that produces an analysis: no market-data provider
 * is composed at the backend root, and the synthesis endpoint is deliberately
 * deferred. So this is the **live** state of the dashboard, and it says so.
 *
 * What it deliberately is not:
 *
 * * not a spinner that never resolves, which would read as a broken fetch;
 * * not an empty shell with zeroed cards, which would read as "no risk, no
 *   evidence, quality zero" - a set of measurements nobody made;
 * * not seeded with demo data, which would be a fake product runtime.
 *
 * It also carries the capability matrix, so the honesty is specific: a reader
 * can see which parts of the system are live, which exist only inside the
 * backend, and which are not built at all.
 */

/*
 * State names, capability names and their one-line explanations live in the
 * `analysis.unavailable` messages, written for a user rather than for whoever
 * wired the backend. The state table there is keyed by `CapabilityState`, so
 * adding a state without a label is a type error rather than a blank badge.
 * A capability this build has no wording for is shown with its own label,
 * marked as English.
 */

export interface AnalysisUnavailableProps {
  readonly status?: SystemStatus;
  readonly detail?: string;
}

export function AnalysisUnavailable({
  status = 'ANALYSIS_UNAVAILABLE',
  detail,
}: AnalysisUnavailableProps) {
  const u = useT().analysis.unavailable;
  const names: Readonly<Record<string, string>> = u.names;
  const details: Readonly<Record<string, string>> = u.details;
  return (
    <div className="unavailable">
      <FinalActionCard
        action={null}
        systemStatus={status}
        allowedActions={[]}
        detail={detail ?? u.defaultDetail}
      />

      <section className="unavailable__matrix" aria-labelledby="capability-heading">
        <h3 className="unavailable__heading" id="capability-heading">
          {u.heading}
        </h3>
        <p className="unavailable__intro">{u.intro}</p>
        <ul className="unavailable__list">
          {CAPABILITIES.map((item) => (
            <li key={item.id} className={`unavailable__item unavailable__item--${item.state}`}>
              <span className="unavailable__name" {...(names[item.id] ? {} : { lang: 'en' })}>
                {names[item.id] ?? item.label}
              </span>
              <span className="unavailable__state">{u.states[item.state]}</span>
              {details[item.id] && <span className="unavailable__detail">{details[item.id]}</span>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
