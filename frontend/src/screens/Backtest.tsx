import { SyntheticDemoBadge } from '../components/ResearchDemo';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  abandonBacktestRun,
  createBacktestRun,
  getBacktestRun,
  listBacktestPositions,
  listBacktestRuns,
  listDatasets,
  listStrategies,
  readBacktestPerformance,
  readCapability,
  readPositionEvents,
  readTrace,
  type BacktestDatasetDto,
  type BacktestEventListDto,
  type BacktestPerformanceDto,
  type BacktestPositionDto,
  type BacktestRunDto,
  type BacktestRunSummaryDto,
  type BacktestTraceDto,
  type CapabilityDto,
  type CreateBacktestPayload,
  type StrategyDto,
} from '../api/backtest';
import { PerformanceOverview } from '../components/PerformanceOverview';
import { ServerText } from '../components/ServerText';
import { useDeployment } from '../components/deploymentContext';
import { formatDecimal, formatTimestamp, MISSING_DISPLAY } from '../format/display';
import { parseLocalizedDecimal } from '../format/input';
import { useT } from '../i18n';
import type { ExperienceMode } from './AnalysisWorkspace';
import { labelOf, parameterLabel, parameterValue, simulationValue } from './researchLabels';
import { ErrorNotice, Pager, TechFacts } from './researchShared';
import '../components/Backtest.css';

/**
 * The backtesting workspace. Simulation only.
 *
 * ## Nothing on this screen is calculated here
 *
 * Every figure rendered below arrived as a string from an endpoint. There is
 * no arithmetic on money in this file - no sum, no ratio, no percentage, no
 * net from a gross. A metric the backend reports as unavailable is shown as
 * unavailable, with its reason, and an unmodelled fee produces no net figure
 * at all rather than one equal to the gross. Numbers are only re-written in
 * the reader's number format; their digits are the server's.
 *
 * ## A run's status is the only thing that says a result is final
 *
 * A PENDING run has counts - it was created, and something may have stopped
 * part-way - and those counts are not a result. The screen keys off
 * `results_are_final`, which the server derives from the status alone, so a
 * half-finished run can never be dressed as a report.
 *
 * ## A slow answer cannot overwrite a newer one
 *
 * Selecting runs quickly puts several reads in flight. Each selection takes a
 * ticket and an `AbortController`: starting a read aborts the previous one, and
 * a response is written to state only if its ticket is still the newest.
 *
 * ## What the strategy form does not offer
 *
 * The reference strategy's parameters are pinned in code. The catalogue says
 * so, and the form renders them read-only rather than as inputs the backend
 * would ignore. There is no optimiser, no parameter sweep and no ranking.
 *
 * ## A deployment that cannot price a trade offers no run
 *
 * When the capability says simulated trades cannot be priced, every run would
 * be refused. The form is therefore not offered; the reason and the working
 * alternatives are, and the server's code stays under technical details.
 */

export interface BacktestScreenProps {
  readonly mode: ExperienceMode;
}

type Tab = 'configure' | 'history' | 'results' | 'trace' | 'positions';

const TABS: readonly Tab[] = ['configure', 'history', 'results', 'trace', 'positions'];

const TRACE_PAGE = 25;
const POSITION_PAGE = 25;
const RUN_PAGE = 20;

