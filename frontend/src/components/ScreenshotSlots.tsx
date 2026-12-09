import { useCallback, useEffect, useRef, useState } from 'react';
import {
  analyseScreenshot,
  submitCorrection,
  type CorrectionDto,
  type ObservationDto,
  type ScreenshotAnalysisDto,
} from '../api/screenshots';
import { formatDecimal } from '../format/display';
import { useT } from '../i18n';
import { describeError } from '../i18n/describeError';
import { cropToFile, FULL_REGION, isFullRegion, type CropRegion } from './cropRegion';
import { ScreenshotCrop } from './ScreenshotCrop';
import { ServerText } from './ServerText';
import { capability } from '../domain/capabilities';
import './ScreenshotSlots.css';
import { FileField } from './FileField';

/**
 * Chart screenshot slots and the correction workflow (§15, §16, §17).
 *
 * ## Zoom, crop, and which artifact was analysed
 *
 * Zoom is a CSS transform on the preview. It reads no bytes and changes no
 * artifact.
 *
 * Crop produces a **derived artifact**: new PNG bytes rendered from the chosen
 * region, uploaded in place of the original. Phase 6 already derives an
 * identity from the bytes and validates whatever it is given, so a cropped
 * image is simply a different image with a different identity - not a special
 * case needing a new subsystem.
 *
 * What makes it honest rather than deceptive is that both artifacts stay on
 * screen and the analysed one is labelled with the dimensions **the server
 * reported**, so "what was actually read?" has one answer and it is checkable.
 * The original is never mutated and never discarded.
 *
 * Phase 6 stores no screenshot, so there is no server-side record that this
 * derived image came from that original. The relationship is shown here and is
 * not persisted; claiming a stored lineage would be inventing an artifact
 * system this phase does not have.
 *
 * ## The preview is local and revoked
 *
 * `URL.createObjectURL` leaks until revoked, and a replaced file leaks its
 * predecessor. Every object URL is released when its slot changes or the
 * component unmounts (§37).
 *
 * ## An unconfigured provider is a system state
 *
 * When Vision has no credential the endpoint answers `503
 * VISION_NOT_CONFIGURED`. The notice says so before anyone uploads anything,
 * as an optional feature awaiting setup - never as a failure and never with
 * market meaning - and a failed upload is described by its code in the user's
 * language, with the code itself under technical details.
 */

const SLOTS = [
  { code: '1D', role: 'REGIME' },
  { code: '1H', role: 'BIAS' },
  { code: '15M', role: 'SETUP' },
  { code: '5M', role: 'ENTRY' },
] as const;

type SlotCode = (typeof SLOTS)[number]['code'];

type SlotPhase = 'idle' | 'uploading' | 'done' | 'error';

interface SlotState {
  /** Exactly what the user chose. Never mutated, never replaced by a crop. */
  readonly file: File;
  readonly previewUrl: string;
  readonly phase: SlotPhase;
  readonly result?: ScreenshotAnalysisDto;
  /** Why the slot failed. Kept as the cause, not as text, so the message is
   *  written in whatever language is active when it is shown. */
  readonly failure?: { readonly cause: unknown } | 'crop';

  readonly region: CropRegion;
  /** The derived artifact, when a crop was applied. A *different* image with
   *  its own bytes and its own server-assigned identity. */
  readonly analysedFile?: File;
  readonly analysedUrl?: string;
}

/** A failure in the user's language, with the server's code and wording kept
 *  under a collapsed technical-details disclosure. */
function FailureText({ cause }: { cause: unknown }) {
  const t = useT();
  const { message, code, diagnostic } = describeError(cause, t);
  return (
    <>
      {t.analysis.screenshots.systemStatus(message)}
      {(code ?? diagnostic) && (
        <details className="shot__technical">
          <summary>{t.common.technicalDetails}</summary>
          <code>{[code, diagnostic].filter(Boolean).join(' · ')}</code>
        </details>
      )}
    </>
  );
}

/**
 * Model-reported extraction confidence, in words.
 *
 * §17: this is how legible the model found the *text on the picture*. It is
 * not a market confidence, not a probability that the reading is correct, and
 * not a probability that a trade will work. `0.74` means the model said 0.74;
 * nothing in this project has calibrated that against anything.
 */
function ConfidenceNote({ value }: { value: string | null }) {
  const sh = useT().analysis.screenshots;
  if (value === null) {
    // Missing stays missing. A model that omitted the field did not thereby
    // express low confidence.
    return <span className="shot__confidence shot__confidence--absent">{sh.noConfidence}</span>;
  }
  return (
    <span className="shot__confidence" title={sh.legibilityTitle}>
      {sh.legibility(formatDecimal(value))}{' '}
      <span className="shot__confidence-note">{sh.modelStatement}</span>
    </span>
  );
}

