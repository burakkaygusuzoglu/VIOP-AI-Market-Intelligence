import type { WhyExplanation } from '../domain/models';
import { useT } from '../i18n';
import { ServerText } from './ServerText';
import './WhyPanel.css';

/**
 * Explanations for the conclusions this analysis reached (§6, §7).
 *
 * ## It renders; it does not explain
 *
 * Every sentence here was written by the backend Why Engine, which walks the
 * breakdown the scoring engine produced. There is no explanation logic in this
 * component and none anywhere in the frontend: a second explanation engine
 * would eventually describe a conclusion the first one no longer reaches.
 *
 * Beginner and Pro are two renderings of the *same* reason, produced together
 * by that engine. This component chooses which string to show. It never
 * composes one, never derives one from the other, and never supplies a
 * fallback - a missing explanation is an engine problem to surface, not a gap
 * to paper over.
 *
 * ## Unavailable is an answer
 *
 * A topic with `available: false` carries the reason it cannot be explained,
 * and that is displayed as the answer it is. A position-size explanation for
 * an analysis that never sized a position would explain nothing; showing
 * "Position size: no verified contract metadata" is the honest form.
 *
 * ## Why never becomes the conclusion
 *
 * Nothing here is wired back into an action, a number, a provenance or a
 * confirmation state. The panel has no callbacks and emits nothing.
 */

export interface WhyPanelProps {
  readonly explanations: readonly WhyExplanation[];
  readonly showRaw?: boolean;
}

export function WhyPanel({ explanations, showRaw = false }: WhyPanelProps) {
  const w = useT().analysis.why;
  const topics: Readonly<Record<string, string>> = w.topic;
  if (explanations.length === 0) return null;

  return (
    <section className="why" aria-labelledby="why-heading">
      <h3 className="why__heading" id="why-heading">
        {w.heading}
      </h3>
      <p className="why__note">{w.note}</p>

      <ul className="why__list">
        {explanations.map((item) => (
          <li
            key={`${item.topic}-${item.subject}`}
            className={`why__item ${item.available ? '' : 'why__item--unavailable'}`}
          >
            <h4 className="why__topic">
              {topics[item.topic] ?? <code>{item.topic}</code>}
              <ServerText className="why__subject" text={item.subject} />
            </h4>

            {item.available ? (
              <ul className="why__reasons">
                {item.reasons.map((reason) => (
                  <li
                    key={`${reason.code}-${reason.beginner}`}
                    className={`why__reason why__reason--${reason.severity.toLowerCase()}`}
                  >
                    {/* One fact, two registers. Pro adds the machine-readable
                        code and the engine that produced it, so a reader can
                        go and check. */}
                    <ServerText
                      className="why__text"
                      text={showRaw ? reason.pro : reason.beginner}
                    />
                    {showRaw && (
                      <span className="why__origin">
                        <code>{reason.code}</code> · <code>{reason.source}</code>
                        {reason.timeframe ? ` · ${reason.timeframe}` : ''}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <ServerText as="p" className="why__unavailable" text={item.unavailableReason} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