function newKey(): string {
  return `bt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** A count from the server in the reader's number format. */
function count(value: number): string {
  return formatDecimal(String(value));
}

export function BacktestScreen({ mode }: BacktestScreenProps) {
  const t = useT();
  const b = t.backtest;
  const pro = mode === 'PRO';
  const formId = useId();

  const [tab, setTab] = useState<Tab>('configure');
  const [capability, setCapability] = useState<CapabilityDto | null>(null);
  const [strategies, setStrategies] = useState<readonly StrategyDto[]>([]);
  const [datasets, setDatasets] = useState<readonly BacktestDatasetDto[]>([]);
  const [runs, setRuns] = useState<readonly BacktestRunSummaryDto[]>([]);
  const [runTotal, setRunTotal] = useState(0);
  const [runOffset, setRunOffset] = useState(0);

  const [datasetId, setDatasetId] = useState('');
  const [driver, setDriver] = useState('5M');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [equity, setEquity] = useState('100000');
  const [fixedRisk, setFixedRisk] = useState('1000');
  const [feeMode, setFeeMode] = useState('NOT_MODELLED');
  const [feePerUnit, setFeePerUnit] = useState('');
  const [slippageMode, setSlippageMode] = useState('ZERO');
  const [slippagePoints, setSlippagePoints] = useState('');
  const [sameBar, setSameBar] = useState('STOP_FIRST');

  const [run, setRun] = useState<BacktestRunDto | null>(null);
  const [performance, setPerformance] = useState<BacktestPerformanceDto | null>(null);
  const [trace, setTrace] = useState<BacktestTraceDto | null>(null);
  const [traceOffset, setTraceOffset] = useState(0);
  const [positions, setPositions] = useState<readonly BacktestPositionDto[]>([]);
  const [positionTotal, setPositionTotal] = useState(0);
  const [events, setEvents] = useState<BacktestEventListDto | null>(null);

  const [busy, setBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [inputError, setInputError] = useState<string | null>(null);
  const [notice, setNotice] = useState<'created' | 'abandoned' | null>(null);

  const ticket = useRef(0);
  const inFlight = useRef<AbortController | null>(null);

  const strategy = strategies[0] ?? null;

  const report = useCallback((cause: unknown) => {
    if (cause instanceof DOMException && cause.name === 'AbortError') return;
    setError(cause);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const [caps, catalogue, available, history] = await Promise.all([
          readCapability(controller.signal),
          listStrategies(controller.signal),
          listDatasets(25, controller.signal),
          listBacktestRuns(RUN_PAGE, controller.signal),
        ]);
        setCapability(caps);
        setStrategies(catalogue.strategies);
        setDatasets(available.items);
        setRuns(history.items);
        setRunTotal(history.total);
        const [first] = available.items;
        if (first !== undefined) {
          setDatasetId(first.dataset_id);
          const frame = first.timeframes.find((item) => item.timeframe === '5M');
          if (frame?.first_open_time) setStart(frame.first_open_time.slice(0, 16));
          if (frame?.last_open_time) setEnd(frame.last_open_time.slice(0, 16));
        }
      } catch (cause) {
        report(cause);
      }
    })();
    return () => controller.abort();
  }, [report]);

  /** One page of run history. The server pages it; nothing is merged here. */
  const loadRuns = useCallback(
    async (offset: number) => {
      try {
        const page = await listBacktestRuns(RUN_PAGE, undefined, offset);
        setRuns(page.items);
        setRunTotal(page.total);
        setRunOffset(offset);
      } catch (cause) {
        report(cause);
      }
    },
    [report],
  );

  /** Load one run's detail, discarding anything a newer selection supersedes. */
  const select = useCallback(
    async (runId: string) => {
      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;
      const mine = ++ticket.current;
      setBusy(true);
      setError(null);
      try {
        const detail = await getBacktestRun(runId, controller.signal);
        if (mine !== ticket.current) return;
        setRun(detail);
        setEvents(null);
        setTraceOffset(0);

        if (detail.results_are_final) {
          const [metrics, firstTrace, page] = await Promise.all([
            readBacktestPerformance(runId, controller.signal),
            readTrace(runId, 0, TRACE_PAGE, controller.signal),
            listBacktestPositions(runId, 0, POSITION_PAGE, controller.signal),
          ]);
          if (mine !== ticket.current) return;
          setPerformance(metrics);
          setTrace(firstTrace);
          setPositions(page.items);
          setPositionTotal(page.total);
        } else {
          setPerformance(null);
          setTrace(null);
          setPositions([]);
          setPositionTotal(0);
        }
        setTab('results');
      } catch (cause) {
        if (mine === ticket.current) report(cause);
      } finally {
        if (mine === ticket.current) setBusy(false);
      }
    },
    [report],
  );

  const submit = useCallback(
    async (event: React.FormEvent) => {
      event.preventDefault();
      setError(null);
      setNotice(null);
      setInputError(null);

      // What a person typed, read in their number format and sent canonical.
      const amounts: [string, string, string | null][] = [
        [b.form.equity, equity, parseLocalizedDecimal(equity)],
        [b.form.risk, fixedRisk, parseLocalizedDecimal(fixedRisk)],
      ];
      if (slippageMode === 'FIXED_POINTS') {
        amounts.push([
          b.form.slippagePoints,
          slippagePoints,
          parseLocalizedDecimal(slippagePoints),
        ]);
      }
      if (feeMode === 'USER_DEFINED_PER_UNIT') {
        amounts.push([b.form.feePerUnit, feePerUnit, parseLocalizedDecimal(feePerUnit)]);
      }
      const invalid = amounts.find(([, , parsed]) => parsed === null);
      if (invalid !== undefined) {
        setInputError(b.form.invalidAmount(invalid[0]));
        return;
      }
      const [, , equityValue] = amounts[0] ?? [];
      const [, , riskValue] = amounts[1] ?? [];

      setBusy(true);
      setSubmitting(true);
      const payload: CreateBacktestPayload = {
        dataset_id: datasetId,
        driver_timeframe: driver,
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString(),
        strategy_id: strategy?.identifier ?? '',
        strategy_version: strategy?.version ?? '',
        account: { equity: equityValue ?? equity, used_margin: '0' },
        risk: { mode: 'FIXED', fixed_risk: riskValue ?? fixedRisk },
        simulation: {
          same_bar: sameBar,
          slippage_mode: slippageMode,
          slippage_points:
            slippageMode === 'FIXED_POINTS' ? parseLocalizedDecimal(slippagePoints) : null,
          fee_mode: feeMode,
          fee_per_unit:
            feeMode === 'USER_DEFINED_PER_UNIT' ? parseLocalizedDecimal(feePerUnit) : null,
        },
      };
      try {
        const created = await createBacktestRun(payload, newKey());
        setRun(created);
        setNotice('created');
        const history = await listBacktestRuns(RUN_PAGE);
        setRuns(history.items);
        setRunTotal(history.total);
        setRunOffset(0);
        await select(created.run_id);
      } catch (cause) {
        report(cause);
      } finally {
        setBusy(false);
        setSubmitting(false);
      }
    },
    [
      b.form,
      datasetId,
      driver,
      start,
      end,
      strategy,
      equity,
      fixedRisk,
      sameBar,
      slippageMode,
      slippagePoints,
      feeMode,
      feePerUnit,
      select,
      report,
    ],
  );

  const abandon = useCallback(async () => {
    if (run === null) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await abandonBacktestRun(run.run_id);
      setRun(updated);
      setNotice('abandoned');
    } catch (cause) {
      report(cause);
    } finally {
      setBusy(false);
    }
  }, [run, report]);

  const loadTrace = useCallback(
    async (offset: number) => {
      if (run === null) return;
      try {
        const page = await readTrace(run.run_id, offset, TRACE_PAGE);
        setTrace(page);
        setTraceOffset(offset);
      } catch (cause) {
        report(cause);
      }
    },
    [run, report],
  );

  const loadEvents = useCallback(
    async (positionId: string) => {
      if (run === null) return;
      try {
        setEvents(await readPositionEvents(run.run_id, positionId, 100));
      } catch (cause) {
        report(cause);
      }
    },
    [run, report],
  );

  const blocked = capability !== null && !capability.financial_execution_available;

  return (
    <section className="backtest" aria-labelledby="backtest-heading">
      <header className="backtest__header">
        <h2 id="backtest-heading">{b.title}</h2>
        <p className="backtest__lede">{b.lede}</p>
      </header>

      {mode === 'BEGINNER' ? <BeginnerNotes /> : null}

      {blocked && capability !== null ? <BlockedNotice capability={capability} pro={pro} /> : null}

      {capability !== null && capability.financial_execution_available ? (
        <PricingBasis capability={capability} />
      ) : null}

      <nav className="backtest__tabs" aria-label={b.tabsLabel}>
        <ul role="tablist">
          {TABS.map((item) => (
            <li key={item} role="presentation">
              <button
                type="button"
                role="tab"
                id={`${formId}-tab-${item}`}
                aria-selected={tab === item}
                aria-controls={`${formId}-panel-${item}`}
                className={tab === item ? 'is-active' : undefined}
                onClick={() => setTab(item)}
              >
                {b.tabs[item]}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div aria-live="polite" className="backtest__announce">
        {submitting ? (
          <span className="research-progress">
            {/* Indeterminate on purpose: the server reports no progress, so none is invented. */}
            <progress aria-label={b.form.running} />
            {b.form.running}
          </span>
        ) : busy ? (
          t.common.loading
        ) : null}
        {notice !== null ? b.notices[notice] : null}
      </div>
      {error !== null ? <ErrorNotice error={error} className="backtest__error" /> : null}

      <div
        role="tabpanel"
        id={`${formId}-panel-${tab}`}
        aria-labelledby={`${formId}-tab-${tab}`}
        className="backtest__panel"
      >
        {tab === 'configure' && blocked ? (
          <div className="backtest__form">
            {strategy !== null ? (
              <>
                <p className="backtest__hint">{b.blocked.strategyIntro}</p>
                <StrategyCard strategy={strategy} pro={pro} />
              </>
            ) : null}
          </div>
        ) : null}

        {tab === 'configure' && !blocked ? (
          <form className="backtest__form" onSubmit={submit}>
            <fieldset disabled={busy}>
              <legend>{b.form.dataLegend}</legend>
              <div className="backtest__field">
                <label htmlFor={`${formId}-dataset`}>{b.form.dataset}</label>
                <select
                  id={`${formId}-dataset`}
                  value={datasetId}
                  onChange={(event) => setDatasetId(event.target.value)}
                >
                  {datasets.map((item) => (
                    <option key={item.dataset_id} value={item.dataset_id}>
                      {b.form.datasetOption(item.symbol, count(item.total_rows))}
                    </option>
                  ))}
                </select>
              </div>
              {datasets.length === 0 ? <p className="backtest__empty">{b.form.noDataset}</p> : null}

              <div className="backtest__field">
                <label htmlFor={`${formId}-driver`}>{b.form.driver}</label>
                <select
                  id={`${formId}-driver`}
                  value={driver}
                  onChange={(event) => setDriver(event.target.value)}
                >
                  {['5M', '15M', '1H', '1D'].map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>

              <div className="backtest__field">
                <label htmlFor={`${formId}-start`}>{b.form.start}</label>
                <input
                  id={`${formId}-start`}
                  type="datetime-local"
                  value={start}
                  onChange={(event) => setStart(event.target.value)}
                  required
                />
              </div>

              <div className="backtest__field">
                <label htmlFor={`${formId}-end`}>{b.form.end}</label>
                <input
                  id={`${formId}-end`}
                  type="datetime-local"
                  value={end}
                  onChange={(event) => setEnd(event.target.value)}
                  required
                />
              </div>
            </fieldset>

            {strategy !== null ? <StrategyCard strategy={strategy} pro={pro} /> : null}

            <fieldset disabled={busy}>
              <legend>{b.form.accountLegend}</legend>
              <div className="backtest__field">
                <label htmlFor={`${formId}-equity`}>{b.form.equity}</label>
                <input
                  id={`${formId}-equity`}
                  inputMode="decimal"
                  value={equity}
                  onChange={(event) => setEquity(event.target.value)}
                  required
                />
              </div>
              <div className="backtest__field">
                <label htmlFor={`${formId}-risk`}>{b.form.risk}</label>
                <input
                  id={`${formId}-risk`}
                  inputMode="decimal"
                  value={fixedRisk}
                  onChange={(event) => setFixedRisk(event.target.value)}
                  required
                />
              </div>
            </fieldset>

            <fieldset disabled={busy}>
              <legend>{b.form.assumptionsLegend}</legend>
              <div className="backtest__field">
                <label htmlFor={`${formId}-samebar`}>{b.form.sameBar}</label>
                <select
                  id={`${formId}-samebar`}
                  value={sameBar}
                  onChange={(event) => setSameBar(event.target.value)}
                >
                  <option value="STOP_FIRST">{b.form.sameBarStopFirst}</option>
                  <option value="HALT">{b.form.sameBarHalt}</option>
                </select>
              </div>

              <div className="backtest__field">
                <label htmlFor={`${formId}-slippage`}>{b.form.slippage}</label>
                <select
                  id={`${formId}-slippage`}
                  value={slippageMode}
                  onChange={(event) => setSlippageMode(event.target.value)}
                >
                  <option value="ZERO">{b.form.slippageZero}</option>
                  <option value="FIXED_POINTS">{b.form.slippageFixed}</option>
                </select>
              </div>
              {slippageMode === 'FIXED_POINTS' ? (
                <div className="backtest__field">
                  <label htmlFor={`${formId}-slippage-points`}>{b.form.slippagePoints}</label>
                  <input
                    id={`${formId}-slippage-points`}
                    inputMode="decimal"
                    value={slippagePoints}
                    onChange={(event) => setSlippagePoints(event.target.value)}
                  />
                </div>
              ) : null}

              <div className="backtest__field">
                <label htmlFor={`${formId}-fee`}>{b.form.fees}</label>
                <select
                  id={`${formId}-fee`}
                  value={feeMode}
                  onChange={(event) => setFeeMode(event.target.value)}
                >
                  <option value="NOT_MODELLED">{b.form.feesNone}</option>
                  <option value="USER_DEFINED_PER_UNIT">{b.form.feesPerUnit}</option>
                </select>
              </div>
              {feeMode === 'USER_DEFINED_PER_UNIT' ? (
                <div className="backtest__field">
                  <label htmlFor={`${formId}-fee-per-unit`}>{b.form.feePerUnit}</label>
                  <input
                    id={`${formId}-fee-per-unit`}
                    inputMode="decimal"
                    value={feePerUnit}
                    onChange={(event) => setFeePerUnit(event.target.value)}
                  />
                </div>
              ) : (
                <p className="backtest__hint">
                  {b.form.feeHintBefore}
                  <strong>{b.form.feeHintStrong}</strong>
                  {b.form.feeHintAfter}
                </p>
              )}
            </fieldset>

            {inputError !== null ? (
              <p className="backtest__error" role="alert">
                {inputError}
              </p>
            ) : null}

            <div className="backtest__actions">
              <button
                type="submit"
                className="backtest__run"
                disabled={busy || datasets.length === 0 || capability === null}
              >
                {b.form.submit}
              </button>
            </div>
          </form>
        ) : null}

        {tab === 'history' ? (
          <RunHistory
            runs={runs}
            total={runTotal}
            offset={runOffset}
            onPage={(offset) => void loadRuns(offset)}
            onSelect={select}
            pro={pro}
          />
        ) : null}

        {tab === 'results' ? (
          <Results run={run} performance={performance} pro={pro} onAbandon={abandon} busy={busy} />
        ) : null}

        {tab === 'trace' ? (
          <Trace
            trace={trace}
            offset={traceOffset}
            onPage={loadTrace}
            finalised={run?.results_are_final ?? false}
          />
        ) : null}

        {tab === 'positions' ? (
          <Positions
            positions={positions}
            total={positionTotal}
            events={events}
            onInspect={loadEvents}
            pro={pro}
            finalised={run?.results_are_final ?? false}
          />
        ) : null}
      </div>
    </section>
  );
}

function BeginnerNotes() {
  const n = useT().backtest.beginner;
  return (
    <aside className="backtest__beginner" aria-label={n.label}>
      <h3>{n.heading}</h3>
      <ul>
        <li>{n.rules}</li>
        <li>{n.notAi}</li>
        <li>{n.simulated}</li>
        <li>
          <strong>{n.noGuarantee}</strong>
        </li>
        <li>{n.metadata}</li>
        <li>{n.fees}</li>
      </ul>
    </aside>
  );
}

/**
 * Why no run can be made here, and what works instead. The server's own
 * sentence and code stay available under technical details.
 */
function BlockedNotice({ capability, pro }: { capability: CapabilityDto; pro: boolean }) {
  const t = useT();
  const n = t.backtest.blocked;
  const metadata = capability.refusal_code === 'PRODUCT_METADATA_UNAVAILABLE';
  return (
    <div className="backtest__banner backtest__banner--blocked" role="status">
      <strong>{n.title}</strong>
      <p>{metadata ? n.metadata : n.generic}</p>
      {metadata ? <p>{n.expected}</p> : <ServerText text={capability.reason} as="p" />}
      <p className="backtest__next-heading">{n.nextHeading}</p>
      <ul className="backtest__next">
        <li>{n.nextReplay}</li>
        <li>{n.nextDemo}</li>
      </ul>
      <details className="research-details">
        <summary>{t.common.technicalDetails}</summary>
        <ServerText text={capability.reason} as="p" />
        {pro && capability.refusal_code ? <code>{capability.refusal_code}</code> : null}
      </details>
    </div>
  );
}

/**
 * On what basis simulated trades are priced. In the Research Demo the
 * server's sentence names the invented TEST_FIXTURE metadata and that results
 * are not market evidence - never left implicit.
 */
function PricingBasis({ capability }: { capability: CapabilityDto }) {
  const b = useT().backtest;
  const deployment = useDeployment();
  return (
    <div className="backtest__banner backtest__banner--pending" role="note">
      <strong>{b.pricing.title}</strong>
      {deployment.kind === 'demo' ? <p>{b.pricing.demo}</p> : null}
      <ServerText text={capability.reason} as="p" note />
    </div>
  );
}

function StrategyCard({ strategy, pro }: { strategy: StrategyDto; pro: boolean }) {
  const t = useT();
  const s = t.backtest.strategy;
  return (
    <section className="backtest__strategy" aria-labelledby="backtest-strategy-heading">
      <h3 id="backtest-strategy-heading">{s.heading}</h3>
      <ServerText text={strategy.summary} as="p" />
      <dl className="research-facts backtest__facts">
        <div className="research-facts__row">
          <dt>{s.warmUp}</dt>
          <dd>{s.warmUpValue(count(strategy.warm_up_bars))}</dd>
        </div>
        <div className="research-facts__row">
          <dt>{s.direction}</dt>
          <dd>
            {strategy.directions
              .map((item) => (item === 'LONG' ? t.common.long : t.common.short))
              .join(', ')}
          </dd>
        </div>
        <div className="research-facts__row">
          <dt>{s.positionPolicy}</dt>
          <ServerText text={strategy.exposure} as="dd" />
        </div>
        <div className="research-facts__row">
          <dt>{s.stop}</dt>
          <ServerText text={strategy.stop_model} as="dd" />
        </div>
        <div className="research-facts__row">
          <dt>{s.target}</dt>
          <ServerText text={strategy.target_model} as="dd" />
        </div>
        <div className="research-facts__row">
          <dt>{s.entryTiming}</dt>
          <ServerText text={strategy.entry_timing} as="dd" />
        </div>
        {pro ? (
          <div className="research-facts__row">
            <dt>{s.identifier}</dt>
            <dd>
              <code>
                {strategy.identifier} v{strategy.version}
              </code>
            </dd>
          </div>
        ) : null}
      </dl>
      <h4 className="backtest__subheading">{s.parameters}</h4>
      <p className="backtest__hint">{s.fixedHint}</p>
      <dl className="research-facts backtest__params">
        {strategy.parameters.map((item) => (
          <div key={item.name} className="research-facts__row">
            <dt>
              {parameterLabel(t, item.name)}
              {pro ? (
                <>
                  {' '}
                  <code className="backtest__raw-key">{item.name}</code>
                </>
              ) : null}
            </dt>
            <dd>
              <output>{parameterValue(t, item.value)}</output>
              {item.configurable ? null : (
                <span className="backtest__pin" title={s.fixedTitle}>
                  {s.fixed}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function RunHistory({
  runs,
  total,
  offset,
  onPage,
  onSelect,
  pro,
}: {
  runs: readonly BacktestRunSummaryDto[];
  total: number;
  offset: number;
  onPage: (offset: number) => void;
  onSelect: (runId: string) => void;
  pro: boolean;
}) {
  const t = useT();
  const h = t.backtest.history;
  if (runs.length === 0 && offset === 0) {
    return (
      <div>
        <p className="backtest__empty">{h.empty}</p>
        <p className="backtest__hint">{h.emptyNext}</p>
      </div>
    );
  }
  return (
    <div>
      <div className="backtest__table-wrap">
        <table className="backtest__table">
          <caption>{h.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{h.created}</th>
              <th scope="col">{h.status}</th>
              <th scope="col">{h.symbol}</th>
              <th scope="col">{h.timeframe}</th>
              <th scope="col" className="backtest__num">
                {h.boundaries}
              </th>
              <th scope="col" className="backtest__num">
                {h.positions}
              </th>
              {pro ? <th scope="col">{h.runId}</th> : null}
              {pro ? <th scope="col">{h.configuration}</th> : null}
              <th scope="col">
                <span className="visually-hidden">{t.common.open}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {runs.map((item) => (
              <tr key={item.run_id}>
                <td>{formatTimestamp(item.created_at)}</td>
                <td>
                  <span
                    className={`backtest__status backtest__status--${item.status.toLowerCase()}`}
                  >
                    {labelOf(t.backtest.status, item.status)}
                  </span>
                </td>
                <td data-i18n-exempt>{item.symbol}</td>
                <td>{item.driver_timeframe}</td>
                <td className="backtest__num">{count(item.boundaries_evaluated)}</td>
                <td className="backtest__num">{count(item.position_count)}</td>
                {pro ? (
                  <td>
                    <code>{item.run_id}</code>
                  </td>
                ) : null}
                {pro ? (
                  <td>
                    <code>{item.configuration}</code>
                  </td>
                ) : null}
                <td>
                  <button type="button" onClick={() => onSelect(item.run_id)}>
                    {t.common.open}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pro ? <p className="backtest__hint">{h.sameConfiguration}</p> : null}
      <Pager
        offset={offset}
        pageSize={RUN_PAGE}
        shown={runs.length}
        total={total}
        onPage={onPage}
        label={h.caption}
      />
    </div>
  );
}

function Results({
  run,
  performance,
  pro,
  onAbandon,
  busy,
}: {
  run: BacktestRunDto | null;
  performance: BacktestPerformanceDto | null;
  pro: boolean;
  onAbandon: () => void;
  busy: boolean;
}) {
  const t = useT();
  const r = t.backtest.results;
  if (run === null) {
    return <p className="backtest__empty">{r.empty}</p>;
  }

  const failure =
    run.failure_code !== null
      ? (r.failureCode as Readonly<Record<string, string>>)[run.failure_code]
      : undefined;

  const facts: [string, React.ReactNode][] = [
    [r.boundaries, count(run.totals.boundaries_evaluated)],
    [r.decisions, count(run.totals.decision_count)],
    [r.positions, count(run.totals.position_count)],
    [
      r.window,
      `${formatTimestamp(run.configuration.interval_start)} — ${formatTimestamp(
        run.configuration.interval_end,
      )}`,
    ],
    [
      r.strategy,
      <code key="strategy">
        {run.configuration.strategy_id} v{run.configuration.strategy_version}
      </code>,
    ],
  ];
  if (pro) {
    facts.push(
      [r.runId, <code key="run">{run.run_id}</code>],
      [r.dataset, <code key="dataset">{run.configuration.dataset_id}</code>],
      [r.runner, <code key="runner">{run.runner_version ?? r.unattributed}</code>],
      [r.fingerprint, <code key="fingerprint">{run.configuration_fingerprint}</code>],
      [r.digest, <code key="digest">{run.totals.result_digest ?? r.noDigest}</code>],
    );
  }

  return (
    <div className="backtest__results">
      <header>
        <span className={`backtest__status backtest__status--${run.status.toLowerCase()}`}>
          {labelOf(t.backtest.status, run.status)}
        </span>
        <SyntheticDemoBadge />
        <ServerText text={run.provenance} as="p" />
      </header>

      {run.current_runner ? null : (
        <div className="backtest__banner backtest__banner--pending" role="status">
          <strong>{r.earlierTitle}</strong>
          <p>
            {run.runner_version === null ? r.earlierUnknown : r.earlierFrom(run.runner_version)}{' '}
            {r.earlierBody}
          </p>
        </div>
      )}

      {run.status === 'FAILED' ? (
        <div className="backtest__banner backtest__banner--failed" role="status">
          <strong>{r.failedTitle}</strong>
          {failure !== undefined ? <p>{failure}</p> : null}
          {run.failure_reason !== null ? <ServerText text={run.failure_reason} as="p" /> : null}
          {pro && run.failure_code ? <code>{run.failure_code}</code> : null}
          <p>{r.failedBody}</p>
        </div>
      ) : null}

      {run.status === 'PENDING' || run.status === 'RUNNING' ? (
        <div className="backtest__banner backtest__banner--pending" role="status">
          <strong>{r.pendingTitle}</strong>
          <p>
            {r.pendingBefore}
            <strong>{r.pendingStrong}</strong>
            {r.pendingAfter}
          </p>
          <button type="button" onClick={onAbandon} disabled={busy}>
            {r.closeRun}
          </button>
        </div>
      ) : null}

      <TechFacts rows={facts} className="research-facts backtest__totals" />

      {pro ? (
        <section aria-labelledby="backtest-assumptions">
          <h3 id="backtest-assumptions">{r.assumptions}</h3>
          <TechFacts
            rows={Object.entries(run.configuration.simulation).map(([key, value]) => [
              labelOf(t.backtest.simulation.key, key),
              <>
                {simulationValue(t, value)} <code className="backtest__raw-key">{key}</code>
              </>,
            ])}
          />
        </section>
      ) : null}

      {run.results_are_final && performance !== null ? (
        <PerformanceOverview dto={performance.performance} mode={pro ? 'PRO' : 'BEGINNER'} />
      ) : (
        <p className="backtest__empty">{r.noReport}</p>
      )}
    </div>
  );
}

function Trace({
  trace,
  offset,
  onPage,
  finalised,
}: {
  trace: BacktestTraceDto | null;
  offset: number;
  onPage: (offset: number) => void;
  finalised: boolean;
}) {
  const t = useT();
  const n = t.backtest.trace;
  if (!finalised) {
    return <p className="backtest__empty">{n.onlyCompleted}</p>;
  }
  if (trace === null || trace.items.length === 0) {
    return <p className="backtest__empty">{n.empty}</p>;
  }
  return (
    <div>
      <p className="backtest__hint">
        {n.range(count(offset + 1), count(offset + trace.items.length), count(trace.total))}{' '}
        {n.note}
      </p>
      <div className="backtest__table-wrap">
        <table className="backtest__table">
          <caption>{n.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{n.sequence}</th>
              <th scope="col">{n.time}</th>
              <th scope="col">{n.outcome}</th>
              <th scope="col">{n.reason}</th>
              <th scope="col">{n.risk}</th>
            </tr>
          </thead>
          <tbody>
            {trace.items.map((item) => (
              <tr key={item.sequence}>
                <td>{item.sequence}</td>
                <td>{formatTimestamp(item.as_of)}</td>
                <td>{labelOf(t.backtest.outcome, item.outcome)}</td>
                <td>
                  <ServerText text={item.reason} />
                </td>
                <td>
                  {item.risk_reason === null ? (
                    MISSING_DISPLAY
                  ) : (
                    <ServerText text={item.risk_reason} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager
        offset={offset}
        pageSize={TRACE_PAGE}
        shown={trace.items.length}
        total={trace.total}
        onPage={onPage}
        label={n.pagination}
        showCount={false}
      />
    </div>
  );
}

function Positions({
  positions,
  total,
  events,
  onInspect,
  pro,
  finalised,
}: {
  positions: readonly BacktestPositionDto[];
  total: number;
  events: BacktestEventListDto | null;
  onInspect: (positionId: string) => void;
  pro: boolean;
  finalised: boolean;
}) {
  const t = useT();
  const n = t.backtest.positions;
  if (!finalised) {
    return <p className="backtest__empty">{n.onlyCompleted}</p>;
  }
  if (positions.length === 0) {
    return <p className="backtest__empty">{n.empty}</p>;
  }
  return (
    <div>
      <p className="backtest__hint">{n.count(count(total))}</p>
      <div className="backtest__table-wrap">
        <table className="backtest__table">
          <caption>{n.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{n.sequence}</th>
              <th scope="col">{n.direction}</th>
              <th scope="col">{n.status}</th>
              <th scope="col" className="backtest__num">
                {n.entry}
              </th>
              <th scope="col" className="backtest__num">
                {n.stop}
              </th>
              <th scope="col" className="backtest__num">
                {n.gross}
              </th>
              <th scope="col" className="backtest__num">
                {n.net}
              </th>
              <th scope="col">
                <span className="visually-hidden">{n.openLedger}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {positions.map((item) => (
              <tr key={item.position_id}>
                <td>{item.ordinal}</td>
                <td>{item.direction === 'LONG' ? t.common.long : t.common.short}</td>
                <td>{labelOf(t.backtest.positionState, item.state)}</td>
                <td className="backtest__num">
                  {item.entry_fill_price === null
                    ? n.notFilled
                    : formatDecimal(item.entry_fill_price)}
                </td>
                <td className="backtest__num">{formatDecimal(item.stop)}</td>
                <td className="backtest__num">{formatDecimal(item.realized_gross)}</td>
                <td className="backtest__num">
                  {item.realized_net === null
                    ? n.feesNotModelled
                    : formatDecimal(item.realized_net)}
                </td>
                <td>
                  <button type="button" onClick={() => onInspect(item.position_id)}>
                    {n.openLedger}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {events !== null ? (
        <section aria-labelledby="backtest-ledger">
          <h3 id="backtest-ledger">{n.ledger}</h3>
          <p className="backtest__hint">
            {n.ledgerRange(count(events.items.length), count(events.total))}
          </p>
          <ol className="backtest__ledger">
            {events.items.map((item) => (
              <li key={item.sequence}>
                <span>{labelOf(t.backtest.eventType, item.type)}</span>
                <time>
                  {item.market_time === null ? MISSING_DISPLAY : formatTimestamp(item.market_time)}
                </time>
                {pro ? <code>{item.type}</code> : null}
                {pro ? <code>{JSON.stringify(item.data)}</code> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