function ObservationRow({
  observation,
  slot,
  screenshotId,
}: {
  observation: ObservationDto;
  slot: string;
  screenshotId: string;
}) {
  const sh = useT().analysis.screenshots;
  const [outcome, setOutcome] = useState<CorrectionDto | null>(null);
  const [error, setError] = useState<{ cause: unknown } | null>(null);
  const [editing, setEditing] = useState(false);
  const [replacement, setReplacement] = useState('');

  const send = useCallback(
    async (action: 'CONFIRMED' | 'CORRECTED' | 'REJECTED', corrected?: string) => {
      setError(null);
      try {
        setOutcome(
          await submitCorrection({
            screenshot_id: screenshotId,
            slot,
            field: observation.field,
            replayed_observation: observation.value,
            action,
            ...(corrected !== undefined ? { corrected_value: corrected } : {}),
          }),
        );
        setEditing(false);
      } catch (cause) {
        setError({ cause });
      }
    },
    [observation.field, observation.value, screenshotId, slot],
  );

  return (
    <li className="shot__observation">
      <div className="shot__observation-head">
        {/* Field and kind are machine identifiers; the value is what the model
            read. All three are shown exactly as received. */}
        <code className="shot__field">{observation.field}</code>
        <span className="shot__value" data-i18n-exempt>
          {observation.value}
        </span>
        <code className="shot__kind">{observation.kind}</code>
        <ConfidenceNote value={observation.confidence} />
      </div>

      <div className="shot__actions">
        <button type="button" onClick={() => void send('CONFIRMED')}>
          {sh.confirm}
        </button>
        <button type="button" onClick={() => setEditing((current) => !current)}>
          {sh.correct}
        </button>
        <button type="button" onClick={() => void send('REJECTED')}>
          {sh.reject}
        </button>
      </div>

      {editing && (
        <div className="shot__edit">
          <label htmlFor={`fix-${screenshotId}-${observation.field}`}>{sh.correctValue}</label>
          <input
            id={`fix-${screenshotId}-${observation.field}`}
            value={replacement}
            onChange={(event) => setReplacement(event.target.value)}
          />
          <button type="button" onClick={() => void send('CORRECTED', replacement)}>
            {sh.submit}
          </button>
        </div>
      )}

      {error && (
        <div className="shot__error">
          <FailureText cause={error.cause} />
        </div>
      )}

      {outcome && (
        <dl className="shot__outcome">
          <dt>{sh.original}</dt>
          {/* Never overwritten. The original reading survives the correction. */}
          <dd data-i18n-exempt>{outcome.observed_screen_value ?? '—'}</dd>
          <dt>{sh.origin}</dt>
          <dd>
            <code>{outcome.observed_value_origin}</code>
          </dd>
          <dt>{sh.yourValue}</dt>
          <dd data-i18n-exempt>{outcome.user_value ?? '—'}</dd>
          <dt>{sh.effectiveValue}</dt>
          <dd data-i18n-exempt>{outcome.authoritative_value ?? '—'}</dd>
          <dt>{sh.effectiveSource}</dt>
          <dd>
            {outcome.authoritative_source ? <code>{outcome.authoritative_source}</code> : '—'}
            {outcome.authoritative_source === 'USER_CONFIRMED' && (
              /* USER_CONFIRMED must never read as STRUCTURED_MARKET_DATA. It
                 outranks a screenshot reading and does not outrank validated
                 market data, and the copy says both. */
              <span className="shot__rank"> {sh.userRank}</span>
            )}
          </dd>
          {outcome.user_input_was_overridden && (
            <>
              <dt>{sh.noteLabel}</dt>
              <dd className="shot__overridden">{sh.overridden}</dd>
            </>
          )}
        </dl>
      )}
    </li>
  );
}

function ObservationList({
  observations,
  slot,
  screenshotId,
}: {
  observations: readonly ObservationDto[];
  slot: string;
  screenshotId: string;
}) {
  return (
    <ul className="shot__observations">
      {observations.map((observation) => (
        <ObservationRow
          key={observation.field}
          observation={observation}
          slot={slot}
          screenshotId={screenshotId}
        />
      ))}
    </ul>
  );
}

export interface ScreenshotSlotsProps {
  readonly expectedSymbol: string;
}

