import { SyntheticDemoBadge } from './ResearchDemo';
import { useEffect, useId, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { saveAnnotation, type JournalRowDto } from '../api/performance';
import { codeLabel, MISSING } from '../domain/performance';
import { formatDecimal, formatTimestamp } from '../format/display';
import { useT } from '../i18n';
import { PaperErrorNotice } from './PaperErrorNotice';

/**
 * A person's own notes beside immutable simulated facts.
 *
 * The two halves of a row are deliberately not alike. The facts come from the
 * ledger and cannot be edited here; the note and tags are the person's, clearly
 * labelled as theirs, and saving them changes no financial value.
 *
 * Notes are rendered as text. There is no `dangerouslySetInnerHTML` anywhere in
 * this file, so a note containing markup stays the characters that were typed.
 */

function TradeFacts({ row }: { readonly row: JournalRowDto }) {
  const m = useT().performance;
  const j = m.journal;
  const outcome = (code: string) => codeLabel(m.outcome, code);
  return (
    <dl className="journal-facts">
      <div>
        <dt>{j.instrument}</dt>
        <dd data-i18n-exempt>
          {row.symbol} · {row.asset_class}
        </dd>
      </div>
      <div>
        <dt>{j.directionQuantity}</dt>
        <dd>
          {codeLabel(m.direction, row.direction)} · {row.quantity}
        </dd>
      </div>
      <div>
        <dt>{j.status}</dt>
        <dd>{codeLabel(m.population, row.population)}</dd>
      </div>
      <div>
        <dt>{j.outcome}</dt>
        <dd>
          {row.outcome ? (
            <>
              {outcome(row.outcome)}
              {row.outcome_basis && (
                <span className="journal-basis">
                  {' '}
                  ({codeLabel(m.overview.basisLabel, row.outcome_basis)})
                </span>
              )}
            </>
          ) : (
            j.notCompleted
          )}
        </dd>
      </div>
      <div>
        <dt>{j.ownResult}</dt>
        <dd>
          {row.outcome_gross ? outcome(row.outcome_gross) : MISSING} /{' '}
          {row.outcome_net ? outcome(row.outcome_net) : j.unknown}
        </dd>
      </div>
      <div>
        <dt>{j.money}</dt>
        <dd>
          {formatDecimal(row.realized_gross)} /{' '}
          {row.fees_total === null ? j.notModelled : formatDecimal(row.fees_total)} /{' '}
          {row.realized_net === null ? j.unknown : formatDecimal(row.realized_net)}
        </dd>
      </div>
      <div>
        <dt>{j.close}</dt>
        <dd>{formatTimestamp(row.terminal_time)}</dd>
      </div>
    </dl>
  );
}

export interface JournalEntryProps {
  readonly row: JournalRowDto;
}

export function JournalEntry({ row }: JournalEntryProps) {
  const t = useT();
  const j = t.performance.journal;
  const client = useQueryClient();
  const noteId = useId();
  const tagsId = useId();
  const statusId = useId();
  const [note, setNote] = useState(row.annotation.note ?? '');
  const [tags, setTags] = useState(row.annotation.tags.join(', '));
  const [version, setVersion] = useState(row.annotation.version);
  const [status, setStatus] = useState<string>('');
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    setNote(row.annotation.note ?? '');
    setTags(row.annotation.tags.join(', '));
    setVersion(row.annotation.version);
  }, [row.annotation.note, row.annotation.tags, row.annotation.version]);

  const save = useMutation({
    mutationFn: () =>
      saveAnnotation(row.position_id, {
        note: note.trim() === '' ? null : note,
        tags: tags
          .split(',')
          .map((tag) => tag.trim())
          .filter((tag) => tag !== ''),
        expectedVersion: version,
      }),
    onSuccess: (saved) => {
      setVersion(saved.version);
      setNote(saved.note ?? '');
      setTags(saved.tags.join(', '));
      setError(null);
      setStatus(j.saved);
      void client.invalidateQueries({ queryKey: ['paper-journal'] });
    },
    onError: (cause) => {
      setStatus('');
      setError(cause);
    },
  });

  return (
    <li className="journal-entry">
      <div className="journal-entry__facts">
        <h4 className="journal-entry__heading">
          <span className="journal-tag">{j.record}</span> <span data-i18n-exempt>{row.symbol}</span>
        </h4>
        <TradeFacts row={row} />
      </div>

      <form
        className="journal-entry__form"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <h4 className="journal-entry__heading journal-entry__heading--mine">
          <span className="journal-tag journal-tag--mine">{j.yourNote}</span>
        </h4>
        <label htmlFor={noteId}>{j.noteLabel}</label>
        <textarea
          id={noteId}
          value={note}
          maxLength={4000}
          rows={4}
          data-i18n-exempt
          onChange={(event) => setNote(event.target.value)}
        />
        <label htmlFor={tagsId}>{j.tagsLabel}</label>
        <input
          id={tagsId}
          value={tags}
          data-i18n-exempt
          onChange={(event) => setTags(event.target.value)}
          aria-describedby={`${tagsId}-hint`}
        />
        <p id={`${tagsId}-hint`} className="journal-hint">
          {j.tagHint}
        </p>
        <div className="journal-entry__actions">
          <button type="submit" disabled={save.isPending}>
            {save.isPending ? j.saving : j.save}
          </button>
          <span className="journal-version">{j.version(version)}</span>
        </div>
        <p id={statusId} className="visually-hidden" role="status" aria-live="polite">
          {status}
        </p>
        {error !== null && (
          <PaperErrorNotice error={error} local={t.performance.errors} className="journal-error" />
        )}
      </form>
    </li>
  );
}

export interface JournalPanelProps {
  readonly rows: readonly JournalRowDto[];
  readonly total: number;
}

export function JournalPanel({ rows, total }: JournalPanelProps) {
  const j = useT().performance.journal;
  return (
    <section className="journal-panel" aria-labelledby="journal-heading">
      <h3 id="journal-heading">
        {j.heading} <SyntheticDemoBadge />
      </h3>
      {rows.length === 0 ? (
        <div className="perf-empty">
          <p>{j.empty}</p>
          <p>{j.emptyNext}</p>
        </div>
      ) : (
        <>
          <p className="journal-count">{j.count(total)}</p>
          <ul className="journal-list">
            {rows.map((row) => (
              <JournalEntry key={row.position_id} row={row} />
            ))}
          </ul>
        </>
      )}
      <p className="journal-footnote">{j.footnote}</p>
    </section>
  );
}
