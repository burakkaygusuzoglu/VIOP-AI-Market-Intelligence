import type { ReactNode } from 'react';
import { useT } from '../i18n';
import { describeError } from '../i18n/describeError';
import '../components/Research.css';

/**
 * Small pieces shared by the research screens (Backtesting, Strategy
 * Validation, Market Replay). Presentation only: nothing here computes a
 * financial value.
 */

/**
 * A failure in the reader's language. The server's code and its own text are
 * kept, but only under a collapsed "Technical details".
 */
export function ErrorNotice({ error, className }: { error: unknown; className: string }) {
  const t = useT();
  const { message, code, diagnostic } = describeError(error, t);
  return (
    <div className={className} role="alert">
      <p>{message}</p>
      {code !== null || diagnostic !== null ? (
        <details className="research-details">
          <summary>{t.common.technicalDetails}</summary>
          {code !== null ? <code>{code}</code> : null}
          {diagnostic !== null ? <p lang="en">{diagnostic}</p> : null}
        </details>
      ) : null}
    </div>
  );
}

/**
 * A technical definition list: a readable label, then the raw value as an
 * identifier. Used for Pro detail instead of `key=value · key=value` text.
 */
export function TechFacts({
  rows,
  className = 'research-facts',
  label,
}: {
  rows: readonly (readonly [string, ReactNode])[];
  className?: string;
  label?: string;
}) {
  return (
    <dl className={className} aria-label={label}>
      {rows.map(([name, value]) => (
        <div key={name} className="research-facts__row">
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Previous / next over a server-paged list, saying where the reader is.
 * Page arithmetic is over item counts only.
 */
export function Pager({
  offset,
  pageSize,
  shown,
  total,
  onPage,
  label,
  showCount = true,
}: {
  offset: number;
  pageSize: number;
  shown: number;
  total: number;
  onPage: (offset: number) => void;
  label: string;
  /** Off where the surrounding text already states the range. */
  showCount?: boolean;
}) {
  const t = useT();
  if (total <= pageSize && offset === 0) return null;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.floor(offset / pageSize) + 1;
  return (
    <nav className="research-pager" aria-label={label}>
      <button
        type="button"
        disabled={offset === 0}
        onClick={() => onPage(Math.max(0, offset - pageSize))}
      >
        {t.common.previous}
      </button>
      <span className="research-pager__status">
        {t.common.page(current, pages)}
        {showCount ? ` · ${t.common.showing(shown, total)}` : null}
      </span>
      <button
        type="button"
        disabled={offset + shown >= total}
        onClick={() => onPage(offset + pageSize)}
      >
        {t.common.next}
      </button>
    </nav>
  );
}
