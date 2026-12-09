import { useT } from '../i18n';
import { describeError } from '../i18n/describeError';
import { ServerText } from './ServerText';

/**
 * A failed request on the paper-trading and performance screens, in the
 * reader's language.
 *
 * The message is chosen by the server's machine code: first this area's own
 * codes (`local`), then the shared table in `describeError`. The server's own
 * sentence and its code are never hidden - they sit in a collapsed "technical
 * details" disclosure inside the same alert, so a refusal such as a risk check
 * still says exactly what the server said.
 */
export function PaperErrorNotice({
  error,
  local,
  className,
}: {
  readonly error: unknown;
  /** Messages for codes specific to this area, keyed by code. */
  readonly local?: Readonly<Record<string, string>>;
  readonly className: string;
}) {
  const t = useT();
  const described = describeError(error, t);
  const own = described.code ? local?.[described.code] : undefined;
  const known = own ?? described.message;
  return (
    <div className={className} role="alert">
      <p>{known}</p>
      {(described.code || described.diagnostic) && (
        <details className="paper-error__details">
          <summary>{t.common.technicalDetails}</summary>
          {described.diagnostic && <ServerText as="p" text={described.diagnostic} />}
          {described.code && (
            <p>
              <code>{described.code}</code>
            </p>
          )}
        </details>
      )}
    </div>
  );
}
