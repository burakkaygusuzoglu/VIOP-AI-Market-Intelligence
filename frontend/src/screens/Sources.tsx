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
  type CapabilityStatus,
  type MetadataDto,
  type MetadataQuery,
  type ReviewPageDto,
  type SourceAuthority,
  type SourceCategory,
} from '../api/sources';
import type { ExperienceMode } from '../components/AnalysisDashboard';
import '../components/Sources.css';

/**
 * The source-verification and provider-capability workspace (Phase 15 Part 2B).
 *
 * Read-only by construction. The backend exposes no route that submits,
 * approves or verifies a fact - this application has no authentication, so a
 * reviewer name typed into a browser would prove nothing - and so this screen
 * has no such control either. Where a person would expect a "Verify" button,
 * it explains the local operator process instead.
 *
 * Beginner and Pro show the same statuses; Pro adds the codes, references,
 * timestamps and flags behind them. Every word of status arrives from the
 * server: nothing here decides that a source is available or a fact current.
 */

type Tab = 'overview' | 'sources' | 'metadata' | 'calendar' | 'reviews';

const TABS: readonly Tab[] = ['overview', 'sources', 'metadata', 'calendar', 'reviews'];

const TAB_LABEL: Record<Tab, string> = {
  overview: 'Overview',
  sources: 'Sources',
  metadata: 'Contract metadata',
  calendar: 'Session calendar',
  reviews: 'Review history',
};

const CATEGORY_LABEL: Record<SourceCategory, string> = {
  MARKET_DATA: 'Market data (prices)',
  CONTRACT_METADATA: 'Contract metadata',
  OPEN_INTEREST: 'Open interest',
  NEWS: 'News',
  MARKET_BREADTH: 'Market breadth',
  SESSION_CALENDAR: 'Session calendar',
};

const CATEGORY_HINT: Record<SourceCategory, string> = {
  MARKET_DATA: 'Prices and volume. Requires a licensed data provider.',
  CONTRACT_METADATA:
    'Multiplier, tick size, expiry. No calculation uses them unless verified from an official document.',
  OPEN_INTEREST: 'The number of open contracts. It cannot be derived from trading volume.',
  NEWS: 'A licensed news feed. No invented headline is ever shown.',
  MARKET_BREADTH: 'Advancing/declining distribution. Requires a defined universe and denominator.',
  SESSION_CALENDAR:
    'Trading hours, holidays, special sessions. Without a verified record no session claim is made.',
};

const CAPABILITY_LABEL: Record<CapabilityStatus, string> = {
  NOT_CONFIGURED: 'Not configured',
  NOT_LICENSED: 'Not licensed',
  UNAVAILABLE: 'Unavailable',
  AVAILABLE: 'Available',
  STALE: 'Stale',
};

const VERDICT_LABEL: Record<string, string> = {
  USABLE: 'A verified record applies',
  MISSING: 'No verified record',
  WRONG_CONTRACT: 'The record belongs to another contract',
  NOT_AUTHORITATIVE: 'The source is not authoritative',
  NOT_IN_EFFECT: 'No record in effect on this date',
  NOT_YET_KNOWN: 'The system did not yet know this record at that date',
  STALE: 'Verification is out of date; it must be re-verified',
  EXPIRED: 'The contract has expired',
  CONFLICTING: 'Sources conflict — no value was chosen',
};

const FIELD_LABEL: Record<MetadataDto['fields'][number]['name'], string> = {
  multiplier: 'Multiplier',
  tick_size: 'Tick size',
  tick_value: 'Tick value',
  expiry_date: 'Expiry date',
  initial_margin: 'Initial margin',
  maintenance_margin: 'Maintenance margin',
};

const FIELD_STATE_LABEL: Record<MetadataDto['fields'][number]['state'], string> = {
  VERIFIED: 'Verified',
  MISSING: 'Not stated in the record',
  NOT_REVIEWABLE: 'Cannot be verified in this version',
  UNAVAILABLE: 'Unknown',
};

const AUTHORITY_LABEL: Record<SourceAuthority, string> = {
  EXCHANGE_OFFICIAL: 'Official exchange document',
  LICENSED_PROVIDER: 'Licensed provider',
  SECONDARY: 'Secondary source (not authoritative)',
  UNKNOWN: 'Unknown source (not authoritative)',
};

