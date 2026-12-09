import { useId, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  getCalendarStatus,
  getMetadataStatus,
  getReviewPage,
  getSourceCapabilities,
  REVIEW_PAGE_SIZE,
  SYMBOL_PATTERN,
  type CalendarDto,
  type CapabilitiesDto,
  type MetadataDto,
  type MetadataQuery,
  type ReviewPageDto,
} from '../api/sources';
import type { ExperienceMode } from '../components/AnalysisDashboard';
import { useDeployment } from '../components/deploymentContext';
import { ServerText } from '../components/ServerText';
import { formatDecimal, formatTimestamp } from '../format/display';
import { DateEcho } from '../components/DateEcho';
import { useLocale, useT } from '../i18n';
import { describeError } from '../i18n/describeError';
import '../components/Sources.css';

/**
 * The source-verification and provider-capability workspace.
 *
 * Read-only by construction. The backend exposes no route that submits,
 * approves or verifies a fact - this application has no authentication, so a
 * reviewer name typed into a browser would prove nothing - and so this screen
 * has no such control either. Where a person would expect a "Verify" button,
 * it explains the local operator process instead.
 *
 * Beginner and Pro show the same statuses; Pro adds the references,
 * timestamps and flags behind them. Every status arrives from the server as a
 * code and is translated here; server prose is shown through `ServerText`.
 */

type Tab = 'overview' | 'sources' | 'metadata' | 'calendar' | 'reviews';

const TABS: readonly Tab[] = ['overview', 'sources', 'metadata', 'calendar', 'reviews'];

/** The most review entries this screen keeps in memory at once. */
const RETAINED_REVIEWS = 200;

function useYesNo(): (value: boolean) => string {
  const t = useT();
  return (value) => (value ? t.common.yes : t.common.no);
}

function when(iso: string | null): string {
  return iso ? formatTimestamp(iso) : '—';
}

/** A failure in the reader's language; the server's own words stay one click away. */
function ErrorNote({ error, fallback }: { readonly error: unknown; readonly fallback: string }) {
  const t = useT();
  const { message, code, diagnostic } = describeError(error, t);
  return (
    <div className="sources-error" role="alert">
      <p>
        {fallback} {message}
      </p>
      {code || diagnostic ? (
        <details>
          <summary>{t.common.technicalDetails}</summary>
          {code ? <code>{code}</code> : null}
          {diagnostic ? <p lang="en">{diagnostic}</p> : null}
        </details>
      ) : null}
    </div>
  );
}

export interface SourcesScreenProps {
  readonly mode: ExperienceMode;
  /** Optional: the shell's primary navigation already offers the overview. */
  readonly onBack?: () => void;
}

