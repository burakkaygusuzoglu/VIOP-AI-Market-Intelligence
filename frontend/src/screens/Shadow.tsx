import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { getLiveSession, listLiveSessions, type LiveSessionListDto } from '../api/live';
import {
  cancelShadowRun,
  createShadowRun,
  getShadowCapability,
  getShadowRun,
  listShadowRuns,
  readShadowJournal,
  readShadowOutcomes,
  type CreateShadowPayload,
  type ShadowCapabilityDto,
  type ShadowDevelopmentDto,
  type ShadowEntryDto,
  type ShadowOutcomeDto,
  type ShadowRunDto,
} from '../api/shadow';
import { ErrorNotice, FeatureOffNotice } from '../components/LiveNotices';
import { ServerText } from '../components/ServerText';
import {
  JOURNAL_PAGE,
  OUTCOME_PAGE,
  MAX_HELD_RUNS,
  RUN_PAGE,
  decisionsOf,
  describeEntry,
  developmentParts,
  emptyJournal,
  heldSummary,
  isSuperseded,
  labelOf,
  newAttemptKey,
  outcomeCounts,
  supersededBoundaries,
  whyNoDevelopment,
  withPage,
  withRunPage,
  type HeldJournal,
} from '../domain/shadow';
import { formatDecimal, formatTimestamp } from '../format/display';
import { useT, type T } from '../i18n';
import type { ExperienceMode } from './AnalysisWorkspace';
import '../components/Live.css';
import '../components/Shadow.css';

/**
 * The Shadow research workspace. Observation only.
 *
 * ## What this screen is
 *
 * A place to watch what a registered strategy *would have decided* while a
 * stored historical dataset plays through the live stream, and where price
 * went afterwards. It places no order, opens no paper position and shows no
 * profit - there is no profit to show, because nothing here was a trade.
 *
 * ## Nothing starts by itself
 *
 * Opening it reads the capability and, only when Shadow Mode is switched on,
 * the run history and the live sessions. It creates no run; that is a button,
 * and the button carries an attempt key so a double-click or a retried request
 * cannot make two.
 *
 * ## A late answer cannot land on the wrong run
 *
 * Choosing a run takes a new generation ticket and aborts the previous reads.
 * Every page, refresh and outcome response is applied only if its ticket is
 * still current - so a slow journal page for run A never appears under run B,
 * and an old page never overwrites a newer one.
 */

export interface ShadowScreenProps {
  readonly mode: ExperienceMode;
  /** Optional: the shell's primary navigation already offers Dashboard. */
  readonly onBack?: () => void;
  /** Optional: offered as the working alternative while the feature is off. */
  readonly onOpenReplay?: () => void;
  /** Optional: where a session to observe is started. */
  readonly onOpenLive?: () => void;
}

type Tab = 'overview' | 'decisions' | 'evidence' | 'outcomes' | 'history';

const TABS: readonly Tab[] = ['overview', 'decisions', 'evidence', 'outcomes', 'history'];

type RunningSession = LiveSessionListDto['items'][number];

type ErrorKey = keyof T['shadow']['errors'];

interface ScreenError {
  readonly key: ErrorKey;
  readonly cause: unknown;
}

type Notice =
  | { readonly kind: 'loading' }
  | { readonly kind: 'opened'; readonly label: string }
  | { readonly kind: 'stopped' }
  | { readonly kind: 'started' };

interface OutcomesHeld {
  readonly runId: string;
  readonly ticket: number;
  readonly items: readonly ShadowOutcomeDto[];
  readonly total: number;
  readonly nextAfter: number | null;
}

function aborted(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === 'AbortError';
}

