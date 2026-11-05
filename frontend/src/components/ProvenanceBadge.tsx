import type { Provenance } from '../domain/models';
import { isAuthoritative } from '../domain/models';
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

const LABEL: Record<Provenance, string> = {
  CALCULATED: 'Calculated',
  STRUCTURED_DATA: 'Market data',
  USER_CONFIRMED: 'User confirmed',
  VISION_READ: 'Read from image',
  AI_INFERENCE: 'AI inference',
  UNVERIFIED: 'Unverified',
  MISSING: 'Missing',
};

/**
 * The longer form, read by screen readers and shown on hover.
 *
 * A badge saying "Read from image" is honest but terse; this says why it
 * matters, which is the part a beginner needs.
 */
const DESCRIPTION: Record<Provenance, string> = {
  CALCULATED: 'Calculated by deterministic Python. Authoritative value.',
  STRUCTURED_DATA: 'Taken from verified market data. Authoritative value.',
  USER_CONFIRMED: 'Confirmed by the user. Stronger than a raw reading, weaker than market data.',
  VISION_READ: 'Read from a screenshot by a model. Not authoritative.',
  AI_INFERENCE: 'A model inference from an image. The weakest source; not authoritative.',
  UNVERIFIED: 'Unverified. Cannot be used as authoritative in a calculation.',
  MISSING: 'This information is not available. It does not mean neutral or zero.',
};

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
  const authoritative = isAuthoritative(source);
  return (
    <span
      className={`provenance provenance--${VARIANT[source]}`}
      title={DESCRIPTION[source]}
      data-authoritative={authoritative}
    >
      {/* Aria-hidden: the glyph repeats what the label already says, so a
          screen reader should not read it twice. */}
      <span className="provenance__mark" aria-hidden="true">
        {authoritative ? '◆' : '◇'}
      </span>
      <span className="provenance__label">{LABEL[source]}</span>
      {/* Not authoritative is the safety-relevant half, so it is stated rather
          than left implied by a hollow diamond. */}
      {!authoritative && <span className="provenance__caveat"> · not authoritative</span>}
    </span>
  );
}

export const PROVENANCE_LABEL = LABEL;
export const PROVENANCE_DESCRIPTION = DESCRIPTION;