export function SourcesScreen({ mode, onBack }: SourcesScreenProps) {
  const t = useT();
  const s = t.sources;
  const [tab, setTab] = useState<Tab>('overview');
  const pro = mode === 'PRO';
  const capabilities = useQuery({
    queryKey: ['source-capabilities'],
    queryFn: ({ signal }) => getSourceCapabilities(signal),
  });

  return (
    <div className="sources-screen">
      <section className="sources-banner" role="note" aria-label={s.banner.region}>
        <p className="sources-banner__title">{s.banner.title}</p>
        <p>
          <strong>{s.banner.lead}</strong>
          {s.banner.body}
        </p>
      </section>

      <div className="sources-screen__row">
        {onBack ? (
          <button type="button" onClick={onBack}>
            {s.back}
          </button>
        ) : null}
        <h2 className="sources-screen__heading">{s.title}</h2>
      </div>

      <div className="sources-tabs" role="tablist" aria-label={s.tabs.label}>
        {TABS.map((name, index) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`sources-tab-${name}`}
            aria-selected={tab === name}
            aria-controls={`sources-panel-${name}`}
            tabIndex={tab === name ? 0 : -1}
            className={tab === name ? 'sources-tab sources-tab--active' : 'sources-tab'}
            onClick={() => setTab(name)}
            onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
              const last = TABS.length - 1;
              const target =
                event.key === 'ArrowRight'
                  ? index === last
                    ? 0
                    : index + 1
                  : event.key === 'ArrowLeft'
                    ? index === 0
                      ? last
                      : index - 1
                    : event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? last
                        : null;
              if (target === null) return;
              event.preventDefault();
              const next = TABS[target];
              if (next === undefined) return;
              setTab(next);
              document.getElementById(`sources-tab-${next}`)?.focus();
            }}
          >
            {s.tabs[name]}
          </button>
        ))}
      </div>

      <p className="visually-hidden" role="status" aria-live="polite">
        {capabilities.isLoading
          ? s.live.loading
          : capabilities.data
            ? s.live.showing(s.tabs[tab])
            : ''}
      </p>

      {capabilities.isError && <ErrorNote error={capabilities.error} fallback={s.loadError} />}

      <div
        id={`sources-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`sources-tab-${tab}`}
        tabIndex={-1}
        className="sources-panel"
      >
        {tab === 'overview' && <Overview dto={capabilities.data} pro={pro} />}
        {tab === 'sources' && <Categories dto={capabilities.data} pro={pro} />}
        {tab === 'metadata' && <Metadata pro={pro} />}
        {tab === 'calendar' && <Calendar pro={pro} />}
        {tab === 'reviews' && <Reviews pro={pro} />}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Overview({ dto, pro }: { dto: CapabilitiesDto | undefined; pro: boolean }) {
  const t = useT();
  const o = t.sources.overview;
  const demo = useDeployment().kind === 'demo';
  if (!dto) return <p className="sources-empty">{t.common.loading}</p>;
  const unavailable = dto.categories.filter((c) => c.status !== 'AVAILABLE');
  return (
    <div className="sources-grid">
      <section className="sources-card" aria-labelledby="sources-deployment">
        <h3 id="sources-deployment">{o.deployment}</h3>
        <dl className="sources-facts">
          <dt>{o.realProvider}</dt>
          <dd>{o.notConnected}</dd>
          <dt>{o.stream}</dt>
          <dd>{dto.deployment.simulated_market_data ? o.streamOn : o.streamOff}</dd>
          <dt>{o.calendarSource}</dt>
          <dd>{dto.deployment.calendar_source_composed ? o.present : o.none}</dd>
          <dt>{o.verifiedRecords}</dt>
          <dd>{formatDecimal(String(dto.journal.records))}</dd>
          <dt>{o.usedInCalculations}</dt>
          <dd>{o.usedNo}</dd>
          <dt>{o.pricingInfo}</dt>
          <dd>{demo ? o.pricingDemo : o.pricingNormal}</dd>
        </dl>
        {demo && (
          <p className="sources-note" role="note">
            {o.demoNote}
          </p>
        )}
        {pro && (
          <details className="sources-technical">
            <summary>{t.common.technicalDetails}</summary>
            <dl className="sources-facts">
              <dt>{o.technical.provider}</dt>
              <dd>
                <code>{dto.deployment.market_data_provider}</code>
              </dd>
              <dt>{o.technical.writes}</dt>
              <dd>
                {o.technical.writesValue} <code>{dto.deployment.verification_writes}</code>
              </dd>
              <dt>{o.technical.reviewer}</dt>
              <dd>
                {o.technical.reviewerValue} <code>{dto.deployment.reviewer_identity}</code>
              </dd>
            </dl>
          </details>
        )}
      </section>

      <section className="sources-card sources-explain" aria-labelledby="sources-have">
        <h3 id="sources-have">{o.whatYouHave}</h3>
        <ul>
          {(['csv', 'synthetic', 'stream', 'contract'] as const).map((key) => (
            <li key={key}>
              <strong>{o.have[key].title}</strong>
              {o.have[key].body}
            </li>
          ))}
        </ul>
      </section>

      {!pro && (
        <section className="sources-card sources-explain" aria-labelledby="sources-why">
          <h3 id="sources-why">{o.why}</h3>
          <ul>
            {(['different', 'wrong', 'calendar', 'live'] as const).map((key) => (
              <li key={key}>
                <strong>{o.whyItems[key].title}</strong>
                {o.whyItems[key].body}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="sources-card" aria-labelledby="sources-missing">
        <h3 id="sources-missing">{o.missing}</h3>
        {unavailable.length === 0 ? (
          <p className="sources-empty">{o.allPresent}</p>
        ) : (
          <ul className="sources-list">
            {unavailable.map((c) => (
              <li key={c.category}>
                <span className="sources-list__name">{t.sources.category[c.category]}</span>
                <span className={`sources-status sources-status--${c.status}`}>
                  {t.sources.status[c.status]}
                </span>
                {pro && <code className="sources-code">{c.status}</code>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Categories({ dto, pro }: { dto: CapabilitiesDto | undefined; pro: boolean }) {
  const t = useT();
  const s = t.sources;
  const yesNo = useYesNo();
  if (!dto) return <p className="sources-empty">{t.common.loading}</p>;
  const flags = ['configured', 'licensed', 'connected', 'available', 'fresh', 'verified'] as const;
  return (
    <div className="sources-table-wrap">
      <table className="sources-table">
        <caption>{s.table.caption}</caption>
        <thead>
          <tr>
            <th scope="col">{s.table.category}</th>
            <th scope="col">{s.table.status}</th>
            {pro &&
              flags.map((f) => (
                <th key={f} scope="col">
                  {s.table.flags[f]}
                </th>
              ))}
            {pro && <th scope="col">{s.table.adapter}</th>}
          </tr>
        </thead>
        <tbody>
          {dto.categories.map((c) => (
            <tr key={c.category}>
              <th scope="row">
                {s.category[c.category]}
                {!pro && <span className="sources-hint">{s.categoryHint[c.category]}</span>}
              </th>
              <td>
                <span className={`sources-status sources-status--${c.status}`}>
                  {s.status[c.status]}
                </span>
                {pro && (
                  <>
                    <span className="sources-hint">
                      {s.statusReason[c.status](s.category[c.category])}
                    </span>
                    <details className="sources-technical">
                      <summary>{t.common.technicalDetails}</summary>
                      <code>{c.category}</code> <code>{c.status}</code>
                      <ServerText as="p" className="sources-hint" text={c.reason} />
                    </details>
                  </>
                )}
              </td>
              {pro && flags.map((f) => <td key={f}>{yesNo(c[f])}</td>)}
              {pro && <td>{yesNo(c.adapter_in_build)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------------------

function SymbolForm({
  label,
  onSubmit,
  extra,
}: {
  label: string;
  onSubmit: (symbol: string) => void;
  extra?: ReactNode;
}) {
  const t = useT();
  const id = useId();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const symbol = value.trim();
    if (!SYMBOL_PATTERN.test(symbol)) {
      setError(t.sources.form.invalidSymbol);
      return;
    }
    setError(null);
    onSubmit(symbol);
  };
  return (
    <form className="sources-form" onSubmit={submit} aria-label={label}>
      <label htmlFor={id}>{t.sources.form.symbol}</label>
      <input
        id={id}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        maxLength={32}
        data-i18n-exempt
      />
      {extra}
      <button type="submit">{t.sources.form.lookup}</button>
      {error && (
        <p className="sources-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function Metadata({ pro }: { pro: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const m = t.sources.metadata;
  const [query, setQuery] = useState<MetadataQuery | null>(null);
  const [retrospective, setRetrospective] = useState(false);
  const [day, setDay] = useState('');
  const dayId = useId();
  const retroId = useId();
  const result = useQuery({
    queryKey: ['source-metadata', query],
    queryFn: ({ signal }) => getMetadataStatus(query as MetadataQuery, signal),
    enabled: query !== null,
  });
  return (
    <div className="sources-stack">
      <SymbolForm
        label={m.formLabel}
        onSubmit={(symbol) =>
          setQuery(
            day
              ? { symbol, appliesAt: `${day}T12:00:00Z`, retrospective }
              : { symbol, retrospective },
          )
        }
        extra={
          <>
            <label htmlFor={dayId}>{m.date}</label>
            <input
              id={dayId}
              type="date"
              lang={locale}
              aria-describedby={`${dayId}-echo`}
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
            <DateEcho id={`${dayId}-echo`} value={day} kind="date" />
            <label className="sources-check" htmlFor={retroId}>
              <input
                id={retroId}
                type="checkbox"
                checked={retrospective}
                onChange={(e) => setRetrospective(e.target.checked)}
              />
              {m.retrospective}
            </label>
          </>
        }
      />
      {result.isError && <ErrorNote error={result.error} fallback={t.sources.form.lookupError} />}
      {result.data && <MetadataResult dto={result.data} pro={pro} />}
      {!query && <p className="sources-empty">{m.empty}</p>}
    </div>
  );
}

function MetadataResult({ dto, pro }: { dto: MetadataDto; pro: boolean }) {
  const t = useT();
  const s = t.sources;
  const m = s.metadata;
  const yesNo = useYesNo();
  const verdict = (s.verdict as Readonly<Record<string, string>>)[dto.verdict];
  return (
    <section className="sources-card" aria-label={m.resultLabel(dto.symbol)}>
      <h3 data-i18n-exempt>{dto.symbol}</h3>
      <p className={`sources-verdict sources-verdict--${dto.verdict}`}>
        {verdict ?? <code>{dto.verdict}</code>}
        {pro && verdict && <code className="sources-code"> {dto.verdict}</code>}
      </p>
      <p className="sources-note">
        {dto.retrospective ? m.retrospectiveNote : m.asKnown(when(dto.known_by))}
      </p>
      <p className="sources-note">{m.calculationNote}</p>
      {pro && <ServerText as="p" className="sources-hint" text={dto.reason} />}

      <div className="sources-table-wrap">
        <table className="sources-table">
          <thead>
            <tr>
              <th scope="col">{m.field}</th>
              <th scope="col">{m.status}</th>
              <th scope="col">{m.value}</th>
              {pro && <th scope="col">{m.source}</th>}
              {pro && <th scope="col">{m.verifiedAt}</th>}
            </tr>
          </thead>
          <tbody>
            {dto.fields.map((f) => (
              <tr key={f.name}>
                <th scope="row">{s.field[f.name]}</th>
                <td>{s.fieldState[f.state]}</td>
                <td>{f.value === null ? '—' : formatDecimal(f.value)}</td>
                {pro && <td data-i18n-exempt>{f.source ?? '—'}</td>}
                {pro && <td>{when(f.verified_at)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dto.conflicts.length > 0 && (
        <div className="sources-conflicts" role="note" aria-label={m.conflictsLabel}>
          <h4>{m.conflicts}</h4>
          <ul>
            {dto.conflicts.map((c) => (
              <li key={`${c.fact}-${c.chosen_record}-${c.other_record}`}>
                <span data-i18n-exempt>
                  {c.fact}: {c.chosen_record} = {formatDecimal(c.chosen_value)} / {c.other_record} ={' '}
                  {formatDecimal(c.other_value)}
                </span>
                {pro && (
                  <>
                    {' — '}
                    <ServerText className="sources-hint" text={c.resolution} />
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {pro && (
        <>
          <h4>{m.checks}</h4>
          <ul className="sources-checks">
            {(Object.keys(s.check) as (keyof MetadataDto['checks'])[]).map((key) => (
              <li key={key}>
                {s.check[key]}: <strong>{yesNo(dto.checks[key])}</strong>
              </li>
            ))}
          </ul>
          <h4>{m.records(dto.records.length)}</h4>
          {dto.records.length === 0 ? (
            <p className="sources-empty">{m.noRecords}</p>
          ) : (
            <ul className="sources-records">
              {dto.records.map((r) => (
                <li key={r.record_id}>
                  <code>{r.record_id}</code> · {s.authority[r.authority]} ·{' '}
                  <code>{r.reference}</code>
                  <br />
                  {m.inEffect}: {when(r.effective_from)} →{' '}
                  {r.effective_until ? when(r.effective_until) : m.openEnded} · {m.verified}:{' '}
                  {when(r.verified_at)} · {m.knownAt}: {when(r.known_at)}
                  {r.corrects && (
                    <>
                      {' '}
                      · {m.corrects}: <code>{r.corrects}</code>
                    </>
                  )}
                  {dto.superseded.includes(r.record_id) && <> · {m.superseded}</>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

function Calendar({ pro }: { pro: boolean }) {
  const t = useT();
  const c = t.sources.calendar;
  const [symbol, setSymbol] = useState<string | null>(null);
  const result = useQuery({
    queryKey: ['source-calendar', symbol],
    queryFn: ({ signal }) => getCalendarStatus(symbol as string, signal),
    enabled: symbol !== null,
  });
  return (
    <div className="sources-stack">
      {!pro && <p className="sources-note">{c.intro}</p>}
      <SymbolForm label={c.formLabel} onSubmit={setSymbol} />
      {result.isError && <ErrorNote error={result.error} fallback={t.sources.form.lookupError} />}
      {result.data && <CalendarResult dto={result.data} pro={pro} />}
    </div>
  );
}

function CalendarResult({ dto, pro }: { dto: CalendarDto; pro: boolean }) {
  const c = useT().sources.calendar;
  return (
    <section className="sources-card" aria-label={c.resultLabel(dto.symbol)}>
      <h3 data-i18n-exempt>{dto.symbol}</h3>
      <p className={`sources-verdict sources-verdict--${dto.status}`}>{c.status[dto.status]}</p>
      <p className="sources-note">
        {c.source}: {dto.calendar_source_composed ? c.sourcePresent : c.sourceNone}
      </p>
      {pro && (
        <dl className="sources-facts">
          <dt>{c.code}</dt>
          <dd>
            <code>{dto.status}</code>
          </dd>
          <dt>{c.at}</dt>
          <dd>{when(dto.at)}</dd>
          <dt>{c.reason}</dt>
          <ServerText as="dd" text={dto.reason} />
          <dt>{c.sourceLabel}</dt>
          <dd data-i18n-exempt>{dto.source ?? '—'}</dd>
        </dl>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

function Reviews({ pro }: { pro: boolean }) {
  const t = useT();
  const r = t.sources.reviews;
  const [pages, setPages] = useState<number[]>([0]);
  return (
    <div className="sources-stack">
      <section className="sources-card sources-explain" aria-labelledby="sources-process">
        <h3 id="sources-process">{r.howTitle}</h3>
        <p>
          {r.how1}
          <strong>{r.assertion}</strong>
          {r.how1End}
        </p>
        <p>{r.how2}</p>
        {pro && (
          <details className="sources-technical">
            <summary>{t.common.technicalDetails}</summary>
            <p className="sources-note">{r.commandNote}</p>
            <pre className="sources-command">
              python -m app.operator.fact_review submit --id … --symbol … --fact MULTIPLIER --value
              … --reference … --authority EXCHANGE_OFFICIAL --effective-from … --submitted-by …
              {'\n'}
              python -m app.operator.fact_review decide --id … --reviewer … --outcome APPROVED
              --document-checked{'\n'}
              python -m app.operator.fact_review publish --record-id … --underlying … --name …
              --multiplier … --tick-size …
            </pre>
          </details>
        )}
      </section>
      {pages.map((after, index) => (
        <ReviewPage
          key={after}
          after={after}
          pro={pro}
          last={index === pages.length - 1}
          canLoadMore={pages.length * REVIEW_PAGE_SIZE < RETAINED_REVIEWS}
          onMore={(next) => setPages((current) => [...current, next])}
        />
      ))}
    </div>
  );
}

function ReviewPage({
  after,
  pro,
  last,
  canLoadMore,
  onMore,
}: {
  after: number;
  pro: boolean;
  last: boolean;
  canLoadMore: boolean;
  onMore: (next: number) => void;
}) {
  const t = useT();
  const s = t.sources;
  const r = s.reviews;
  const yesNo = useYesNo();
  const page = useQuery({
    queryKey: ['source-reviews', after],
    queryFn: ({ signal }) => getReviewPage(after, signal),
  });
  if (page.isError) return <ErrorNote error={page.error} fallback={r.loadError} />;
  if (!page.data) return <p className="sources-empty">{t.common.loading}</p>;
  const dto: ReviewPageDto = page.data;
  if (after === 0 && dto.items.length === 0) return <p className="sources-empty">{r.empty}</p>;
  return (
    <>
      {after === 0 && <p className="sources-note">{r.total(dto.total)}</p>}
      <ol className="sources-reviews">
        {dto.items.map((item) => (
          <li key={item.submission_id}>
            <p>
              <strong data-i18n-exempt>{item.symbol}</strong> · {r.fact[item.fact]} ={' '}
              {item.claimed_value === null ? '—' : formatDecimal(item.claimed_value)} ·{' '}
              {s.authority[item.authority]}
            </p>
            <p>
              {item.decision
                ? r.reviewer(r.result[item.decision.result], item.decision.reviewer)
                : r.awaiting}
              {item.decision?.refusal_code && (
                <>
                  {' '}
                  · <code>{item.decision.refusal_code}</code>
                </>
              )}
            </p>
            {pro && (
              <p className="sources-hint">
                #{item.sequence} · <code>{item.submission_id}</code> · {r.source}:{' '}
                <code>{item.reference}</code> · {r.origin}: {r.originKind[item.origin]} ·{' '}
                {r.inEffect}: {when(item.effective_from)} →{' '}
                {item.effective_until ? when(item.effective_until) : s.metadata.openEnded} ·{' '}
                {r.submitted}: {when(item.submitted_at)} ({r.asserted},{' '}
                <span data-i18n-exempt>{item.submitted_by}</span>) · {r.journalled}:{' '}
                {when(item.recorded_at)}
                {item.decision && (
                  <>
                    {' '}
                    · {r.decision}: {when(item.decision.decided_at)} · {r.documentChecked}:{' '}
                    {yesNo(item.decision.document_checked)} ·{' '}
                    <code>{item.decision.reviewer_identity}</code>
                  </>
                )}
              </p>
            )}
          </li>
        ))}
      </ol>
      {last && dto.next_after !== null && canLoadMore && (
        <button type="button" onClick={() => onMore(dto.next_after as number)}>
          {r.more}
        </button>
      )}
      {last && dto.next_after !== null && !canLoadMore && (
        <p className="sources-note">{r.cap(RETAINED_REVIEWS)}</p>
      )}
    </>
  );
}