export function ShadowScreen({ mode, onBack, onOpenReplay, onOpenLive }: ShadowScreenProps) {
  const t = useT();
  const [capability, setCapability] = useState<ShadowCapabilityDto | null>(null);
  const [runs, setRuns] = useState<readonly ShadowRunDto[]>([]);
  const [runTotal, setRunTotal] = useState(0);
  const [sessions, setSessions] = useState<readonly RunningSession[]>([]);
  const [run, setRun] = useState<ShadowRunDto | null>(null);
  const [journal, setJournal] = useState<HeldJournal | null>(null);
  const [outcomes, setOutcomes] = useState<OutcomesHeld | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState<ScreenError | null>(null);
  const [busy, setBusy] = useState(false);

  // The generation of the *selected run*. Every read tied to a run carries it.
  const generation = useRef(0);
  const reads = useRef<AbortController | null>(null);
  const runRef = useRef<ShadowRunDto | null>(null);
  runRef.current = run;

  const report = useCallback((key: ErrorKey, cause: unknown) => {
    if (aborted(cause)) return;
    setError({ key, cause });
  }, []);

  const refreshLists = useCallback(async () => {
    let found: ShadowCapabilityDto;
    try {
      found = await getShadowCapability();
    } catch (cause) {
      report('capability', cause);
      return;
    }
    setCapability(found);
    // Switched off: there is no history and nothing to observe, so nothing
    // else is asked for.
    if (!found.available) return;
    try {
      const history = await listShadowRuns(0, RUN_PAGE);
      setRuns(history.items);
      setRunTotal(history.total);
    } catch (cause) {
      report('lists', cause);
    }
    try {
      const live = await listLiveSessions();
      setSessions(live.items.filter((item) => item.lifecycle === 'RUNNING'));
    } catch {
      setSessions([]); // no live workspace here means no session to watch
    }
  }, [report]);

  useEffect(() => {
    void refreshLists();
    return () => reads.current?.abort();
  }, [refreshLists]);

  /** Choose a run: new ticket, abort the old reads, load its first page. */
  const openRun = useCallback(
    async (runId: string) => {
      reads.current?.abort();
      const controller = new AbortController();
      reads.current = controller;
      const ticket = ++generation.current;
      setError(null);
      setSelectedKey(null);
      setOutcomes(null);
      setNotice({ kind: 'loading' });
      try {
        const [found, page] = await Promise.all([
          getShadowRun(runId, controller.signal),
          readShadowJournal(runId, 0, JOURNAL_PAGE, controller.signal),
        ]);
        if (ticket !== generation.current) return; // another run was chosen meanwhile
        setRun(found);
        setJournal(withPage(emptyJournal(runId, ticket), page, runId, ticket));
        setNotice({ kind: 'opened', label: found.instrument_label });
      } catch (cause) {
        if (ticket === generation.current) {
          report('open', cause);
          setNotice(null);
        }
      }
    },
    [report],
  );

  const loadOlderRuns = useCallback(async () => {
    try {
      const page = await listShadowRuns(runs.length, RUN_PAGE);
      setRuns((held) => withRunPage(held, page.items));
      setRunTotal(page.total);
    } catch (cause) {
      report('older', cause);
    }
  }, [runs.length, report]);

  const loadMore = useCallback(async () => {
    const held = journal;
    if (held === null || held.nextAfter === null) return;
    const { runId, ticket, nextAfter } = held;
    try {
      const page = await readShadowJournal(runId, nextAfter, JOURNAL_PAGE, reads.current?.signal);
      setJournal((current) =>
        current === null ? current : withPage(current, page, runId, ticket),
      );
    } catch (cause) {
      if (ticket === generation.current) report('page', cause);
    }
  }, [journal, report]);

  const loadOutcomes = useCallback(
    async (after: number) => {
      const current = runRef.current;
      if (current === null) return;
      const ticket = generation.current;
      const runId = current.run_id;
      try {
        const page = await readShadowOutcomes(runId, after, OUTCOME_PAGE, reads.current?.signal);
        if (ticket !== generation.current || page.run_id !== runId) return;
        setOutcomes((held) => {
          const base =
            held !== null && held.runId === runId && held.ticket === ticket && after > 0
              ? held.items
              : [];
          const known = new Set(base.map((item) => item.outcome_key));
          return {
            runId,
            ticket,
            items: [...base, ...page.items.filter((item) => !known.has(item.outcome_key))],
            total: page.total,
            nextAfter: page.items.length === 0 ? null : page.next_after,
          };
        });
      } catch (cause) {
        if (ticket === generation.current) report('outcomes', cause);
      }
    },
    [report],
  );

  useEffect(() => {
    if (tab !== 'outcomes' || run === null) return;
    if (outcomes !== null && outcomes.runId === run.run_id) return;
    void loadOutcomes(0);
  }, [tab, run, outcomes, loadOutcomes]);

  const cancel = useCallback(async () => {
    const current = runRef.current;
    if (current === null) return;
    const ticket = generation.current;
    setBusy(true);
    try {
      const ended = await cancelShadowRun(current.run_id);
      if (ticket !== generation.current) return;
      setRun(ended);
      setNotice({ kind: 'stopped' });
      void refreshLists();
    } catch (cause) {
      if (ticket === generation.current) report('stop', cause);
    } finally {
      setBusy(false);
    }
  }, [refreshLists, report]);

  const create = useCallback(
    async (payload: CreateShadowPayload): Promise<boolean> => {
      setBusy(true);
      setError(null);
      try {
        const created = await createShadowRun(payload);
        setNotice({ kind: 'started' });
        await refreshLists();
        await openRun(created.run_id);
        setTab('overview');
        return true;
      } catch (cause) {
        report('start', cause);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [openRun, refreshLists, report],
  );

  const closeRun = useCallback(() => {
    reads.current?.abort();
    generation.current += 1;
    setRun(null);
    setJournal(null);
    setOutcomes(null);
    setSelectedKey(null);
    setTab('overview');
    void refreshLists();
  }, [refreshLists]);

  const enabled = capability !== null && capability.available;
  const selected =
    journal?.entries.find(
      (entry) => entry.decision_key === selectedKey && entry.kind === 'DECISION',
    ) ?? null;

  const noticeText =
    notice === null
      ? ''
      : notice.kind === 'opened'
        ? t.shadow.notice.opened(notice.label)
        : t.shadow.notice[notice.kind];

  return (
    <div className="live-screen shadow-screen">
      <h2 className="live-screen__title">{t.shell.nav.screens.shadow}</h2>
      <ShadowBanner />

      <div className="live-screen__controls">
        {onBack ? (
          <button type="button" onClick={onBack}>
            {t.shadow.nav.backToDashboard}
          </button>
        ) : null}
        {run !== null && (
          <button type="button" onClick={closeRun}>
            {t.shadow.nav.backToList}
          </button>
        )}
      </div>

      <p className="live-screen__status" role="status" aria-live="polite">
        {noticeText}
      </p>
      {error !== null && <ErrorNotice context={t.shadow.errors[error.key]} cause={error.cause} />}

      {capability === null && error === null && (
        <p className="live-screen__loading">{t.shadow.loading}</p>
      )}

      {capability !== null && !capability.available && (
        <FeatureOffNotice
          title={t.shadow.disabled.title}
          body={t.shadow.disabled.body}
          expected={t.shadow.disabled.expected}
          next={t.shadow.disabled.next}
          detail={capability.reason}
          action={
            onOpenReplay ? (
              <button type="button" onClick={onOpenReplay}>
                {t.shadow.disabled.openReplay}
              </button>
            ) : undefined
          }
        />
      )}

      {enabled && mode === 'BEGINNER' && <BeginnerGuide />}

      {enabled && <CapabilityFacts capability={capability} />}

      {enabled &&
        (run === null || journal === null ? (
          <>
            <Steps {...(onOpenLive ? { onOpenLive } : {})} />
            <RunHistory
              runs={runs}
              total={runTotal}
              onOpen={(id) => void openRun(id)}
              onMore={() => void loadOlderRuns()}
              isPro={mode === 'PRO'}
            />
            <CreateForm
              capability={capability}
              sessions={sessions}
              busy={busy}
              onCreate={create}
              {...(onOpenLive ? { onOpenLive } : {})}
            />
          </>
        ) : (
          <Workspace
            mode={mode}
            run={run}
            journal={journal}
            outcomes={outcomes !== null && outcomes.runId === run.run_id ? outcomes : null}
            runs={runs}
            runTotal={runTotal}
            selected={selected}
            tab={tab}
            busy={busy}
            onTab={setTab}
            onSelect={(key) => {
              setSelectedKey(key);
              setTab('evidence');
            }}
            onLoadMore={() => void loadMore()}
            onMoreOutcomes={() => {
              if (outcomes?.nextAfter != null) void loadOutcomes(outcomes.nextAfter);
            }}
            onRefresh={() => void openRun(run.run_id)}
            onCancel={() => void cancel()}
            onOpen={(id) => void openRun(id)}
            onMoreRuns={() => void loadOlderRuns()}
          />
        ))}
    </div>
  );
}

// ----------------------------------------------------------------------
// Always-visible truth
// ----------------------------------------------------------------------

function ShadowBanner() {
  const b = useT().shadow.banner;
  return (
    <section className="live-screen__banner" aria-labelledby="shadow-banner-title">
      <p id="shadow-banner-title" className="live-screen__banner-title">
        {b.title}
      </p>
      <p>{b.body}</p>
    </section>
  );
}

function BeginnerGuide() {
  const g = useT().shadow.guide;
  return (
    <section className="shadow-guide" aria-labelledby="shadow-guide-title">
      <h3 id="shadow-guide-title">{g.heading}</h3>
      <ul>
        {g.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

function Steps({ onOpenLive }: { readonly onOpenLive?: () => void }) {
  const s = useT().shadow.steps;
  return (
    <section className="live-steps" aria-labelledby="shadow-steps-heading">
      <h3 id="shadow-steps-heading">{s.heading}</h3>
      <ol className="live-steps__list">
        {s.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ol>
      {onOpenLive && (
        <button type="button" onClick={onOpenLive}>
          {s.openLive}
        </button>
      )}
    </section>
  );
}

function CapabilityFacts({ capability }: { readonly capability: ShadowCapabilityDto }) {
  const m = useT().shadow;
  return (
    <>
      <ul className="live-chips" aria-label={m.chips.region}>
        <li className="live-chip live-chip--simulated">{m.chips.source}</li>
        <li className="live-chip live-chip--historical">{m.chips.timing}</li>
        <li className="live-chip">{m.chips.execution}</li>
        <li className="live-chip">
          {m.chips.financial}{' '}
          {capability.financial_metadata_available
            ? m.chips.financialPossible
            : m.chips.financialUnavailable}
        </li>
      </ul>
      {!capability.financial_metadata_available && (
        <section className="live-screen__notice shadow-sizing" aria-labelledby="shadow-sizing">
          <h3 id="shadow-sizing">{m.sizing.title}</h3>
          <p>{m.sizing.body}</p>
        </section>
      )}
    </>
  );
}

// ----------------------------------------------------------------------
// Choosing and creating a run
// ----------------------------------------------------------------------

function RunHistory({
  runs,
  total,
  onOpen,
  onMore,
  isPro,
}: {
  readonly runs: readonly ShadowRunDto[];
  readonly total: number;
  readonly onOpen: (runId: string) => void;
  readonly onMore: () => void;
  readonly isPro: boolean;
}) {
  const m = useT().shadow;
  const h = m.history;
  const capped = runs.length >= MAX_HELD_RUNS && runs.length < total;
  return (
    <section className="shadow-history" aria-labelledby="shadow-history-title">
      <h3 id="shadow-history-title">{h.heading}</h3>
      {runs.length === 0 ? (
        <p>{h.empty}</p>
      ) : (
        <>
          <p>
            {h.showing(runs.length, total)}
            {capped && ` ${h.capped}`}
          </p>
          <ul className="shadow-history__list">
            {runs.map((item) => (
              <li key={item.run_id}>
                <button type="button" onClick={() => onOpen(item.run_id)}>
                  <span data-i18n-exempt>{item.instrument_label}</span> ·{' '}
                  <span data-i18n-exempt>{h.version(item.strategy_id, item.strategy_version)}</span>{' '}
                  · {labelOf(m.labels.completeness, item.completeness)}
                </button>
                <span className="shadow-muted">
                  {' '}
                  {h.started}{' '}
                  <time dateTime={item.started_at}>{formatTimestamp(item.started_at)}</time>
                </span>
                {isPro && <code className="shadow-code"> · {item.run_id}</code>}
              </li>
            ))}
          </ul>
          {runs.length < total && !capped && (
            <button type="button" onClick={onMore}>
              {h.loadOlder}
            </button>
          )}
        </>
      )}
    </section>
  );
}

type Tf = CreateShadowPayload['driver'];
const ALL_TIMEFRAMES: readonly Tf[] = ['5M', '15M', '1H', '1D'];

function CreateForm({
  capability,
  sessions,
  busy,
  onCreate,
  onOpenLive,
}: {
  readonly capability: ShadowCapabilityDto | null;
  readonly sessions: readonly RunningSession[];
  readonly busy: boolean;
  readonly onCreate: (payload: CreateShadowPayload) => Promise<boolean>;
  readonly onOpenLive?: () => void;
}) {
  const sh = useT().shadow;
  const c = sh.create;
  const formId = useId();
  const [sessionId, setSessionId] = useState('');
  const [offered, setOffered] = useState<readonly Tf[]>([]);
  const [driver, setDriver] = useState<Tf | ''>('');
  const [strategy, setStrategy] = useState('');
  const [withAnalysis, setWithAnalysis] = useState(false);
  // One key per intended run: a retry or a double-click reuses it, so the
  // server answers with the run it already made rather than a second one.
  const attempt = useRef(newAttemptKey());

  const choices = (capability?.strategies ?? []).flatMap((item) =>
    item.versions.map((version) => `${item.strategy_id}@${version}`),
  );

  useEffect(() => {
    if (sessionId === '') {
      setOffered([]);
      return;
    }
    const controller = new AbortController();
    getLiveSession(sessionId, controller.signal)
      .then((session) => {
        const found = session.timeframes
          .map((item) => item.timeframe)
          .filter((value): value is Tf => (ALL_TIMEFRAMES as readonly string[]).includes(value));
        setOffered(found);
        setDriver((current) => (current !== '' && found.includes(current) ? current : ''));
      })
      .catch(() => setOffered([]));
    return () => controller.abort();
  }, [sessionId]);

  const renew = () => {
    attempt.current = newAttemptKey(); // different rules are a different attempt
  };

  const ready = sessionId !== '' && driver !== '' && strategy !== '' && !busy;

  return (
    <form
      className="shadow-create"
      aria-labelledby={`${formId}-title`}
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        const [strategyId = '', version = ''] = strategy.split('@');
        void onCreate({
          session_id: sessionId,
          strategy_id: strategyId,
          strategy_version: version,
          driver,
          timeframes: [driver],
          analysis_evidence: withAnalysis,
          attempt_key: attempt.current,
        }).then((created) => {
          if (created) renew();
        });
      }}
    >
      <h3 id={`${formId}-title`}>{c.heading}</h3>
      {sessions.length === 0 ? (
        <div className="shadow-create__empty" role="note">
          <p>{c.noSessions}</p>
          {onOpenLive && (
            <button type="button" onClick={onOpenLive}>
              {sh.steps.openLive}
            </button>
          )}
        </div>
      ) : null}
      <label htmlFor={`${formId}-session`}>{c.session}</label>
      <select
        id={`${formId}-session`}
        value={sessionId}
        onChange={(event) => {
          setSessionId(event.target.value);
          renew();
        }}
      >
        <option value="">{c.select}</option>
        {sessions.map((item) => (
          <option key={item.id} value={item.id}>
            {item.instrument_label} ({item.id})
          </option>
        ))}
      </select>

      <label htmlFor={`${formId}-strategy`}>{c.strategy}</label>
      <select
        id={`${formId}-strategy`}
        value={strategy}
        onChange={(event) => {
          setStrategy(event.target.value);
          renew();
        }}
      >
        <option value="">{c.select}</option>
        {choices.map((value) => (
          <option key={value} value={value} data-i18n-exempt>
            {value.replace('@', ' · ')}
          </option>
        ))}
      </select>

      <label htmlFor={`${formId}-driver`}>{c.driver}</label>
      <select
        id={`${formId}-driver`}
        value={driver}
        disabled={offered.length === 0}
        onChange={(event) => {
          setDriver(event.target.value as Tf | '');
          renew();
        }}
      >
        <option value="">{offered.length === 0 ? c.selectSessionFirst : c.select}</option>
        {offered.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>

      <div className="shadow-create__check">
        <input
          id={`${formId}-analysis`}
          type="checkbox"
          checked={withAnalysis}
          onChange={(event) => {
            setWithAnalysis(event.target.checked);
            renew();
          }}
        />
        <label htmlFor={`${formId}-analysis`}>{c.withAnalysis}</label>
      </div>

      <p className="shadow-muted">{c.note}</p>
      <button type="submit" disabled={!ready}>
        {busy ? c.starting : c.start}
      </button>
    </form>
  );
}

// ----------------------------------------------------------------------
// The workspace
// ----------------------------------------------------------------------

interface WorkspaceProps {
  readonly mode: ExperienceMode;
  readonly run: ShadowRunDto;
  readonly journal: HeldJournal;
  readonly outcomes: OutcomesHeld | null;
  readonly runs: readonly ShadowRunDto[];
  readonly runTotal: number;
  readonly selected: ShadowEntryDto | null;
  readonly tab: Tab;
  readonly busy: boolean;
  readonly onTab: (tab: Tab) => void;
  readonly onSelect: (decisionKey: string) => void;
  readonly onLoadMore: () => void;
  readonly onMoreOutcomes: () => void;
  readonly onRefresh: () => void;
  readonly onCancel: () => void;
  readonly onOpen: (runId: string) => void;
  readonly onMoreRuns: () => void;
}

function Workspace(props: WorkspaceProps) {
  const m = useT().shadow;
  const { run, mode } = props;
  const isPro = mode === 'PRO';
  const tabsId = useId();
  const hintId = useId();
  const contested = supersededBoundaries(props.journal.entries);

  return (
    <div className="live-workspace">
      <section className="live-workspace__header" aria-labelledby="shadow-run-heading">
        <h3 id="shadow-run-heading" data-i18n-exempt>
          {m.run.title(run.instrument_label, run.strategy_id, run.strategy_version)}
        </h3>
        <dl className="live-status">
          <div>
            <dt>{m.run.status}</dt>
            <dd data-completeness={run.completeness}>
              {labelOf(m.labels.completeness, run.completeness)}
            </dd>
          </div>
          {run.end_reason !== null && (
            <div>
              <dt>{m.run.endReason}</dt>
              <dd>{labelOf(m.labels.endReason, run.end_reason)}</dd>
            </div>
          )}
          <div>
            <dt>{m.run.range}</dt>
            <dd>
              {formatTimestamp(run.first_boundary)} → {formatTimestamp(run.last_boundary)}
            </dd>
          </div>
        </dl>
        <div className="live-workspace__actions">
          <button type="button" onClick={props.onRefresh}>
            {m.run.refresh}
          </button>
          <button
            type="button"
            onClick={props.onCancel}
            disabled={run.status !== 'OBSERVING' || props.busy}
            aria-describedby={hintId}
          >
            {m.run.stop}
          </button>
        </div>
        <p id={hintId} className="live-create__hint">
          {m.run.stopHint}
        </p>
        {isPro && (
          <dl className="live-facts">
            <dt>{m.facts.runId}</dt>
            <dd>
              <code>{run.run_id}</code>
            </dd>
            <dt>{m.facts.configuration}</dt>
            <dd>
              <code>{run.configuration}</code>
            </dd>
            <dt>{m.facts.provenance}</dt>
            <dd>
              <code>{run.provenance}</code>
            </dd>
            <dt>{m.facts.timing}</dt>
            <dd>
              <code>{run.market_currency}</code>
            </dd>
            <dt>{m.facts.dataset}</dt>
            <dd>
              <code>{run.source_id}</code>
            </dd>
            <dt>{m.facts.timeframes}</dt>
            <dd>
              {run.driver} / {run.required_timeframes.join(', ')}
            </dd>
            <dt>{m.facts.startEnd}</dt>
            <dd>
              {formatTimestamp(run.started_at)} / {formatTimestamp(run.ended_at)}
            </dd>
            {run.failure_code !== null && (
              <>
                <dt>{m.facts.errorCode}</dt>
                <dd>
                  <code>{run.failure_code}</code>
                </dd>
              </>
            )}
          </dl>
        )}
      </section>

      <div className="live-tabs" role="tablist" aria-label={m.tabs.region}>
        {TABS.map((id, index) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`${tabsId}-tab-${id}`}
            aria-selected={props.tab === id}
            aria-controls={`${tabsId}-panel-${id}`}
            tabIndex={props.tab === id ? 0 : -1}
            onClick={() => props.onTab(id)}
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
              props.onTab(next);
              document.getElementById(`${tabsId}-tab-${next}`)?.focus();
            }}
          >
            {m.tabs[id]}
          </button>
        ))}
      </div>

      <section
        className="live-panel"
        role="tabpanel"
        id={`${tabsId}-panel-${props.tab}`}
        aria-labelledby={`${tabsId}-tab-${props.tab}`}
      >
        {props.tab === 'overview' && <Overview run={run} journal={props.journal} />}
        {props.tab === 'decisions' && (
          <Decisions
            run={run}
            journal={props.journal}
            contested={contested}
            isPro={isPro}
            onSelect={props.onSelect}
            onLoadMore={props.onLoadMore}
          />
        )}
        {props.tab === 'evidence' && (
          <Evidence
            run={run}
            entry={props.selected}
            superseded={props.selected !== null && isSuperseded(props.selected, contested)}
            isPro={isPro}
          />
        )}
        {props.tab === 'outcomes' && (
          <Outcomes held={props.outcomes} isPro={isPro} onMore={props.onMoreOutcomes} />
        )}
        {props.tab === 'history' && (
          <RunHistory
            runs={props.runs}
            total={props.runTotal}
            onOpen={props.onOpen}
            onMore={props.onMoreRuns}
            isPro={isPro}
          />
        )}
      </section>
    </div>
  );
}

/** A development in words; the server's reason is kept as its own text. */
function Development({ development }: { readonly development: ShadowDevelopmentDto }) {
  const m = useT().shadow;
  const parts = developmentParts(development, m);
  return (
    <span>
      {parts.label}
      {parts.reason !== null && (
        <>
          {': '}
          {parts.reasonMissing ? parts.reason : <ServerText text={parts.reason} />}
        </>
      )}
    </span>
  );
}

function DevelopmentOrWhy({
  entry,
  run,
}: {
  readonly entry: ShadowEntryDto;
  readonly run: ShadowRunDto;
}) {
  const m = useT().shadow;
  return entry.development !== null ? (
    <Development development={entry.development} />
  ) : (
    <>{whyNoDevelopment(entry, run, m)}</>
  );
}

function Overview({ run, journal }: { readonly run: ShadowRunDto; readonly journal: HeldJournal }) {
  const m = useT().shadow;
  const o = m.overview;
  const counts = outcomeCounts(journal.entries);
  const decisions = decisionsOf(journal.entries);
  return (
    <div className="live-overview">
      <p>
        {run.status === 'OBSERVING' ? o.observing : o.processed(run.observations)} {o.answers}
      </p>
      <p className="shadow-muted">{heldSummary(journal, m)}</p>
      {decisions.length === 0 ? (
        <p role="note">{run.status === 'OBSERVING' ? o.waiting : o.empty}</p>
      ) : (
        <table className="shadow-table">
          <caption>{o.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{o.decision}</th>
              <th scope="col">{o.count}</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(counts).map(([outcome, count]) => (
              <tr key={outcome}>
                <th scope="row">{labelOf(m.labels.outcome, outcome)}</th>
                <td>{count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Decisions({
  run,
  journal,
  contested,
  isPro,
  onSelect,
  onLoadMore,
}: {
  readonly run: ShadowRunDto;
  readonly journal: HeldJournal;
  readonly contested: readonly string[];
  readonly isPro: boolean;
  readonly onSelect: (key: string) => void;
  readonly onLoadMore: () => void;
}) {
  const m = useT().shadow;
  const d = m.decisions;
  if (journal.entries.length === 0) {
    return <p role="note">{d.empty}</p>;
  }
  return (
    <div className="live-timeline">
      <p className="shadow-muted">{heldSummary(journal, m)}</p>
      <ol className="shadow-journal">
        {journal.entries.map((entry) => {
          const superseded = isSuperseded(entry, contested);
          return (
            <li
              key={entry.sequence}
              className={entry.kind === 'OPERATIONAL' ? 'shadow-journal__operational' : undefined}
            >
              <span className="shadow-journal__when">
                {entry.market_boundary !== null ? (
                  <time dateTime={entry.market_boundary}>
                    {formatTimestamp(entry.market_boundary)}
                  </time>
                ) : (
                  d.operational
                )}
              </span>{' '}
              <strong>{describeEntry(entry, m)}</strong>
              {superseded && <span className="shadow-flag"> · {d.corrected}</span>}
              {entry.kind === 'DECISION' && (
                <>
                  {' '}
                  <span className="shadow-muted">
                    {labelOf(m.labels.financial, entry.financial_state)}
                  </span>
                  {entry.outcome === 'ENTRY_INTENT' && (
                    <span className="shadow-muted">
                      {' · '}
                      <DevelopmentOrWhy entry={entry} run={run} />
                    </span>
                  )}{' '}
                  <button type="button" onClick={() => onSelect(entry.decision_key)}>
                    {d.showEvidence}
                  </button>
                </>
              )}
              {entry.kind === 'OPERATIONAL' && entry.reason !== '' && (
                <span className="shadow-muted">
                  {' — '}
                  <ServerText text={entry.reason} />
                </span>
              )}
              {isPro && (
                <code className="shadow-code">
                  {' '}
                  #{entry.sequence} · {entry.decision_key.slice(0, 12)}
                </code>
              )}
            </li>
          );
        })}
      </ol>
      {journal.nextAfter !== null && (
        <button type="button" onClick={onLoadMore}>
          {d.loadMore(JOURNAL_PAGE)}
        </button>
      )}
    </div>
  );
}

function Evidence({
  run,
  entry,
  superseded,
  isPro,
}: {
  readonly run: ShadowRunDto;
  readonly entry: ShadowEntryDto | null;
  readonly superseded: boolean;
  readonly isPro: boolean;
}) {
  const t = useT();
  const m = t.shadow;
  const e = m.evidence;
  if (entry === null) {
    return <p role="note">{e.select}</p>;
  }
  const evidence = entry.evidence;
  const unsized =
    entry.financial_state === 'METADATA_UNAVAILABLE' || entry.financial_state === 'NOT_CONFIGURED';
  return (
    <div className="live-analysis">
      <h4>
        {describeEntry(entry, m)} —{' '}
        {entry.market_boundary !== null ? formatTimestamp(entry.market_boundary) : '—'}
      </h4>
      {superseded && (
        <p className="live-workspace__stale" role="note">
          {e.superseded}
        </p>
      )}
      {entry.reason !== '' && <ServerText text={entry.reason} as="p" />}
      <dl className="live-facts">
        <dt>{e.financial}</dt>
        <dd>
          {labelOf(m.labels.financial, entry.financial_state)}
          {unsized && <span className="shadow-muted shadow-block">{m.sizing.short}</span>}
        </dd>
        {entry.risk_reason !== null && (
          <>
            <dt>{e.risk}</dt>
            <ServerText text={entry.risk_reason} as="dd" />
          </>
        )}
        {entry.entry !== null && (
          <>
            <dt>{e.entryStop}</dt>
            <dd>
              {formatDecimal(entry.entry.intended_entry)} / {formatDecimal(entry.entry.stop)}
            </dd>
            <dt>{e.targets}</dt>
            <dd>{entry.entry.targets.map(([price]) => formatDecimal(price)).join(', ')}</dd>
            <dt>{e.approved}</dt>
            <dd>
              {entry.entry.approved_quantity === null
                ? e.notApproved
                : e.approvedQuantity(`${entry.entry.approved_quantity}`)}
            </dd>
          </>
        )}
        <dt>{e.development}</dt>
        <dd>
          <DevelopmentOrWhy entry={entry} run={run} />
        </dd>
      </dl>
      {evidence !== null && (
        <>
          <h5>{e.used}</h5>
          <p>{evidence.included.length > 0 ? evidence.included.join(', ') : t.common.none}</p>
          {evidence.excluded.length > 0 && (
            <>
              <h5>{e.excluded}</h5>
              <ul>
                {evidence.excluded.map((item) => (
                  <li key={item.timeframe}>
                    {item.timeframe}:{' '}
                    {item.reasons.length === 0
                      ? e.noReason
                      : item.reasons.map((reason, index) => (
                          <span key={reason}>
                            {index > 0 ? '; ' : ''}
                            <ServerText text={reason} />
                          </span>
                        ))}
                  </li>
                ))}
              </ul>
            </>
          )}
          {(evidence.regime !== null || evidence.setup_quality !== null) && (
            <p>
              {e.regime}: <code>{evidence.regime ?? '—'}</code> · {e.suitability}:{' '}
              <code>{evidence.suitability ?? '—'}</code> · {e.setupQuality}:{' '}
              <code>{evidence.setup_quality ?? '—'}</code>
            </p>
          )}
          {isPro && (
            <dl className="live-facts">
              <dt>{e.connection}</dt>
              <dd>
                <code>{evidence.connection}</code>
              </dd>
              <dt>{e.bars}</dt>
              <dd>{evidence.bars_available}</dd>
              {evidence.readings.map((reading) => (
                <FragmentReading key={reading.timeframe} reading={reading} />
              ))}
              <dt>{e.fingerprint}</dt>
              <dd>
                <code>{entry.input_fingerprint ?? '—'}</code>
              </dd>
              <dt>{e.decisionId}</dt>
              <dd>
                <code>
                  {entry.decision_key} / #{entry.sequence}
                </code>
              </dd>
              <dt>{e.recorded}</dt>
              <dd>{formatTimestamp(entry.recorded_at)}</dd>
            </dl>
          )}
        </>
      )}
    </div>
  );
}

function FragmentReading({
  reading,
}: {
  readonly reading: NonNullable<ShadowEntryDto['evidence']>['readings'][number];
}) {
  const e = useT().shadow.evidence;
  return (
    <>
      <dt>{e.indicators(reading.timeframe)}</dt>
      <dd>
        EMA {e.fast} {formatDecimal(reading.ema_fast)} · EMA {e.slow}{' '}
        {formatDecimal(reading.ema_slow)} · RSI {formatDecimal(reading.rsi)} · ATR{' '}
        {formatDecimal(reading.atr)} · ADX {formatDecimal(reading.adx)}
      </dd>
    </>
  );
}

function Outcomes({
  held,
  isPro,
  onMore,
}: {
  readonly held: OutcomesHeld | null;
  readonly isPro: boolean;
  readonly onMore: () => void;
}) {
  const m = useT().shadow;
  const o = m.outcomes;
  if (held === null) return <p role="status">{o.loading}</p>;
  if (held.items.length === 0) {
    return <p role="note">{o.empty}</p>;
  }
  return (
    <div className="live-timeline">
      <p>
        {o.intro} {o.showing(held.items.length, held.total)}
      </p>
      <ol className="shadow-journal">
        {held.items.map((item) => (
          <li key={item.outcome_key}>
            <span className="shadow-journal__when">
              {o.boundary}{' '}
              <time dateTime={item.decision_boundary}>
                {formatTimestamp(item.decision_boundary)}
              </time>
            </span>{' '}
            <strong>{labelOf(m.labels.development, item.development.state)}</strong>
            {item.development.state === 'OBSERVED' && (
              <span> — {labelOf(m.labels.level, item.development.event)}</span>
            )}
            {item.development.unresolved_reason !== null && (
              <span className="shadow-muted">
                {' — '}
                <ServerText text={item.development.unresolved_reason} />
              </span>
            )}
            {item.development.ambiguous && <span className="shadow-flag"> · {o.ambiguous}</span>}
            <span className="shadow-muted">
              {' · '}
              {o.candles(item.development.candles_observed)}
              {item.development.event_at !== null &&
                `, ${o.event(formatTimestamp(item.development.event_at))}`}
            </span>
            {isPro && (
              <code className="shadow-code">
                {' '}
                · {o.best} {formatDecimal(item.development.best_price)} / {o.worst}{' '}
                {formatDecimal(item.development.worst_price)} · {item.development.rules} · #
                {item.sequence}
              </code>
            )}
          </li>
        ))}
      </ol>
      {held.nextAfter !== null && held.items.length < held.total && (
        <button type="button" onClick={onMore}>
          {o.loadMore(OUTCOME_PAGE)}
        </button>
      )}
    </div>
  );
}
