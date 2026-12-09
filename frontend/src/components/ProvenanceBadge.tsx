import type { Provenance } from '../domain/models';
import { isAuthoritative } from '../domain/models';
import { useT } from '../i18n';
import './ProvenanceBadge.css';

/**
 * Where a value came from, said in words (§7, §20).
 *
 * The badge carries a **text label**, not just a colour. Colour alone fails
 * for a colour-blind reader, fails in a screenshot printed in greyscale, and
 * fails entirely for a screen reader - and this is the one distinction the
 * whole product rests on: a number a model read off a picture must never be
 * mistaken for a number an engine calculated.
 *
 * The labels mirror backend semantics exactly. The frontend does not invent a
 * provenance and does not soften one.
 */

/*
 * The label and its longer form (read by screen readers and shown on hover)
 * live in the `analysis.provenance` messages. A badge saying "Read from image"
 * is honest but terse; the description says why it matters, which is the part
 * a beginner needs.
 */

const VARIANT: Record<Provenance, string> = {
  CALCULATED: 'calculated',
  STRUCTURED_DATA: 'calculated',
  USER_CONFIRMED: 'observed',
  VISION_READ: 'observed',
  AI_INFERENCE: 'inferred',
  UNVERIFIED: 'unverified',
  MISSING: 'unverified',
};

export interface ProvenanceBadgeProps {
  readonly source: Provenance;
}

export function ProvenanceBadge({ source }: ProvenanceBadgeProps) {
  const p = useT().analysis.provenance;
  const authoritative = isAuthoritative(source);
  return (
    <span
      className={`provenance provenance--${VARIANT[source]}`}
      title={p.description[source]}
      data-authoritative={authoritative}
    >
      {/* Aria-hidden: the glyph repeats what the label already says, so a
          screen reader should not read it twice. */}
      <span className="provenance__mark" aria-hidden="true">
        {authoritative ? '◆' : '◇'}
      </span>
      <span className="provenance__label">{p.label[source]}</span>
      {/* Not authoritative is the safety-relevant half, so it is stated rather
          than left implied by a hollow diamond. */}
      {!authoritative && <span className="provenance__caveat"> · {p.notAuthoritative}</span>}
    </span>
  );
}
