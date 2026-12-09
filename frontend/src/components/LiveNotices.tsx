import type { ReactNode } from 'react';
import { useT } from '../i18n';
import { describeError } from '../i18n/describeError';
import { ServerText } from './ServerText';

/**
 * Notices shared by the Live Simulation and Shadow Mode screens.
 *
 * A failure is shown in the reader's language, chosen from the server's
 * machine code; the server's own text stays available, collapsed, as a
 * technical detail. A feature that is switched off is a calm, expected state
 * with a next step - not an error.
 */

export function ErrorNotice({
  context,
  cause,
}: {
  /** What the screen was trying to do, already in the reader's language. */
  readonly context: string;
  /** The failure, or `null` when the context sentence says everything. */
  readonly cause: unknown;
}) {
  const t = useT();
  const described = cause === null || cause === undefined ? null : describeError(cause, t);
  return (
    <div className="live-screen__error" role="alert">
      <p>
        <strong>{context}</strong>
        {described !== null ? ` ${described.message}` : ''}
      </p>
      {described !== null && (described.code !== null || described.diagnostic !== null) && (
        <details className="live-notice__technical">
          <summary>{t.common.technicalDetails}</summary>
          {described.code !== null && (
            <p>
              <code>{described.code}</code>
            </p>
          )}
          {described.diagnostic !== null && <p lang="en">{described.diagnostic}</p>}
        </details>
      )}
    </div>
  );
}

export function FeatureOffNotice({
  title,
  body,
  expected,
  next,
  action,
  detail,
}: {
  readonly title: string;
  readonly body: string;
  readonly expected: string;
  readonly next: string;
  /** A button to the working alternative, when the shell offers navigation. */
  readonly action?: ReactNode;
  /** The server's own sentence, kept as a technical detail. */
  readonly detail: string;
}) {
  const t = useT();
  return (
    <section className="live-off" aria-labelledby="live-off-title">
      <span className="live-off__badge" aria-hidden="true" />
      <div className="live-off__body">
        <h3 id="live-off-title">{title}</h3>
        <p>{body}</p>
        <p className="live-off__expected">{expected}</p>
        <p>{next}</p>
        {action}
        {detail.trim() !== '' && (
          <details className="live-notice__technical">
            <summary>{t.common.technicalDetails}</summary>
            <ServerText text={detail} as="p" />
          </details>
        )}
      </div>
    </section>
  );
}
