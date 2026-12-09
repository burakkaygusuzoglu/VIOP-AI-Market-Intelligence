import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { ApiError } from '../api/client';
import {
  analyseLiveSession,
  cancelLiveSession,
  createLiveSession,
  getLiveCapability,
  getLiveSession,
  listLiveSessions,
  listLiveSources,
  openLiveEvents,
  readLiveTimeline,
  removeLiveSession,
  type CreateLivePayload,
  type LiveAnalysisDto,
  type LiveCandleDto,
  type LiveCapabilityDto,
  type LiveEnvelopeDto,
  type LiveSessionDto,
  type LiveSessionListDto,
  type LiveSourceDto,
  type LiveTimeframeDto,
} from '../api/live';
import { mapAnalysis } from '../api/mapAnalysis';
import { FinalActionCard } from '../components/FinalActionCard';
import { ErrorNotice, FeatureOffNotice } from '../components/LiveNotices';
import { ServerText } from '../components/ServerText';
import { TechnicalPanel } from '../components/TechnicalPanel';
import { TimeframeLadder } from '../components/TimeframeLadder';
import { WhyPanel } from '../components/WhyPanel';
import {
  acceptSnapshot,
  anyStale,
  applyEnvelope,
  availableCount,
  initialState,
  labelFor,
  olderPageCursor,
  timelineCategory,
  withOlderEntries,
  withTransport,
  type LiveClientState,
  type TransportEvent,
} from '../domain/live';
import { formatDecimal, formatTimestamp } from '../format/display';
import { useT, type T } from '../i18n';
import type { ExperienceMode } from './AnalysisWorkspace';
import '../components/Live.css';

/**
 * The Live Simulation workspace. Simulated history only.
 *
 * ## What this screen is
 *
 * A stored historical dataset, played through the live streaming backend.
 * Every candle on it is real history somebody uploaded, arriving now. The
 * banner says so in every mode, and no label anywhere calls it a current
 * price, an exchange feed or a live market.
 *
 * ## Nothing starts by itself
 *
 * Opening this screen reads the capability and, only when the feature is
 * switched on, the stored datasets and the sessions already running. It
 * creates no session, opens no stream and runs no analysis; each of those is a
 * button.
 *
 * ## The browser keeps no state of its own about the market
 *
 * Every number shown arrived from the server. The screen decides only which
 * arriving message may replace what is shown - see `domain/live.ts` - and
 * when its own connection was lost, it re-reads the authoritative snapshot
 * rather than trusting the notifications it happened to receive.
 */

export interface LiveScreenProps {
  readonly mode: ExperienceMode;
  /** Optional: the shell's primary navigation already offers Dashboard. */
  readonly onBack?: () => void;
  /** Optional: offered as the working alternative while the feature is off. */
  readonly onOpenReplay?: () => void;
  /** Optional: the next step after a session is running. */
  readonly onOpenShadow?: () => void;
}

type TabId = 'overview' | 'timeframes' | 'analysis' | 'timeline' | 'alerts';

const TABS: readonly TabId[] = ['overview', 'timeframes', 'analysis', 'timeline', 'alerts'];

const RESYNC_DELAY_MS = 1000;
/** New-candle announcements are throttled: a screen reader is not a ticker. */
const ANNOUNCE_INTERVAL_MS = 15000;

type ErrorKey = keyof T['live']['errors'];

interface ScreenError {
  readonly key: ErrorKey;
  readonly cause: unknown;
}

interface Announcement {
  readonly timeframe: string;
  readonly marketTime: string | null;
}

function aborted(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === 'AbortError';
}

function now(): string {
  // Transport log only: when *this browser* saw its connection change. Never
  // shown as, or compared with, a market or server time.
  return new Date().toISOString();
}

