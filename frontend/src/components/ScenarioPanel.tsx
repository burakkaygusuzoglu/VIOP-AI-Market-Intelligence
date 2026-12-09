import type {
  Contradiction,
  NarrativeSegment,
  ScenarioReadModel,
  SynthesisReadModel,
} from '../domain/models';
import { formatScore } from '../format/display';
import { useT } from '../i18n';
import { ProvenanceBadge } from './ProvenanceBadge';
import { ServerText, useServerText } from './ServerText';
import './ScenarioPanel.css';

/**
 * Bull, bear, neutral, the Devil's Advocate and the contradictions (§29-§31).
 *
 * ## Three cases, never three shares of one
 *
 * The cases are shown side by side and nothing sums or normalises them. Each
 * carries the quality the Phase 4 engine scored for it independently, which is
 * why a bull case at 56 and a bear case at 21 do not add to anything: they are
 * two separate questions about the same evidence, not a split of one total.
 * The neutral case carries no score at all, because the model scores the
 * coherence of a *directional* case and inventing a neutral number would be
 * inventing a measurement.
 *
 * ## The challenge is mandatory and may be empty
 *
 * A Devil's Advocate section that says "the counter-evidence is limited" is a
 * real answer. Manufacturing an objection to fill the space would read like
 * analysis while being fiction, which is worse than an acknowledged absence.
 */

/**
 * The server sends each pending condition as `CODE: reason`. The code is a
 * machine identifier, useful in Pro mode for audit; a beginner reads only the
 * reason. A string without that shape is shown unchanged.
 */
function splitRequirement(text: string): { code: string | null; reason: string } {
  const [, code, reason] = /^([A-Z][A-Z0-9_]+): (.+)$/s.exec(text) ?? [];
  if (code === undefined || reason === undefined) return { code: null, reason: text };
  return { code, reason: reason.charAt(0).toUpperCase() + reason.slice(1) };
}

/**
 * Render model narrative.
 *
 * A `fact` segment is a value Python rendered from the deterministic registry,
 * so the number shown is the analysis's and not the model's. It is rendered as
 * a distinct element carrying its own provenance - an observation read off a
 * chart must not look like a calculated measurement (§17).
 *
 * Everything is plain React text. No `dangerouslySetInnerHTML`, so a payload
 * inside model prose stays inert.
 */
export function Narrative({ segments }: { segments: readonly NarrativeSegment[] }) {
  const server = useServerText();
  if (segments.length === 0) return null;
  return (
    <p className="narrative">
      {segments.map((segment, index) =>
        segment.kind === 'text' ? (
          <ServerText key={index} text={segment.text} />
        ) : (
          <span
            key={index}
            className={`narrative__fact narrative__fact--${segment.kind}`}
            title={server(segment.label)}
          >
            {segment.value}
            <ProvenanceBadge source={segment.source} />
          </span>
        ),
      )}
    </p>
  );
}