const RESULT_LABEL: Record<'APPROVED' | 'REJECTED' | 'REFUSED', string> = {
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  REFUSED: 'Approval request refused at the boundary',
};

const CHECK_LABEL: Record<keyof MetadataDto['checks'], string> = {
  source_claims_value: 'A source states a value',
  operator_examined_evidence: 'The operator declared they examined the document',
  source_authority_assessed: 'Source authority was assessed',
  applicable_to_contract: 'The record belongs to this contract',
  applicable_at_market_time: 'The record is in effect at the requested market time',
  known_by_requested_time: 'The system knew the record by that time',
  current: 'Verification is current',
  financial_use_enabled: 'Usable in financial calculations',
};

/** The most review entries this screen keeps in memory at once. */
const RETAINED_REVIEWS = 200;

function yesNo(value: boolean): string {
  return value ? 'Yes' : 'No';
}

function when(iso: string | null): string {
  return iso ?? '—';
}

export interface SourcesScreenProps {
  readonly mode: ExperienceMode;
  /** Optional: the shell's primary navigation already offers Dashboard. */
  readonly onBack?: () => void;
}

export function SourcesScreen({ mode, onBack }: SourcesScreenProps) {
  const [tab, setTab] = useState<Tab>('overview');
  const pro = mode === 'PRO';
  const capabilities = useQuery({
    queryKey: ['source-capabilities'],
    queryFn: ({ signal }) => getSourceCapabilities(signal),
  });

  return (
    <div className="sources-screen">
      <section className="sources-banner" role="note" aria-label="Source status notice">
        <p className="sources-banner__title">DATA SOURCES AND VERIFICATION — READ ONLY</p>
        <p>
          <strong>No real exchange data provider is connected</strong> in this deployment. No live
          exchange price is shown. Verified contract metadata is <strong>not used</strong> in
          financial calculations; the Risk Engine makes its own decision.
        </p>
      </section>

      <div className="sources-screen__row">
        {onBack ? (
          <button type="button" onClick={onBack}>
            Back to dashboard
          </button>
        ) : null}
        <h2 className="sources-screen__heading">Data Sources</h2>
      </div>

      <div className="sources-tabs" role="tablist" aria-label="Source views">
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
            {TAB_LABEL[name]}
          </button>
        ))}
      </div>

      <p className="visually-hidden" role="status" aria-live="polite">
        {capabilities.isLoading
          ? 'Loading source status.'
          : capabilities.data
            ? `Showing ${TAB_LABEL[tab]}. No real data provider is connected.`
            : ''}
      </p>

      {capabilities.isError && (
        <p className="sources-error" role="alert">
          {capabilities.error instanceof Error
            ? capabilities.error.message
            : 'Source status could not be read.'}
        </p>
      )}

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
  if (!dto) return <p className="sources-empty">Loading…</p>;
  const unavailable = dto.categories.filter((c) => c.status !== 'AVAILABLE');
  return (
    <div className="sources-grid">
      <section className="sources-card" aria-labelledby="sources-deployment">
        <h3 id="sources-deployment">This deployment</h3>
        <dl className="sources-facts">
          <dt>Real data provider</dt>
          <dd>Not connected</dd>
          <dt>Simulated historical stream</dt>
          <dd>{dto.deployment.simulated_market_data ? 'On (not exchange data)' : 'Off'}</dd>
          <dt>Session calendar source</dt>
          <dd>{dto.deployment.calendar_source_composed ? 'Present' : 'None'}</dd>
          <dt>Financial use</dt>
          <dd>DISABLED</dd>
          <dt>Verified contract records</dt>
          <dd>{dto.journal.records}</dd>
        </dl>
        {pro && (
          <p className="sources-code">
            market_data_provider={dto.deployment.market_data_provider} · verification_writes=
            {dto.deployment.verification_writes} · reviewer_identity=
            {dto.deployment.reviewer_identity}
          </p>
        )}
      </section>

      {!pro && (
        <section className="sources-card sources-explain" aria-labelledby="sources-why">
          <h3 id="sources-why">Why does this matter?</h3>
          <ul>
            <li>
              <strong>Price data and contract metadata are different things.</strong> A price feed
              does not state a contract&apos;s multiplier or tick size; those are verified
              separately from the exchange&apos;s official documents.
            </li>
            <li>
              <strong>A wrong multiplier produces a wrong result that looks right.</strong> So
              unverified information never enters any risk or position calculation.
            </li>
            <li>
              <strong>Without a session calendar there is no session claim.</strong> The system
              never guesses trading hours; without a verified record it says &quot;unknown&quot;.
            </li>
            <li>
              <strong>No live exchange price is shown,</strong> because no licensed provider is
              connected. The live monitoring screen only plays back stored historical data.
            </li>
          </ul>
        </section>
      )}

      <section className="sources-card" aria-labelledby="sources-missing">
        <h3 id="sources-missing">Sources currently unavailable</h3>
        <ul className="sources-list">
          {unavailable.map((c) => (
            <li key={c.category}>
              <span className="sources-list__name">{CATEGORY_LABEL[c.category]}</span>
              <span className={`sources-status sources-status--${c.status}`}>
                {CAPABILITY_LABEL[c.status]}
              </span>
              {pro && <code className="sources-code">{c.status}</code>}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Categories({ dto, pro }: { dto: CapabilitiesDto | undefined; pro: boolean }) {
  if (!dto) return <p className="sources-empty">Loading…</p>;
  const flags = ['configured', 'licensed', 'connected', 'available', 'fresh', 'verified'] as const;
  const flagLabel: Record<(typeof flags)[number], string> = {
    configured: 'Configured',
    licensed: 'Licensed',
    connected: 'Connected',
    available: 'Data arriving',
    fresh: 'Fresh',
    verified: 'Verified record',
  };
  return (
    <div className="sources-table-wrap">
      <table className="sources-table">
        <caption>
          Each category is assessed separately. &quot;Configured&quot;, &quot;licensed&quot;,
          &quot;connected&quot; and &quot;fresh&quot; are not the same thing.
        </caption>
        <thead>
          <tr>
            <th scope="col">Category</th>
            <th scope="col">Status</th>
            {pro &&
              flags.map((f) => (
                <th key={f} scope="col">
                  {flagLabel[f]}
                </th>
              ))}
            {pro && <th scope="col">Adapter in this build</th>}
          </tr>
        </thead>
        <tbody>
          {dto.categories.map((c) => (
            <tr key={c.category}>
              <th scope="row">
                {CATEGORY_LABEL[c.category]}
                {!pro && <span className="sources-hint">{CATEGORY_HINT[c.category]}</span>}
              </th>
              <td>
                <span className={`sources-status sources-status--${c.status}`}>
                  {CAPABILITY_LABEL[c.status]}
                </span>
                {pro && <span className="sources-hint">{c.reason}</span>}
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
  const id = useId();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const symbol = value.trim();
    if (!SYMBOL_PATTERN.test(symbol)) {
      setError(
        'A symbol may contain only letters, digits, dots, underscores and hyphens (at most 32).',
      );
      return;
    }
    setError(null);
    onSubmit(symbol);
  };
  return (
    <form className="sources-form" onSubmit={submit} aria-label={label}>
      <label htmlFor={id}>Contract symbol</label>
      <input id={id} value={value} onChange={(e) => setValue(e.target.value)} maxLength={32} />
      {extra}
      <button type="submit">Look up</button>
      {error && (
        <p className="sources-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function Metadata({ pro }: { pro: boolean }) {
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
        label="Contract metadata lookup"
        onSubmit={(symbol) =>
          setQuery(
            day
              ? { symbol, appliesAt: `${day}T12:00:00Z`, retrospective }
              : { symbol, retrospective },
          )
        }
        extra={
          <>
            <label htmlFor={dayId}>Market date (UTC, optional)</label>
            <input id={dayId} type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            <label className="sources-check" htmlFor={retroId}>
              <input
                id={retroId}
                type="checkbox"
                checked={retrospective}
                onChange={(e) => setRetrospective(e.target.checked)}
              />
              Look back (with what is known today)
            </label>
          </>
        }
      />
      {result.isError && (
        <p className="sources-error" role="alert">
          {result.error instanceof Error
            ? result.error.message
            : 'The lookup could not be completed.'}
        </p>
      )}
      {result.data && <MetadataResult dto={result.data} pro={pro} />}
      {!query && (
        <p className="sources-empty">
          Enter a contract symbol. The system derives no value from the symbol; it only shows
          records published for that contract in the verification journal.
        </p>
      )}
    </div>
  );
}

function MetadataResult({ dto, pro }: { dto: MetadataDto; pro: boolean }) {
  return (
    <section className="sources-card" aria-label={`${dto.symbol} contract metadata`}>
      <h3>{dto.symbol}</h3>
      <p className={`sources-verdict sources-verdict--${dto.verdict}`}>
        {VERDICT_LABEL[dto.verdict] ?? dto.verdict}
        {pro && <code className="sources-code"> {dto.verdict}</code>}
      </p>
      <p className="sources-note">
        {dto.retrospective
          ? 'Retrospective view: what is known today about that period. It does not mean the system knew this at that date.'
          : `As known: the records the system held as of ${when(dto.known_by)}.`}
      </p>
      <p className="sources-note">Financial use: DISABLED. The Risk Engine keeps its own veto.</p>
      {pro && <p className="sources-hint">{dto.reason}</p>}

      <div className="sources-table-wrap">
        <table className="sources-table">
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Status</th>
              <th scope="col">Value</th>
              {pro && <th scope="col">Source</th>}
              {pro && <th scope="col">Verified at</th>}
            </tr>
          </thead>
          <tbody>
            {dto.fields.map((f) => (
              <tr key={f.name}>
                <th scope="row">{FIELD_LABEL[f.name]}</th>
                <td>{FIELD_STATE_LABEL[f.state]}</td>
                <td>{f.value ?? '—'}</td>
                {pro && <td>{f.source ?? '—'}</td>}
                {pro && <td>{when(f.verified_at)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dto.conflicts.length > 0 && (
        <div className="sources-conflicts" role="note" aria-label="Source conflicts">
          <h4>Conflicts</h4>
          <ul>
            {dto.conflicts.map((c) => (
              <li key={`${c.fact}-${c.chosen_record}-${c.other_record}`}>
                {c.fact}: {c.chosen_record} = {c.chosen_value} / {c.other_record} = {c.other_value}
                {pro && <span className="sources-hint"> — {c.resolution}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {pro && (
        <>
          <h4>Separate checks</h4>
          <ul className="sources-checks">
            {(Object.keys(CHECK_LABEL) as (keyof MetadataDto['checks'])[]).map((key) => (
              <li key={key}>
                {CHECK_LABEL[key]}: <strong>{yesNo(dto.checks[key])}</strong>
              </li>
            ))}
          </ul>
          <h4>Records ({dto.records.length})</h4>
          {dto.records.length === 0 ? (
            <p className="sources-empty">No record has been published for this contract.</p>
          ) : (
            <ul className="sources-records">
              {dto.records.map((r) => (
                <li key={r.record_id}>
                  <code>{r.record_id}</code> · {AUTHORITY_LABEL[r.authority]} · {r.reference}
                  <br />
                  In effect: {r.effective_from} → {r.effective_until ?? 'open-ended'} · Verified:{' '}
                  {r.verified_at} · Known to the system: {when(r.known_at)}
                  {r.corrects && <> · Corrects record: {r.corrects}</>}
                  {dto.superseded.includes(r.record_id) && <> · (corrected, not in use)</>}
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
  const [symbol, setSymbol] = useState<string | null>(null);
  const result = useQuery({
    queryKey: ['source-calendar', symbol],
    queryFn: ({ signal }) => getCalendarStatus(symbol as string, signal),
    enabled: symbol !== null,
  });
  return (
    <div className="sources-stack">
      {!pro && (
        <p className="sources-note">
          Trading hours, holidays and special sessions change with exchange announcements. The
          system never guesses them; without a verified calendar record the answer is
          &quot;unknown&quot;, and data gaps in live monitoring are not counted as session breaks.
        </p>
      )}
      <SymbolForm label="Session calendar lookup" onSubmit={setSymbol} />
      {result.isError && (
        <p className="sources-error" role="alert">
          {result.error instanceof Error
            ? result.error.message
            : 'The lookup could not be completed.'}
        </p>
      )}
      {result.data && <CalendarResult dto={result.data} pro={pro} />}
    </div>
  );
}

const SESSION_LABEL: Record<CalendarDto['status'], string> = {
  IN_SESSION: 'In session',
  OUT_OF_SESSION: 'Out of session',
  UNAVAILABLE: 'Unknown — no verified calendar',
};

function CalendarResult({ dto, pro }: { dto: CalendarDto; pro: boolean }) {
  return (
    <section className="sources-card" aria-label={`${dto.symbol} session status`}>
      <h3>{dto.symbol}</h3>
      <p className={`sources-verdict sources-verdict--${dto.status}`}>
        {SESSION_LABEL[dto.status]}
      </p>
      <p className="sources-note">
        Calendar source: {dto.calendar_source_composed ? 'present' : 'none in this deployment'}
      </p>
      {pro && (
        <dl className="sources-facts">
          <dt>Code</dt>
          <dd>{dto.status}</dd>
          <dt>At</dt>
          <dd>{dto.at}</dd>
          <dt>Reason</dt>
          <dd>{dto.reason}</dd>
          <dt>Source</dt>
          <dd>{dto.source ?? '—'}</dd>
        </dl>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------

function Reviews({ pro }: { pro: boolean }) {
  const [pages, setPages] = useState<number[]>([0]);
  return (
    <div className="sources-stack">
      <section className="sources-card sources-explain" aria-labelledby="sources-process">
        <h3 id="sources-process">How is a fact verified?</h3>
        <p>
          This application has no authentication, so no approval can be given from the browser.
          Verification is done with a local command by an operator who has access to the server: the
          operator opens the official document, checks the value, the contract, the effective date
          and the publisher, and declares this explicitly. The reviewer name is an{' '}
          <strong>assertion</strong>, not proof of identity.
        </p>
        <p>
          Information uploaded by CSV is never treated as verified, and an official-looking link
          grants no authority on its own. Records are never deleted or changed; a correction is a
          new record.
        </p>
        {pro && (
          <pre className="sources-command">
            python -m app.operator.fact_review submit --id … --symbol … --fact MULTIPLIER --value …
            --reference … --authority EXCHANGE_OFFICIAL --effective-from … --submitted-by …{'\n'}
            python -m app.operator.fact_review decide --id … --reviewer … --outcome APPROVED
            --document-checked{'\n'}
            python -m app.operator.fact_review publish --record-id … --underlying … --name …
            --multiplier … --tick-size …
          </pre>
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
  const page = useQuery({
    queryKey: ['source-reviews', after],
    queryFn: ({ signal }) => getReviewPage(after, signal),
  });
  if (page.isError)
    return (
      <p className="sources-error" role="alert">
        {page.error instanceof Error ? page.error.message : 'The review history could not be read.'}
      </p>
    );
  if (!page.data) return <p className="sources-empty">Loading…</p>;
  const dto: ReviewPageDto = page.data;
  if (after === 0 && dto.items.length === 0)
    return <p className="sources-empty">There are no verification entries yet.</p>;
  return (
    <>
      {after === 0 && <p className="sources-note">{dto.total} submission(s) in total.</p>}
      <ol className="sources-reviews">
        {dto.items.map((item) => (
          <li key={item.submission_id}>
            <p>
              <strong>{item.symbol}</strong> · {item.fact} = {item.claimed_value ?? '—'} ·{' '}
              {AUTHORITY_LABEL[item.authority]}
            </p>
            <p>
              {item.decision
                ? `${RESULT_LABEL[item.decision.result]} — reviewer (asserted): ${item.decision.reviewer}`
                : 'Awaiting decision'}
              {item.decision?.refusal_code && (
                <>
                  {' '}
                  · <code>{item.decision.refusal_code}</code>
                </>
              )}
            </p>
            {pro && (
              <p className="sources-hint">
                #{item.sequence} · {item.submission_id} · source: {item.reference} · origin:{' '}
                {item.origin} · in effect: {when(item.effective_from)} →{' '}
                {item.effective_until ?? 'open-ended'} · submitted: {item.submitted_at} (asserted,{' '}
                {item.submitted_by}) · journalled: {item.recorded_at}
                {item.decision && (
                  <>
                    {' '}
                    · decision: {item.decision.decided_at} · document checked:{' '}
                    {yesNo(item.decision.document_checked)} · {item.decision.reviewer_identity}
                  </>
                )}
              </p>
            )}
          </li>
        ))}
      </ol>
      {last && dto.next_after !== null && canLoadMore && (
        <button type="button" onClick={() => onMore(dto.next_after as number)}>
          Show more
        </button>
      )}
      {last && dto.next_after !== null && !canLoadMore && (
        <p className="sources-note">
          At most {RETAINED_REVIEWS} entries are kept on screen; use the operator command&apos;s
          history output for all of them.
        </p>
      )}
    </>
  );
}