export function LiveScreen({ mode, onBack, onOpenReplay, onOpenShadow }: LiveScreenProps) {
  const t = useT();
  const [capability, setCapability] = useState<LiveCapabilityDto | null>(null);
  const [sources, setSources] = useState<readonly LiveSourceDto[]>([]);
  const [sessions, setSessions] = useState<LiveSessionListDto | null>(null);
  const [active, setActive] = useState<LiveClientState | null>(null);
  const [analysis, setAnalysis] = useState<LiveAnalysisDto | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [error, setError] = useState<ScreenError | null>(null);
  const [notice, setNotice] = useState<'streamEnded' | 'connectionLost' | null>(null);
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<TabId>('overview');

  const activeRef = useRef<LiveClientState | null>(null);
  const generation = useRef(0);
  const closeStream = useRef<(() => void) | null>(null);
  const reads = useRef<AbortController | null>(null);
  const analysisAbort = useRef<AbortController | null>(null);
  const resyncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const announced = useRef<{ session: string; seq: number; at: number } | null>(null);

  const commit = useCallback((next: LiveClientState | null) => {
    activeRef.current = next;
    setActive(next);
    if (next === null) {
      announced.current = null;
      return;
    }
    // Announce a newly confirmed candle, politely and at most every few
    // seconds. The first state of a session sets the baseline silently.
    let newest: LiveClientState['timeline'][number] | null = null;
    for (const entry of next.timeline) {
      if (entry.kind === 'CANDLE_CONFIRMED' && (newest === null || entry.seq > newest.seq)) {
        newest = entry;
      }
    }
    if (newest === null) return;
    const previous = announced.current;
    if (previous === null || previous.session !== next.sessionId) {
      announced.current = { session: next.sessionId, seq: newest.seq, at: 0 };
      return;
    }
    if (newest.seq <= previous.seq) return;
    const moment = Date.now();
    if (moment - previous.at < ANNOUNCE_INTERVAL_MS) return;
    announced.current = { session: next.sessionId, seq: newest.seq, at: moment };
    setAnnouncement({ timeframe: newest.timeframe ?? '', marketTime: newest.market_open_time });
  }, []);

  const report = useCallback((key: ErrorKey, cause: unknown) => {
    if (aborted(cause) || !mounted.current) return;
    setError({ key, cause });
  }, []);

  const stopStream = useCallback(() => {
    closeStream.current?.();
    closeStream.current = null;
    if (resyncTimer.current !== null) {
      clearTimeout(resyncTimer.current);
      resyncTimer.current = null;
    }
  }, []);

  const logTransport = useCallback(
    (transport: LiveClientState['transport'], event: TransportEvent) => {
      const current = activeRef.current;
      if (current !== null) commit(withTransport(current, transport, event));
    },
    [commit],
  );

  // ------------------------------------------------------------------
  // The stream and its resynchronisation
  // ------------------------------------------------------------------

  const resyncRef = useRef<() => Promise<void>>(async () => undefined);

  const startStream = useCallback(
    (sessionId: string, after: number, ticket: number) => {
      stopStream();
      closeStream.current = openLiveEvents(sessionId, after, {
        onOpen: () => {
          if (ticket !== generation.current) return;
          logTransport('OPEN', { at: now(), kind: 'OPENED', detail: 'OPENED' });
        },
        onEnvelope: (envelope: LiveEnvelopeDto) => {
          const current = activeRef.current;
          if (current === null) return;
          const { state, action } = applyEnvelope(current, envelope, ticket);
          if (state !== current) commit(state);
          if (action === 'CLOSE') {
            stopStream();
            setNotice('streamEnded');
          } else if (action === 'RESYNC' && ticket === generation.current) {
            void resyncRef.current();
          }
        },
        onTransportLost: () => {
          if (ticket !== generation.current) return;
          logTransport('LOST', { at: now(), kind: 'LOST', detail: 'LOST' });
          setNotice('connectionLost');
          resyncTimer.current = setTimeout(() => void resyncRef.current(), RESYNC_DELAY_MS);
        },
        onInvalid: () => {
          if (ticket !== generation.current) return;
          logTransport('LOST', { at: now(), kind: 'INVALID', detail: 'INVALID' });
          void resyncRef.current();
        },
      });
    },
    [commit, logTransport, stopStream],
  );

  const resync = useCallback(async () => {
    const current = activeRef.current;
    if (current === null) return;
    stopStream();
    reads.current?.abort();
    const controller = new AbortController();
    reads.current = controller;
    const ticket = ++generation.current;
    const sessionId = current.sessionId;
    try {
      const snapshot = await getLiveSession(sessionId, controller.signal);
      const page = await readLiveTimeline(sessionId, current.cursor, controller.signal);
      if (ticket !== generation.current || activeRef.current?.sessionId !== sessionId) return;
      const next = withTransport(
        acceptSnapshot(activeRef.current, snapshot, page, ticket),
        'CONNECTING',
        { at: now(), kind: 'RESYNC', detail: 'RESYNCED' },
      );
      commit(next);
      if (snapshot.lifecycle === 'RUNNING') startStream(sessionId, snapshot.cursor, ticket);
      else commit(withTransport(next, 'CLOSED', { at: now(), kind: 'CLOSED', detail: 'ENDED' }));
    } catch (cause) {
      if (ticket !== generation.current) return;
      if (cause instanceof ApiError && cause.status === 404) {
        if (mounted.current) setError({ key: 'sessionGone', cause: null });
        logTransport('CLOSED', { at: now(), kind: 'CLOSED', detail: 'NOT_FOUND' });
        return;
      }
      report('resync', cause);
      resyncTimer.current = setTimeout(() => void resyncRef.current(), RESYNC_DELAY_MS * 3);
    }
  }, [commit, logTransport, report, startStream, stopStream]);

  resyncRef.current = resync;

  // ------------------------------------------------------------------
  // Opening, switching, creating, cancelling
  // ------------------------------------------------------------------

  const refresh = useCallback(async () => {
    let found: LiveCapabilityDto;
    try {
      found = await getLiveCapability();
    } catch (cause) {
      report('capability', cause);
      return;
    }
    if (!mounted.current) return;
    setCapability(found);
    // A switched-off feature has no datasets or sessions to read: asking would
    // only collect refusals.
    if (found.state !== 'AVAILABLE') return;
    try {
      const [list, running] = await Promise.all([listLiveSources(), listLiveSessions()]);
      if (!mounted.current) return;
      setSources(list.items);
      setSessions(running);
    } catch (cause) {
      report('lists', cause);
    }
  }, [report]);

  const open = useCallback(
    async (sessionId: string) => {
      stopStream();
      reads.current?.abort();
      analysisAbort.current?.abort();
      const controller = new AbortController();
      reads.current = controller;
      const ticket = ++generation.current;
      setError(null);
      setNotice(null);
      setAnalysis(null);
      setAnalysing(false);
      setTab('overview');
      try {
        const snapshot = await getLiveSession(sessionId, controller.signal);
        const page = await readLiveTimeline(sessionId, null, controller.signal);
        if (ticket !== generation.current) return; // another session was chosen meanwhile
        const state = initialState(snapshot, page, ticket);
        if (snapshot.lifecycle === 'RUNNING') {
          commit(state);
          startStream(sessionId, snapshot.cursor, ticket);
        } else {
          commit({ ...state, transport: 'CLOSED' });
        }
      } catch (cause) {
        if (ticket === generation.current) report('open', cause);
      }
    },
    [commit, report, startStream, stopStream],
  );

  const create = useCallback(
    async (payload: CreateLivePayload) => {
      setBusy(true);
      setError(null);
      try {
        const created = await createLiveSession(payload);
        await open(created.id);
        await refresh();
      } catch (cause) {
        report('start', cause);
      } finally {
        if (mounted.current) setBusy(false);
      }
    },
    [open, refresh, report],
  );

  const cancel = useCallback(async () => {
    const current = activeRef.current;
    if (current === null) return;
    setError(null);
    try {
      const snapshot = await cancelLiveSession(current.sessionId);
      const latest = activeRef.current;
      if (latest !== null && latest.sessionId === snapshot.id) {
        commit(acceptSnapshot(latest, snapshot, null, latest.generation));
      }
    } catch (cause) {
      report('cancel', cause);
    }
  }, [commit, report]);

  const leave = useCallback(() => {
    stopStream();
    reads.current?.abort();
    analysisAbort.current?.abort();
    generation.current += 1;
    commit(null);
    setAnalysis(null);
    setNotice(null);
  }, [commit, stopStream]);

  const remove = useCallback(
    async (sessionId: string) => {
      if (activeRef.current?.sessionId === sessionId) leave();
      setError(null);
      try {
        await removeLiveSession(sessionId);
      } catch (cause) {
        report('remove', cause);
      }
      await refresh();
    },
    [leave, refresh, report],
  );

  const analyse = useCallback(async () => {
    const current = activeRef.current;
    if (current === null || analysing) return; // one request at a time
    analysisAbort.current?.abort();
    const controller = new AbortController();
    analysisAbort.current = controller;
    const sessionId = current.sessionId;
    setAnalysing(true);
    setError(null);
    try {
      const result = await analyseLiveSession(sessionId, controller.signal);
      const latest = activeRef.current;
      if (latest === null || latest.sessionId !== sessionId) return; // switched away
      setAnalysis(result);
      commit(acceptSnapshot(latest, result.session, null, latest.generation));
    } catch (cause) {
      if (activeRef.current?.sessionId === sessionId) report('analyse', cause);
    } finally {
      if (mounted.current && activeRef.current?.sessionId === sessionId) setAnalysing(false);
    }
  }, [analysing, commit, report]);

  const loadOlder = useCallback(async () => {
    const current = activeRef.current;
    if (current === null) return;
    const after = olderPageCursor(current, 100);
    if (after === null) return;
    const { sessionId, generation: ticket } = current;
    try {
      const page = await readLiveTimeline(sessionId, after);
      const latest = activeRef.current;
      if (latest !== null) commit(withOlderEntries(latest, page, sessionId, ticket));
    } catch (cause) {
      report('older', cause);
    }
  }, [commit, report]);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
      stopStream();
      reads.current?.abort();
      analysisAbort.current?.abort();
    };
  }, [refresh, stopStream]);

  const enabled = capability?.state === 'AVAILABLE';

  return (
    <div className="live-screen">
      <h2 className="live-screen__title">{t.shell.nav.screens.live}</h2>
      <SimulatedBanner />

      <div className="live-screen__controls">
        {onBack ? (
          <button type="button" onClick={onBack}>
            {t.live.nav.backToDashboard}
          </button>
        ) : null}
        {active !== null && (
          <button
            type="button"
            onClick={() => {
              leave();
              void refresh();
            }}
          >
            {t.live.nav.backToList}
          </button>
        )}
      </div>

      <p className="live-screen__status" role="status" aria-live="polite">
        {notice === null ? '' : t.live.notice[notice]}
      </p>
      <p className="visually-hidden" aria-live="polite" aria-atomic="true">
        {announcement === null
          ? ''
          : t.live.notice.announce(
              announcement.timeframe,
              formatTimestamp(announcement.marketTime),
            )}
      </p>

      {error !== null && <ErrorNotice context={t.live.errors[error.key]} cause={error.cause} />}

      {capability === null && error === null && (
        <p className="live-screen__loading">{t.live.loading}</p>
      )}

      {capability !== null && !enabled && (
        <FeatureOffNotice
          title={t.live.disabled.title}
          body={t.live.disabled.body}
          expected={t.live.disabled.expected}
          next={t.live.disabled.next}
          detail={capability.detail}
          action={
            onOpenReplay ? (
              <button type="button" onClick={onOpenReplay}>
                {t.live.disabled.openReplay}
              </button>
            ) : undefined
          }
        />
      )}

      {enabled && mode === 'BEGINNER' && <BeginnerGuide />}

      {enabled &&
        (active === null ? (
          <>
            <Steps {...(onOpenShadow ? { onOpenShadow } : {})} />
            <SessionList
              sessions={sessions}
              onOpen={(id) => void open(id)}
              onRemove={(id) => void remove(id)}
            />
            <CreateForm sources={sources} capability={capability} busy={busy} onCreate={create} />
          </>
        ) : (
          <Workspace
            mode={mode}
            state={active}
            analysis={
              analysis !== null && analysis.session_id === active.sessionId ? analysis : null
            }
            analysing={analysing}
            tab={tab}
            onTab={setTab}
            onAnalyse={() => void analyse()}
            onCancel={() => void cancel()}
            onRemove={() => void remove(active.sessionId)}
            onResync={() => void resync()}
            onLoadOlder={() => void loadOlder()}
          />
        ))}
    </div>
  );
}