function ScenarioCard({
  scenario,
  narrative,
  showRaw,
}: {
  scenario: ScenarioReadModel;
  narrative: readonly NarrativeSegment[];
  showRaw: boolean;
}) {
  const sc = useT().analysis.scenarios;
  const states: Readonly<Record<string, string>> = sc.state;
  const tone = scenario.case.toLowerCase();
  return (
    <article className={`scenario scenario--${tone}`} aria-labelledby={`scenario-${tone}`}>
      <header className="scenario__header">
        <h4 className="scenario__heading" id={`scenario-${tone}`}>
          {sc.case[scenario.case]}
        </h4>
        {states[scenario.state] ? (
          <span className="scenario__state">{states[scenario.state]}</span>
        ) : (
          <code className="scenario__state">{scenario.state}</code>
        )}
      </header>

      {scenario.quality ? (
        <p className="scenario__quality">
          <span className="scenario__score">
            {formatScore(scenario.quality.score, scenario.quality.outOf)}
          </span>
          <span className="scenario__kind">{sc.scoreKind}</span>
        </p>
      ) : (
        <p className="scenario__quality scenario__quality--none">{sc.noScore}</p>
      )}

      <ServerText as="p" className="scenario__reason" text={scenario.reason} />
      <Narrative segments={narrative} />

      {scenario.supporting.length > 0 && (
        <div className="scenario__group">
          <h5 className="scenario__group-heading">{sc.supporting(scenario.supporting.length)}</h5>
          <ul className="scenario__list">
            {scenario.supporting.slice(0, 6).map((item) => (
              <ServerText key={item.id} as="li" text={item.reason} />
            ))}
          </ul>
        </div>
      )}

      {scenario.counter.length > 0 && (
        <div className="scenario__group">
          <h5 className="scenario__group-heading">{sc.opposing(scenario.counter.length)}</h5>
          <ul className="scenario__list">
            {scenario.counter.slice(0, 6).map((item) => (
              <ServerText key={item.id} as="li" text={item.reason} />
            ))}
          </ul>
        </div>
      )}

      {scenario.requirements.length > 0 && (
        <div className="scenario__group">
          <h5 className="scenario__group-heading">{sc.pending}</h5>
          <ul className="scenario__list">
            {scenario.requirements.map((item) => {
              const { code, reason } = splitRequirement(item);
              return (
                <li key={item}>
                  {showRaw && code && (
                    <>
                      <code>{code}</code>{' '}
                    </>
                  )}
                  <ServerText text={reason} />
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {scenario.invalidations.length > 0 && (
        <div className="scenario__group">
          <h5 className="scenario__group-heading">{sc.invalidations}</h5>
          <ul className="scenario__list">
            {scenario.invalidations.map((item) => (
              <ServerText key={item} as="li" text={item} />
            ))}
          </ul>
        </div>
      )}

      {showRaw && scenario.components.length > 0 && (
        <div className="scenario__group">
          <h5 className="scenario__group-heading">{sc.components}</h5>
          <ul className="scenario__components">
            {scenario.components.map((component) => (
              <li key={component.component}>
                <code>{component.component}</code>{' '}
                {component.awarded === null ? '—' : `${component.awarded}/${component.weight}`}{' '}
                <code className="scenario__availability">{component.availability}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

export interface ScenarioPanelProps {
  readonly scenarios: readonly ScenarioReadModel[];
  readonly contradictions: readonly Contradiction[];
  readonly synthesis?: SynthesisReadModel | undefined;
  readonly showRaw?: boolean;
}

export function ScenarioPanel({
  scenarios,
  contradictions,
  synthesis,
  showRaw = false,
}: ScenarioPanelProps) {
  const sc = useT().analysis.scenarios;
  const types: Readonly<Record<string, string>> = sc.contradictionType;
  if (scenarios.length === 0) return null;

  const narrativeFor = (item: ScenarioReadModel): readonly NarrativeSegment[] => {
    if (!synthesis || synthesis.status !== 'SUCCESS') return [];
    if (item.case === 'BULL') return synthesis.bullCase;
    if (item.case === 'BEAR') return synthesis.bearCase;
    return synthesis.neutralCase;
  };

  return (
    <section className="scenarios" aria-labelledby="scenarios-heading">
      <h3 className="scenarios__heading" id="scenarios-heading">
        {sc.heading}
      </h3>
      <p className="scenarios__note">{sc.note}</p>

      <div className="scenarios__grid">
        {scenarios.map((item) => (
          <ScenarioCard
            key={item.case}
            scenario={item}
            narrative={narrativeFor(item)}
            showRaw={showRaw}
          />
        ))}
      </div>

      <section className="devils" aria-labelledby="devils-heading">
        <h4 className="devils__heading" id="devils-heading">
          {sc.devils}
        </h4>
        {synthesis && synthesis.status === 'SUCCESS' && synthesis.devilsAdvocate.length > 0 ? (
          <Narrative segments={synthesis.devilsAdvocate} />
        ) : (
          <p className="devils__absent">{sc.devilsAbsent}</p>
        )}
      </section>

      {contradictions.length > 0 && (
        <section className="contradictions" aria-labelledby="contradictions-heading">
          <h4 className="contradictions__heading" id="contradictions-heading">
            {sc.contradictions(contradictions.length)}
          </h4>
          {/* Never hidden and never averaged away. A disagreement between
              timeframes is the most useful thing on the page. */}
          <ul className="contradictions__list">
            {contradictions.map((item) => (
              <li key={item.id} className={`contradictions__item--${item.severity.toLowerCase()}`}>
                {types[item.type] ? (
                  <span className="contradictions__type">{types[item.type]}</span>
                ) : (
                  <code className="contradictions__type">{item.type}</code>
                )}{' '}
                <ServerText text={item.detail} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