export function ScreenshotSlots({ expectedSymbol }: ScreenshotSlotsProps) {
  const t = useT();
  const sh = t.analysis.screenshots;
  const [slots, setSlots] = useState<Partial<Record<SlotCode, SlotState>>>({});
  const [showCropNote, setShowCropNote] = useState(false);
  const urls = useRef<string[]>([]);
  const vision = capability('screenshot-analysis');

  // Release every object URL this component created.
  useEffect(
    () => () => {
      urls.current.forEach((url) => URL.revokeObjectURL(url));
      urls.current = [];
    },
    [],
  );

  const track = useCallback((url: string) => {
    urls.current.push(url);
    return url;
  }, []);

  /**
   * Upload one artifact and record the outcome.
   *
   * `analysed` is what actually goes to the backend: the original, or the
   * derived crop. It is kept on the slot so the screen can name the artifact
   * that was read rather than the one that was chosen.
   */
  const send = useCallback(
    async (code: SlotCode, analysed: File) => {
      try {
        const result = await analyseScreenshot(code, analysed, expectedSymbol);
        setSlots((current) => {
          const existing = current[code];
          if (!existing) return current;
          return { ...current, [code]: { ...existing, phase: 'done', result } };
        });
      } catch (cause) {
        setSlots((current) => {
          const existing = current[code];
          if (!existing) return current;
          return { ...current, [code]: { ...existing, phase: 'error', failure: { cause } } };
        });
      }
    },
    [expectedSymbol],
  );

  const choose = useCallback(
    async (code: SlotCode, file: File) => {
      setSlots((current) => {
        const previous = current[code];
        if (previous) {
          URL.revokeObjectURL(previous.previewUrl);
          if (previous.analysedUrl) URL.revokeObjectURL(previous.analysedUrl);
        }
        const previewUrl = track(URL.createObjectURL(file));
        return {
          ...current,
          [code]: { file, previewUrl, phase: 'uploading', region: FULL_REGION },
        };
      });
      await send(code, file);
    },
    [send, track],
  );

  /**
   * Re-analyse a slot using the current crop region.
   *
   * The derived bytes are produced here and uploaded here, so the image the
   * backend validates is exactly the image the preview shows. There is no path
   * by which a region is chosen and the original is analysed instead.
   */
  const applyCrop = useCallback(
    async (code: SlotCode) => {
      const existing = slots[code];
      if (!existing) return;

      setSlots((current) => {
        const slot = current[code];
        if (!slot) return current;
        return { ...current, [code]: { ...slot, phase: 'uploading' } };
      });

      let derived: File;
      try {
        derived = isFullRegion(existing.region)
          ? existing.file
          : await cropToFile(existing.file, existing.region);
      } catch {
        setSlots((current) => {
          const slot = current[code];
          if (!slot) return current;
          return {
            ...current,
            [code]: { ...slot, phase: 'error', failure: 'crop' },
          };
        });
        return;
      }

      setSlots((current) => {
        const slot = current[code];
        if (!slot) return current;
        if (slot.analysedUrl) URL.revokeObjectURL(slot.analysedUrl);
        const cropped = derived !== slot.file;
        return {
          ...current,
          [code]: {
            ...slot,
            ...(cropped
              ? { analysedFile: derived, analysedUrl: track(URL.createObjectURL(derived)) }
              : { analysedFile: undefined, analysedUrl: undefined }),
          },
        };
      });

      await send(code, derived);
    },
    [slots, send, track],
  );

  const remove = useCallback((code: SlotCode) => {
    setSlots((current) => {
      const previous = current[code];
      if (previous) {
        URL.revokeObjectURL(previous.previewUrl);
        if (previous.analysedUrl) URL.revokeObjectURL(previous.analysedUrl);
      }
      return Object.fromEntries(Object.entries(current).filter(([key]) => key !== code));
    });
  }, []);

  return (
    <section className="shots" aria-labelledby="shots-heading">
      <h3 className="shots__heading" id="shots-heading">
        {sh.heading}
      </h3>

      {/* One notice instead of three paragraphs. It says, in order: whether
          the optional AI reading is set up (never phrased as a failure), and
          that nothing read here reaches the analysis. That second claim is
          load-bearing - the slots sit inside the Analyze Market form, so
          without it a user would reasonably assume an uploaded chart changes
          the result. It does not, and the claim stays visible, never behind a
          disclosure. The crop and zoom mechanics are the detail that can be
          folded away. */}
      <div className="shots__notice" role="note">
        <p className="shots__notice-line">
          <strong>{vision?.state === 'AVAILABLE_NOW' ? sh.availableTitle : sh.setupTitle}</strong>
          {vision?.state !== 'AVAILABLE_NOW' && <> {sh.setupBody}</>}
        </p>
        <p className="shots__notice-line">
          <strong>{sh.scopeStrong}</strong> {sh.scopeBody}
        </p>
      </div>
      <button
        type="button"
        className="shots__more"
        aria-expanded={showCropNote}
        onClick={() => setShowCropNote((current) => !current)}
      >
        {showCropNote ? sh.moreHide : sh.moreShow}
      </button>
      {showCropNote && <p className="shots__note">{sh.cropNote}</p>}

      <ul className="shots__list">
        {SLOTS.map((slot) => {
          const state = slots[slot.code];
          return (
            <li key={slot.code} className="shot">
              <div className="shot__label">
                <strong>{slot.code}</strong>
                <span>{t.analysis.roles[slot.role]}</span>
              </div>

              <FileField
                accept="image/png,image/jpeg,image/webp"
                aria-label={sh.slotAria(slot.code, t.analysis.roles[slot.role])}
                onChange={(event) => {
                  const chosen = event.target.files?.[0];
                  if (chosen) void choose(slot.code, chosen);
                }}
              />

              {state && (
                <div className="shot__body">
                  <div className="shot__preview">
                    {/* The filename is rendered as text, never as markup. */}
                    <img src={state.previewUrl} alt={sh.previewAlt(slot.code)} />
                    <span className="shot__filename" data-i18n-exempt>
                      {state.file.name}
                    </span>
                    <button type="button" onClick={() => remove(slot.code)}>
                      {sh.remove}
                    </button>
                  </div>

                  <ScreenshotCrop
                    previewUrl={state.previewUrl}
                    slot={slot.code}
                    region={state.region}
                    disabled={state.phase === 'uploading'}
                    onRegionChange={(region) =>
                      setSlots((current) => {
                        const existing = current[slot.code];
                        if (!existing) return current;
                        return { ...current, [slot.code]: { ...existing, region } };
                      })
                    }
                  />

                  <button
                    type="button"
                    className="shot__reanalyse"
                    disabled={state.phase === 'uploading'}
                    onClick={() => void applyCrop(slot.code)}
                  >
                    {isFullRegion(state.region) ? sh.reanalyseFull : sh.analyseCropped}
                  </button>

                  {/* Which artifact was actually read. Labelled with the
                      dimensions the *server* reported, so the claim is
                      checkable rather than asserted. */}
                  {state.phase === 'done' && state.result && (
                    <p className="shot__analysed">
                      <strong>{sh.analysedLabel}</strong>{' '}
                      {state.analysedFile
                        ? sh.analysedCropped(
                            state.analysedFile.name,
                            `${state.result.width}×${state.result.height}`,
                          )
                        : sh.analysedOriginal(`${state.result.width}×${state.result.height}`)}
                    </p>
                  )}

                  {state.phase === 'uploading' && <p className="shot__status">{sh.analysing}</p>}

                  {state.phase === 'error' && (
                    <div className="shot__status shot__status--error" role="alert">
                      {state.failure === 'crop' || !state.failure ? (
                        sh.systemStatus(sh.cropFailed)
                      ) : (
                        <FailureText cause={state.failure.cause} />
                      )}
                    </div>
                  )}

                  {state.phase === 'done' && state.result && (
                    <div className="shot__result">
                      {/* Dimensions live on the "analysed artifact" line and
                          nowhere else. Printing them here too meant the same
                          numbers appeared twice, which invites the reader to
                          wonder whether they describe two different things. */}
                      <p className="shot__meta">
                        <code>{state.result.image_format}</code> ·{' '}
                        {sh.quality(
                          state.result.quality.score === null
                            ? '—'
                            : `${state.result.quality.score} / 100`,
                        )}
                      </p>
                      <p
                        className={`shot__agreement shot__agreement--${state.result.timeframe_agreement.toLowerCase()}`}
                      >
                        {sh.detected(
                          state.result.detected_timeframe ?? '—',
                          (sh.agreement as Readonly<Record<string, string>>)[
                            state.result.timeframe_agreement
                          ] ?? state.result.timeframe_agreement,
                        )}
                      </p>

                      {state.result.mismatches.length > 0 && (
                        <ul className="shot__mismatches" role="alert">
                          {state.result.mismatches.map((item) => (
                            <ServerText key={item} as="li" text={item} />
                          ))}
                        </ul>
                      )}

                      {state.result.unreadable.length > 0 && (
                        <p className="shot__unreadable">
                          {sh.unreadable} <code>{state.result.unreadable.join(', ')}</code>
                        </p>
                      )}

                      {state.result.observations.length > 0 && (
                        <ObservationList
                          observations={state.result.observations}
                          slot={slot.code}
                          screenshotId={state.result.screenshot_id}
                        />
                      )}
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