// ----------------------------------------------------------------------
// Always-visible provenance
// ----------------------------------------------------------------------

function SimulatedBanner() {
  const t = useT();
  return (
    <section className="live-screen__banner" role="note" aria-label={t.live.banner.region}>
      <p className="live-screen__banner-title">{t.live.banner.title}</p>
      <p>{t.live.banner.body}</p>
    </section>
  );
}

function BeginnerGuide() {
  const g = useT().live.guide;
  return (
    <section className="live-guide" aria-labelledby="live-guide-heading">
      <h3 id="live-guide-heading">{g.heading}</h3>
      <ul>
        <li>
          <strong>{g.streamTerm}</strong> {g.stream}
        </li>
        <li>
          <strong>{g.connectedTerm}</strong> {g.connected}
        </li>
        <li>
          <strong>{g.confirmedTerm}</strong> {g.confirmed}
        </li>
        <li>
          <strong>{g.formingTerm}</strong> {g.forming}
        </li>
        <li>
          {g.gapBefore} <strong>{g.gapTerm}</strong> {g.gapAfter}
        </li>
        <li>{g.metadata}</li>
        <li>{g.noTrade}</li>
      </ul>
    </section>
  );
}

function Steps({ onOpenShadow }: { readonly onOpenShadow?: () => void }) {
  const s = useT().live.steps;
  return (
    <section className="live-steps" aria-labelledby="live-steps-heading">
      <h3 id="live-steps-heading">{s.heading}</h3>
      <ol className="live-steps__list">
        {s.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ol>
      {onOpenShadow && (
        <button type="button" onClick={onOpenShadow}>
          {s.openShadow}
        </button>
      )}
    </section>
  );
}

// ----------------------------------------------------------------------
// Choosing and starting
// ----------------------------------------------------------------------

function SessionList({
  sessions,
  onOpen,
  onRemove,
}: {
  readonly sessions: LiveSessionListDto | null;
  readonly onOpen: (id: string) => void;
  readonly onRemove: (id: string) => void;
}) {
  const t = useT();
  const s = t.live.sessions;
  const hintId = useId();
  return (
    <section className="live-sessions" aria-labelledby="live-sessions-heading">
      <h3 id="live-sessions-heading">{s.heading}</h3>
      {sessions === null || sessions.items.length === 0 ? (
        <p>{s.empty}</p>
      ) : (
        <>
          <ul className="live-sessions__list">
            {sessions.items.map((item) => (
              <li key={item.id} className="live-session-card">
                <button
                  type="button"
                  className="live-session-card__open"
                  onClick={() => onOpen(item.id)}
                >
                  <span className="live-sessions__label" data-i18n-exempt>
                    {item.instrument_label}
                  </span>
                  <span className="live-session-card__state" data-lifecycle={item.lifecycle}>
                    {item.lifecycle === 'RUNNING' ? s.running : s.ended}
                  </span>
                  <span>{labelFor(t.live.labels.connection, item.connection)}</span>
                  <span className="live-session-card__time">
                    {s.started(formatTimestamp(item.created_at))}
                  </span>
                </button>
                <button
                  type="button"
                  className="live-session-card__remove"
                  aria-describedby={hintId}
                  onClick={() => onRemove(item.id)}
                >
                  {s.remove}
                </button>
              </li>
            ))}
          </ul>
          <p id={hintId} className="live-sessions__capacity">
            {s.removeHint}
          </p>
        </>
      )}
      {sessions !== null && (
        <p className="live-sessions__capacity">{s.capacity(sessions.capacity)}</p>
      )}
    </section>
  );
}

function CreateForm({
  sources,
  capability,
  busy,
  onCreate,
}: {
  readonly sources: readonly LiveSourceDto[];
  readonly capability: LiveCapabilityDto | null;
  readonly busy: boolean;
  readonly onCreate: (payload: CreateLivePayload) => void;
}) {
  const t = useT();
  const c = t.live.create;
  const sourceId = useId();
  const windowId = useId();
  const windowHintId = useId();
  const paceId = useId();
  const [chosen, setChosen] = useState('');
  const [timeframes, setTimeframes] = useState<readonly string[]>([]);
  const [windowCandles, setWindowCandles] = useState(300);
  const [pace, setPace] = useState<CreateLivePayload['pace']>('NORMAL');

  const source = sources.find((item) => item.source_id === chosen) ?? null;
  const limits = capability?.limits ?? null;
  const low = limits?.min_window_candles ?? 50;
  const high = limits?.max_window_candles ?? 1000;
  const ready =
    source !== null &&
    source.streamable &&
    timeframes.length > 0 &&
    windowCandles >= low &&
    windowCandles <= high;

  return (
    <section className="live-create" aria-labelledby="live-create-heading">
      <h3 id="live-create-heading">{c.heading}</h3>
      {sources.length === 0 ? (
        <p>{c.noSources}</p>
      ) : (
        <>
          <label htmlFor={sourceId}>{c.dataset}</label>
          <select
            id={sourceId}
            value={chosen}
            onChange={(event) => {
              setChosen(event.target.value);
              setTimeframes([]);
            }}
          >
            <option value="">{c.select}</option>
            {sources.map((item) => (
              <option key={item.source_id} value={item.source_id} disabled={!item.streamable}>
                {item.instrument_label} · {item.timeframes.map((tf) => tf.timeframe).join(', ')}
                {item.streamable ? '' : ` · ${c.notStreamable}`}
              </option>
            ))}
          </select>
          {source !== null && !source.streamable && source.refusal !== null && (
            <ServerText text={source.refusal} as="p" className="live-create__hint" />
          )}
          <p className="live-create__hint">{c.labelHint}</p>

          {source !== null && source.streamable && (
            <fieldset className="live-create__timeframes">
              <legend>{c.timeframes}</legend>
              {source.timeframes.map((tf) => {
                const id = `live-tf-${tf.timeframe}`;
                return (
                  <span key={tf.timeframe}>
                    <input
                      id={id}
                      type="checkbox"
                      checked={timeframes.includes(tf.timeframe)}
                      onChange={(event) =>
                        setTimeframes((items) =>
                          event.target.checked
                            ? [...items, tf.timeframe]
                            : items.filter((item) => item !== tf.timeframe),
                        )
                      }
                    />
                    <label htmlFor={id}>{c.timeframeOption(tf.timeframe, tf.rows)}</label>
                  </span>
                );
              })}
            </fieldset>
          )}

          <label htmlFor={windowId}>{c.window}</label>
          <input
            id={windowId}
            type="number"
            min={low}
            max={high}
            value={windowCandles}
            aria-describedby={windowHintId}
            onChange={(event) => setWindowCandles(event.target.valueAsNumber || 0)}
          />
          <p id={windowHintId} className="live-create__hint">
            {c.windowRange(low, high)}
          </p>

          <label htmlFor={paceId}>{c.pace}</label>
          <select
            id={paceId}
            value={pace}
            onChange={(event) => setPace(event.target.value as CreateLivePayload['pace'])}
          >
            {(['SLOW', 'NORMAL', 'FAST'] as const).map((value) => (
              <option key={value} value={value}>
                {labelFor(t.live.pace, value)}
              </option>
            ))}
          </select>
          <p className="live-create__hint">{c.paceHint}</p>
          {limits !== null && (
            <p className="live-create__hint">
              {c.limits(limits.max_sessions, Math.round(limits.max_session_seconds / 60))}
            </p>
          )}

          <button
            type="button"
            className="live-create__start"
            disabled={!ready || busy}
            onClick={() =>
              source !== null &&
              onCreate({
                source_id: source.source_id,
                timeframes,
                window_candles: windowCandles,
                pace,
              })
            }
          >
            {busy ? c.starting : c.start}
          </button>
        </>
      )}
    </section>
  );
}

// ----------------------------------------------------------------------
// The workspace
// ----------------------------------------------------------------------

interface WorkspaceProps {
  readonly mode: ExperienceMode;
  readonly state: LiveClientState;
  readonly analysis: LiveAnalysisDto | null;
  readonly analysing: boolean;
  readonly tab: TabId;
  readonly onTab: (tab: TabId) => void;
  readonly onAnalyse: () => void;
  readonly onCancel: () => void;
  readonly onRemove: () => void;
  readonly onResync: () => void;
  readonly onLoadOlder: () => void;
}

function Workspace(props: WorkspaceProps) {
  const t = useT();
  const l = t.live;
  const { state, mode } = props;
  const session = state.session;
  const isPro = mode === 'PRO';
  const running = session.lifecycle === 'RUNNING';
  const tabsId = useId();
  const hintId = useId();

  return (
    <div className="live-workspace">
      <section className="live-workspace__header" aria-labelledby="live-header-heading">
        <h3 id="live-header-heading" data-i18n-exempt>
          {session.identity.instrument_label}
        </h3>
        <ul className="live-chips" aria-label={l.chips.region}>
          <li className="live-chip live-chip--simulated">{l.chips.source}</li>
          <li className="live-chip live-chip--historical">{l.chips.timing}</li>
          <li className="live-chip">{l.chips.contract}</li>
          <li className="live-chip">{l.chips.execution}</li>
        </ul>
        <StatusStrip state={state} />
        {anyStale(session) && (
          <p className="live-workspace__stale" role="alert">
            {l.stale}
          </p>
        )}
        <div className="live-workspace__actions">
          <button
            type="button"
            onClick={props.onCancel}
            disabled={!running}
            aria-describedby={hintId}
          >
            {l.actions.stop}
          </button>
          <button type="button" onClick={props.onRemove} aria-describedby={hintId}>
            {l.actions.remove}
          </button>
          {isPro && (
            <button type="button" onClick={props.onResync}>
              {l.actions.resync}
            </button>
          )}
        </div>
        <p id={hintId} className="live-create__hint">
          {l.actions.hint}
        </p>
        {isPro && (
          <dl className="live-facts">
            <dt>{l.facts.sessionId}</dt>
            <dd>
              <code>{session.id}</code>
            </dd>
            <dt>{l.facts.provider}</dt>
            <dd>
              <code>{session.identity.provider_id}</code>
            </dd>
            <dt>{l.facts.provenance}</dt>
            <dd>
              <code>{session.identity.provenance}</code>
            </dd>
            <dt>{l.facts.timing}</dt>
            <dd>
              <code>{session.identity.market_currency}</code>
            </dd>
            <dt>{l.facts.dataset}</dt>
            <dd>
              <code>{session.identity.source_id}</code>
            </dd>
            <dt>{l.facts.cursor}</dt>
            <dd>
              {state.cursor} / {session.oldest_retained}
            </dd>
            <dt>{l.facts.subscribers}</dt>
            <dd>{session.subscribers}</dd>
            <dt>{l.facts.snapshot}</dt>
            <dd>
              <time dateTime={session.snapshot_at}>{formatTimestamp(session.snapshot_at)}</time>
            </dd>
          </dl>
        )}
      </section>

      <div className="live-tabs" role="tablist" aria-label={l.tabs.region}>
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
            {l.tabs[id]}
          </button>
        ))}
      </div>

      <section
        className="live-panel"
        role="tabpanel"
        id={`${tabsId}-panel-${props.tab}`}
        aria-labelledby={`${tabsId}-tab-${props.tab}`}
      >
        {props.tab === 'overview' && <Overview state={state} isPro={isPro} />}
        {props.tab === 'timeframes' && <Timeframes session={session} isPro={isPro} />}
        {props.tab === 'analysis' && (
          <AnalysisPanel
            session={session}
            analysis={props.analysis}
            analysing={props.analysing}
            isPro={isPro}
            onAnalyse={props.onAnalyse}
          />
        )}
        {props.tab === 'timeline' && (
          <Timeline state={state} isPro={isPro} onLoadOlder={props.onLoadOlder} />
        )}
        {props.tab === 'alerts' && <Alerts session={session} isPro={isPro} />}
      </section>
    </div>
  );
}

