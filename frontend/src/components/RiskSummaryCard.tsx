import { SyntheticDemoBadge } from './ResearchDemo';
import type { RiskSummary, SizingOutcome } from '../domain/models';
import { useT } from '../i18n';
import { NumericFactValue } from './NumericFactValue';
import { ServerText } from './ServerText';
import './RiskSummaryCard.css';

/**
 * Risk, and never buried (§14).
 *
 * A blocker is the single most consequential thing on the screen, so it is
 * rendered at the top of the card, expanded, in words, with a role that makes
 * a screen reader announce it. It is never behind a collapsed section, never
 * hover-only, and never reduced to a coloured dot.
 *
 * `UNDETERMINED` gets its own treatment rather than being folded into either
 * side: sizing that could not reach an answer is not permission and is not
 * refusal, and presenting it as either would be a lie in one direction or the
 * other (§15).
 */

/* Outcome names and meanings live in `analysis.risk`. Only the asset class
 * that is implemented has a label there; any other value is shown raw rather
 * than translated into something that sounds supported. */

const OUTCOME_TONE: Record<SizingOutcome, string> = {
  ALLOWED: 'ok',
  NOT_PERMITTED: 'blocked',
  UNDETERMINED: 'unknown',
  INVALID: 'unknown',
};

export interface RiskSummaryCardProps {
  readonly risk: RiskSummary;
  readonly showRaw?: boolean;
}

export function RiskSummaryCard({ risk, showRaw = false }: RiskSummaryCardProps) {
  const t = useT();
  const r = t.analysis.risk;
  const findingLabels: Readonly<Record<string, string>> = r.findings;
  const assetLabels: Readonly<Record<string, string>> = r.assetClassLabel;
  const blocking = risk.findings.filter((item) => item.severity === 'BLOCKING');
  const isBlocked = risk.outcome === 'NOT_PERMITTED' || blocking.length > 0;

  return (
    <section className={`risk risk--${OUTCOME_TONE[risk.outcome]}`} aria-labelledby="risk-heading">
      <h3 className="risk__heading" id="risk-heading">
        {r.heading} <SyntheticDemoBadge />
      </h3>

      {/* `role="alert"` only when something actually blocks: an alert role on
          every render would train users to ignore it. */}
      <p className="risk__outcome" {...(isBlocked ? { role: 'alert' } : {})}>
        {r.outcome[risk.outcome]}
      </p>
      <p className="risk__meaning">{r.meaning[risk.outcome]}</p>
      {risk.detail && <ServerText as="p" className="risk__detail" text={risk.detail} />}

      {blocking.length > 0 && (
        <ul className="risk__findings">
          {blocking.map((finding) => (
            <li key={finding.id} className="risk__finding">
              {/* The code is named in words; Pro keeps the identifier for audit. */}
              {findingLabels[finding.code] ? (
                <span className="risk__finding-code">
                  {findingLabels[finding.code]}
                  {showRaw && (
                    <>
                      {' '}
                      <code>{finding.code}</code>
                    </>
                  )}
                </span>
              ) : (
                <code className="risk__finding-code">{finding.code}</code>
              )}{' '}
              <ServerText text={finding.detail} />
            </li>
          ))}
        </ul>
      )}

      {/* Why there is no number (§32).
          Rendered in place of the facts, never beside them: a reason list and
          a contract count are answers to different questions, and showing both
          would suggest the count survived whatever the reason describes.
          Without this the card read "Risk could not be determined" and stopped, leaving
          a user to guess whether they had done something wrong. */}
      {risk.facts.length === 0 && (risk.unavailableReasons?.length ?? 0) > 0 && (
        <div className="risk__unavailable">
          <h4 className="risk__unavailable-heading">{r.whyUnavailable}</h4>
          <ul className="risk__unavailable-list">
            {risk.unavailableReasons?.map((reason) => (
              <ServerText key={reason} as="li" text={reason} />
            ))}
          </ul>
        </div>
      )}

      {/* Unverified contract metadata must visibly limit what depends on it. */}
      {/* WP1. In the isolated Research Demo, TEST_FIXTURE metadata is admitted
          and the engine does calculate - so "not performed" would be false.
          Say exactly what the numbers rest on instead. */}
      {risk.contract &&
        !risk.contract.verified &&
        risk.contract.multiplierStatus === 'TEST_FIXTURE' &&
        risk.facts.length > 0 && <p className="risk__unverified">{r.testFixture}</p>}
      {risk.contract && !risk.contract.verified && risk.facts.length === 0 && (
        <p className="risk__unverified">
          {r.unverified}
          {showRaw && (
            <>
              {' '}
              <code>{risk.contract.multiplierStatus ?? 'UNKNOWN'}</code>
            </>
          )}
        </p>
      )}

      {/* Phase 8.5. Named only when the trusted contract record says so, and
          always with its provenance: a classification is a fact like any
          other, and an unverified one is labelled as such. Only implemented
          asset classes can reach this line - nothing else has a record. */}
      {risk.contract?.assetClass && (
        <p className="risk__asset-class">
          {r.assetClass}{' '}
          {assetLabels[risk.contract.assetClass] ?? <code>{risk.contract.assetClass}</code>}
          {showRaw && (
            <>
              {' '}
              <code>({risk.contract.assetClassStatus ?? 'UNKNOWN'})</code>
            </>
          )}
          {!showRaw && risk.contract.assetClassStatus !== 'VERIFIED_CURRENT_FACT' && (
            <> {r.notVerified}</>
          )}
        </p>
      )}

      {risk.facts.length > 0 && (
        <dl className="risk__facts">
          {risk.facts.map((fact) => (
            <NumericFactValue key={fact.id} fact={fact} showRaw={showRaw} />
          ))}
        </dl>
      )}

      {showRaw && (risk.warnings?.length ?? 0) > 0 && (
        <p className="risk__warnings">
          {r.warnings} <ServerText text={risk.warnings?.join(' · ') ?? ''} />
        </p>
      )}
    </section>
  );
}