/** Connection and usable evidence, side by side - never one green light. */
function StatusStrip({ state }: { readonly state: LiveClientState }) {
  const t = useT();
  const l = t.live;
  const session = state.session;
  const available = availableCount(session);
  return (
    <dl className="live-status">
      <div>
        <dt>{l.status.provider}</dt>
        <dd data-connection={session.connection}>
          {labelFor(l.labels.connection, session.connection)}
        </dd>
      </div>
      <div>
        <dt>{l.status.fit}</dt>
        <dd>
          {available} / {session.timeframes.length}
        </dd>
      </div>
      <div>
        <dt>{l.status.browser}</dt>
        <dd data-transport={state.transport}>{l.labels.transport[state.transport]}</dd>
      </div>
      <div>
        <dt>{l.status.session}</dt>
        <dd>
          {session.lifecycle === 'RUNNING'
            ? l.status.running
            : l.status.ended(labelFor(l.labels.endOrigin, session.end_origin))}
        </dd>
      </div>
    </dl>
  );
}

function CandleFacts({
  candle,
  isPro,
}: {
  readonly candle: LiveCandleDto;
  readonly isPro: boolean;
}) {
  const c = useT().live.candle;
  return (
    <dl className="live-candle">
      <dt>{c.marketTime}</dt>
      <dd>
        <time dateTime={candle.market_open_time}>{formatTimestamp(candle.market_open_time)}</time>
      </dd>
      <dt>{c.ohlc}</dt>
      <dd>
        {formatDecimal(candle.open)} / {formatDecimal(candle.high)} / {formatDecimal(candle.low)} /{' '}
        {formatDecimal(candle.close)}
      </dd>
      <dt>{c.volume}</dt>
      <dd>{formatDecimal(candle.volume)}</dd>
      <dt>{c.received}</dt>
      <dd>
        <time dateTime={candle.received_at}>{formatTimestamp(candle.received_at)}</time>
      </dd>
      {isPro && (
        <>
          <dt>{c.coverageEnd}</dt>
          <dd>
            <code>{candle.market_coverage_end}</code>
          </dd>
          <dt>{c.eventTime}</dt>
          <dd>
            <code>{candle.market_event_time}</code>
          </dd>
          <dt>{c.receivedExact}</dt>
          <dd>
            <code>{candle.received_at}</code>
          </dd>
          <dt>{c.sequence}</dt>
          <dd>{candle.sequence ?? '—'}</dd>
        </>
      )}
    </dl>
  );
}

function Overview({ state, isPro }: { readonly state: LiveClientState; readonly isPro: boolean }) {
  const t = useT();
  const o = t.live.overview;
  const labels = t.live.labels;
  const session = state.session;
  return (
    <div className="live-overview">
      <p className="live-overview__window">
        {o.window} <strong>{formatTimestamp(session.playback.market_window_start)}</strong> –{' '}
        <strong>{formatTimestamp(session.playback.market_window_end)}</strong>. {o.windowNote}
      </p>
      {session.timeframes.map((item) => (
        <section key={item.timeframe} className="live-overview__timeframe">
          <h4>{item.timeframe}</h4>
          <p>
            {o.freshness}: <strong>{labelFor(labels.freshness, item.freshness)}</strong> ·{' '}
            {o.timing}: <strong>{o.historical}</strong> · {o.integrity}:{' '}
            <strong>{labelFor(labels.integrity, item.integrity)}</strong> ·{' '}
            <strong>{labelFor(labels.availability, item.availability)}</strong>
          </p>
          <h5>{o.latest}</h5>
          {item.latest_confirmed === null ? (
            <p>{o.noConfirmed}</p>
          ) : (
            <CandleFacts candle={item.latest_confirmed} isPro={isPro} />
          )}
          <h5>{o.forming}</h5>
          {item.forming === null ? (
            <p>{session.playback.forming_candles_published ? o.noForming : o.noFormingPublished}</p>
          ) : (
            <CandleFacts candle={item.forming} isPro={isPro} />
          )}
        </section>
      ))}
    </div>
  );
}

function ReasonList({ reasons }: { readonly reasons: readonly string[] }) {
  return (
    <ul className="live-reasons">
      {reasons.map((reason) => (
        <ServerText key={reason} text={reason} as="li" />
      ))}
    </ul>
  );
}

function Timeframes({
  session,
  isPro,
}: {
  readonly session: LiveSessionDto;
  readonly isPro: boolean;
}) {
  const t = useT();
  const c = t.live.table;
  const labels = t.live.labels;
  return (
    <div className="live-table__scroll">
      <table className="live-table">
        <caption className="live-table__caption">{c.caption}</caption>
        <thead>
          <tr>
            <th scope="col">{c.timeframe}</th>
            <th scope="col">{c.freshness}</th>
            <th scope="col">{c.integrity}</th>
            <th scope="col">{c.fitness}</th>
            <th scope="col">{c.confirmed}</th>
            <th scope="col">{c.reasons}</th>
            {isPro && <th scope="col">{c.detail}</th>}
          </tr>
        </thead>
        <tbody>
          {session.timeframes.map((item) => (
            <tr key={item.timeframe}>
              <th scope="row">{item.timeframe}</th>
              <td>{labelFor(labels.freshness, item.freshness)}</td>
              <td>{labelFor(labels.integrity, item.integrity)}</td>
              <td>{labelFor(labels.availability, item.availability)}</td>
              <td>{item.closed_count}</td>
              <td>{item.reasons.length === 0 ? '—' : <ReasonList reasons={item.reasons} />}</td>
              {isPro && (
                <td>
                  <ProTimeframe item={item} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ProTimeframe({ item }: { readonly item: LiveTimeframeDto }) {
  const t = useT();
  const p = t.live.pro;
  const yesNo = (value: boolean) => (value ? t.common.yes : t.common.no);
  return (
    <dl className="live-facts live-facts--compact">
      <dt>{p.threshold}</dt>
      <dd>{p.seconds(`${item.freshness_threshold_seconds}`)}</dd>
      <dt>{p.lastSequence}</dt>
      <dd>{item.last_sequence ?? '—'}</dd>
      <dt>{p.missing}</dt>
      <dd>
        {item.missing_sequences} / {yesNo(item.missing_overflowed)}
      </dd>
      <dt>{p.gaps}</dt>
      <dd>
        {item.temporal_gaps} / {item.sequence_mismatches}
      </dd>
      <dt>{p.conflicts}</dt>
      <dd>
        {item.conflicts} / {item.duplicates} / {item.late_fills}
      </dd>
      <dt>{p.awaiting}</dt>
      <dd>
        {yesNo(item.awaiting_continuity)} / {yesNo(item.forming_ahead)}
      </dd>
      <dt>{p.trimmed}</dt>
      <dd>
        {item.trimmed} / {item.unresolved_trimmed}
      </dd>
      <dt>{p.version}</dt>
      <dd>{item.version}</dd>
      <dt>{p.lastEvent}</dt>
      <dd>{formatTimestamp(item.last_market_event_time)}</dd>
      <dt>{p.lastReceipt}</dt>
      <dd>{formatTimestamp(item.last_received_at)}</dd>
    </dl>
  );
}

function AnalysisPanel({
  session,
  analysis,
  analysing,
  isPro,
  onAnalyse,
}: {
  readonly session: LiveSessionDto;
  readonly analysis: LiveAnalysisDto | null;
  readonly analysing: boolean;
  readonly isPro: boolean;
  readonly onAnalyse: () => void;
}) {
  const t = useT();
  const a = t.live.analysis;
  const available = session.analysis.available_timeframes;
  const blocked = session.timeframes.filter((item) => item.availability === 'UNAVAILABLE');
  const current =
    analysis !== null &&
    session.analysis.last_current &&
    session.analysis.last_market_as_of === analysis.market_as_of;
  const model = analysis === null ? null : mapAnalysis(analysis.analysis);

  return (
    <div className="live-analysis">
      <p>{a.intro}</p>
      <button
        type="button"
        onClick={onAnalyse}
        disabled={analysing || available.length === 0}
        aria-describedby="live-analysis-availability"
      >
        {analysing ? a.running : a.run}
      </button>
      <p id="live-analysis-availability">
        {available.length === 0 ? a.none : a.fit(available.join(', '))}
      </p>
      {blocked.length > 0 && (
        <ul className="live-reasons">
          {blocked.map((item) => (
            <li key={item.timeframe}>
              {item.timeframe}:{' '}
              {item.reasons.map((reason, index) => (
                <span key={reason}>
                  {index > 0 ? '; ' : ''}
                  <ServerText text={reason} />
                </span>
              ))}
            </li>
          ))}
        </ul>
      )}

      {analysis !== null && model !== null && (
        <section className="live-analysis__result" aria-labelledby="live-analysis-heading">
          <h4 id="live-analysis-heading">{a.heading}</h4>
          <p className="live-analysis__currency">
            {a.marketAnalysed} <strong>{formatTimestamp(analysis.market_as_of)}</strong>.{' '}
            {a.requestedAt} {formatTimestamp(analysis.requested_at)}. {a.source}
          </p>
          <p className="live-analysis__currentness" data-current={current ? 'yes' : 'no'}>
            {current ? a.current : a.notCurrent}
          </p>
          {analysis.excluded.length > 0 && (
            <>
              <h5>{a.excluded}</h5>
              <ul className="live-reasons">
                {analysis.excluded.map((item) => (
                  <li key={item.timeframe}>
                    {item.timeframe}:{' '}
                    {item.reasons.map((reason, index) => (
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
          <FinalActionCard
            action={model.finalAction}
            systemStatus={model.systemStatus}
            allowedActions={model.allowedActions}
            {...(model.synthesis && model.synthesis.status !== 'SUCCESS'
              ? { detail: model.synthesis.detail }
              : {})}
          />
          <TimeframeLadder readings={model.timeframes} />
          {model.missing.length > 0 && (
            <section aria-labelledby="live-missing-heading">
              <h5 id="live-missing-heading">{a.missing}</h5>
              <ReasonList reasons={model.missing} />
            </section>
          )}
          <WhyPanel explanations={model.why ?? []} showRaw={isPro} />
          {isPro && (
            <>
              <TechnicalPanel panels={model.technical ?? []} showRaw />
              <dl className="live-facts">
                <dt>{a.fromCache}</dt>
                <dd>{analysis.reused ? a.reused : a.fresh}</dd>
                <dt>{a.fingerprint}</dt>
                <dd>
                  <code>
                    {analysis.fingerprint
                      .map((item) => `${item.timeframe}@v${item.version}`)
                      .join(', ')}
                  </code>
                </dd>
                <dt>{a.contractVerified}</dt>
                <dd>{model.context.contractVerified ? t.common.yes : t.common.no}</dd>
              </dl>
            </>
          )}
          <p className="live-analysis__note">{a.note}</p>
        </section>
      )}
    </div>
  );
}

function Timeline({
  state,
  isPro,
  onLoadOlder,
}: {
  readonly state: LiveClientState;
  readonly isPro: boolean;
  readonly onLoadOlder: () => void;
}) {
  const t = useT();
  const tl = t.live.timeline;
  const labels = t.live.labels;
  const entries = [...state.timeline].sort((a, b) => b.seq - a.seq);
  const canLoadOlder = olderPageCursor(state, 100) !== null;
  const oldestShown = entries[entries.length - 1]?.seq;
  const newestShown = entries[0]?.seq;
  return (
    <div className="live-timeline">
      {state.timelineGap && (
        <p className="live-timeline__gap" role="note">
          {tl.gap}
        </p>
      )}
      {entries.length === 0 ? (
        <p>{tl.empty}</p>
      ) : (
        <ol className="live-timeline__list" aria-label={tl.region}>
          {entries.map((entry) => (
            <li key={entry.seq} data-kind={entry.kind}>
              <span className="live-timeline__category">
                {labels.category[timelineCategory(entry.kind)]}
              </span>
              <span className="live-timeline__label">
                {labelFor(labels.timeline, entry.kind)}
                {entry.timeframe !== null ? ` · ${entry.timeframe}` : ''}
                {entry.backfill ? ` · ${tl.backfill}` : ''}
              </span>
              {entry.market_open_time !== null && (
                <span>{tl.market(formatTimestamp(entry.market_open_time))}</span>
              )}
              <span>{tl.recorded(formatTimestamp(entry.recorded_at))}</span>
              {isPro && (
                <code className="live-timeline__raw">
                  #{entry.seq} {entry.code}
                  {entry.before !== null ? ` ${entry.before} → ${entry.after ?? ''}` : ''}
                  {entry.sequence !== null ? ` seq=${entry.sequence}` : ''}
                </code>
              )}
            </li>
          ))}
        </ol>
      )}
      <p className="live-timeline__range">
        {tl.range(
          entries.length,
          oldestShown === undefined ? '' : `${oldestShown}`,
          newestShown === undefined ? '' : `${newestShown}`,
          state.session.oldest_retained,
          state.session.cursor,
        )}
      </p>
      {canLoadOlder && (
        <button type="button" onClick={onLoadOlder}>
          {tl.loadOlder}
        </button>
      )}

      <section className="live-transport" aria-labelledby="live-transport-heading">
        <h4 id="live-transport-heading">{tl.transportHeading}</h4>
        <p>{tl.transportNote}</p>
        {state.lastHeartbeatAt !== null && (
          <p>{tl.heartbeat(formatTimestamp(state.lastHeartbeatAt))}</p>
        )}
        <ol>
          {[...state.transportLog].reverse().map((event, index) => (
            <li key={`${event.at}-${index}`}>{t.live.transportEvent[event.detail]}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function Alerts({ session, isPro }: { readonly session: LiveSessionDto; readonly isPro: boolean }) {
  const t = useT();
  const al = t.live.alerts;
  return (
    <div className="live-alerts">
      <p>{al.intro}</p>
      {session.alerts.length === 0 ? (
        <p>{al.none}</p>
      ) : (
        <ul>
          {session.alerts.map((alert) => (
            <li key={`${alert.kind}-${alert.timeframe ?? 'all'}`} data-alert={alert.kind}>
              <strong>{labelFor(t.live.labels.alert, alert.kind)}</strong>
              {alert.timeframe !== null ? ` · ${alert.timeframe}` : ''}
              {isPro && (
                <>
                  {' · '}
                  <code>{alert.kind}</code>
                  {' · '}
                  <ServerText text={alert.detail} />
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {Object.keys(session.rejection_counts).length > 0 && (
        <>
          <h4>{al.rejected}</h4>
          <ul>
            {Object.entries(session.rejection_counts).map(([code, count]) => (
              <li key={code}>
                <code>{code}</code>: {count}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
