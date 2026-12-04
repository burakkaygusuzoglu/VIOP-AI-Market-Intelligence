import { SyntheticDemoBadge } from '../components/ResearchDemo';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  getValidation,
  getValidationCapability,
  listValidations,
  VALIDATION_PAGE_SIZE,
  type Dimension,
  type DimensionStatus,
  type DistributionDto,
  type MetricDto,
  type RegimeReportDto,
  type SegmentDto,
  type Sufficiency,
  type TallyDto,
  type ValidationCapabilityDto,
  type ValidationDocumentDto,
  type ValidationSummaryDto,
} from '../api/validation';
import type { ExperienceMode } from '../components/AnalysisDashboard';
import { formatTimestamp, formatValue, MISSING_DISPLAY } from '../format/display';
import '../components/Sources.css';
import '../components/Validation.css';

/**
 * The research scorecard (strategy-validation workstream, Part 2).
 *
 * Read-only by construction: it lists validations the backend published and
 * shows one, section by section. Nothing here starts, recomputes or edits a
 * validation, chooses a "best" variant, or turns a status into advice. Every
 * status, label and threshold arrives from the server with its reason; the
 * screen only translates and arranges them.
 *
 * Beginner mode explains what each section means in plain English; Pro mode
 * adds the rule text, thresholds, evidence, missing inputs, run identities
 * and seeds behind each statement. Both show the same statuses.
 */

type Tab = 'overview' | 'partitions' | 'walk' | 'regimes' | 'robustness' | 'montecarlo' | 'shadow';

const TABS: readonly Tab[] = [
  'overview',
  'partitions',
  'walk',
  'regimes',
  'robustness',
  'montecarlo',
  'shadow',
];

const TAB_LABEL: Record<Tab, string> = {
  overview: 'Overview',
  partitions: 'Partitions',
  walk: 'Walk-forward',
  regimes: 'Regimes',
  robustness: 'Robustness',
  montecarlo: 'Monte Carlo',
  shadow: 'Shadow comparison',
};

const DIMENSION_LABEL: Record<Dimension, string> = {
  PERFORMANCE: 'Performance (holdout)',
  RISK: 'Risk (holdout)',
  GENERALIZATION: 'Generalization',
  ROBUSTNESS: 'Parameter sensitivity',
  COST_SENSITIVITY: 'Cost sensitivity',
  REGIME_STABILITY: 'Regime stability',
  SAMPLE_QUALITY: 'Sample sufficiency',
};

const DIMENSION_HINT: Record<Dimension, string> = {
  PERFORMANCE: 'Average result per trade in the final, untouched period (the holdout).',
  RISK: 'The holdout total result divided by its maximum drawdown.',
  GENERALIZATION: 'Does the result seen in development also appear in later periods?',
  ROBUSTNESS: 'Does the result reverse when settings change slightly? Do a few trades carry it?',
  COST_SENSITIVITY: 'Does the result stay positive under worse slippage or fee assumptions?',
  REGIME_STABILITY: 'Does the result depend on a single market regime?',
  SAMPLE_QUALITY: 'Are there enough completed holdout trades to say anything?',
};

const STATUS_LABEL: Record<DimensionStatus, string> = {
  STRONG: 'Strong evidence',
  ACCEPTABLE: 'Acceptable',
  WEAK: 'Weak',
  INSUFFICIENT_EVIDENCE: 'Insufficient evidence',
};

const SUFFICIENCY_LABEL: Record<Sufficiency, string> = {
  INSUFFICIENT_SAMPLE: 'Insufficient sample',
  LIMITED: 'Limited sample',
  ADEQUATE: 'Adequate sample',
};

function sufficiencyLabel(value: string): string {
  return value in SUFFICIENCY_LABEL ? SUFFICIENCY_LABEL[value as Sufficiency] : value;
}

/** A metric as text: its value, or a dash with the server's own reason. */
function metricText(m: MetricDto, unit: 'percentage' | 'ratio' | 'unknown' = 'unknown'): string {
  if (m.value === null) return m.reason ? `${MISSING_DISPLAY} (${m.reason})` : MISSING_DISPLAY;
  return formatValue(m.value, unit);
}

function yesNo(value: boolean | null): string {
  return value === null ? 'Unknown' : value ? 'Yes' : 'No';
}

export interface ValidationScreenProps {
  readonly mode: ExperienceMode;
  /** Optional: the shell's primary navigation already offers Dashboard. */
  readonly onBack?: () => void;
}

export function ValidationScreen({ mode, onBack }: ValidationScreenProps) {
  const pro = mode === 'PRO';
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const capability = useQuery({
    queryKey: ['validation-capability'],
    queryFn: ({ signal }) => getValidationCapability(signal),
  });
  const list = useQuery({
    queryKey: ['validation-list', offset],
    queryFn: ({ signal }) => listValidations(offset, signal),
  });

  return (
    <div className="sources-screen validation-screen">
      <section className="sources-banner" role="note" aria-label="Research notice">
        <p className="sources-banner__title">
          STRATEGY VALIDATION — RESEARCH, NOT PERMISSION TO TRADE
        </p>
        <p>
          Every result here is <strong>a simulation on historical data</strong>. It is not a claim
          of profitability, a forecast or a trading recommendation. Even &quot;Strong evidence&quot;
          only describes what this data showed under these assumptions.
        </p>
      </section>

      <div className="sources-screen__row">
        {onBack ? (
          <button type="button" onClick={onBack}>
            Back to dashboard
          </button>
        ) : null}
        <h2 className="sources-screen__heading">Strategy Validation</h2>
      </div>

      {capability.isError && (
        <p className="sources-error" role="alert">
          {capability.error instanceof Error
            ? capability.error.message
            : 'The validation status could not be read.'}
        </p>
      )}
      {capability.data && <Capability dto={capability.data} pro={pro} />}

      {list.isError && (
        <p className="sources-error" role="alert">
          {list.error instanceof Error
            ? list.error.message
            : 'The validation list could not be read.'}
        </p>
      )}
      {list.isLoading && <p className="sources-empty">Loading…</p>}
      {list.data && (
        <Published
          items={list.data.items}
          total={list.data.total}
          offset={offset}
          selected={selected}
          onSelect={setSelected}
          onPage={(next) => {
            setOffset(next);
            setSelected(null);
          }}
          pro={pro}
        />
      )}

      {selected !== null && <Detail id={selected} pro={pro} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Capability({ dto, pro }: { dto: ValidationCapabilityDto; pro: boolean }) {
  return (
    <section className="sources-card" aria-labelledby="validation-capability">
      <h3 id="validation-capability">Validation in this deployment</h3>
      {dto.available ? (
        <p>
          {dto.reason ?? 'Simulated trades can be priced.'} A new validation is created only through
          the API, with an explicit configuration.
        </p>
      ) : (
        <p className="validation-refusal">
          <strong>No new validation can be computed.</strong> This deployment has no verified
          contract metadata (multiplier, tick size), so no simulated trade can be priced and no
          estimated result is shown in its place.
        </p>
      )}
      <dl className="sources-facts">
        <dt>Sample thresholds</dt>
        <dd>
          &lt; {dto.sample_policy.minimum_trades} trades insufficient ·{' '}
          {dto.sample_policy.minimum_trades}–{dto.sample_policy.adequate_trades - 1} limited · ≥{' '}
          {dto.sample_policy.adequate_trades} adequate ({dto.sample_policy.minimum_group_trades} per
          slice)
        </dd>
        <dt>Regime source</dt>
        <dd>The existing analysis engine, at decision time, using closed candles only</dd>
      </dl>
      <p className="sources-hint">
        These thresholds are research rules; they are not statistical significance and no request
        can change them.
      </p>
      {pro && (
        <p className="sources-code">
          available={String(dto.available)} · refusal_code={dto.refusal_code ?? 'none'} · policy=
          {dto.sample_policy.policy} · max_runs={dto.max_runs} · max_parameters=
          {dto.max_parameters} · max_cost_scenarios={dto.max_cost_scenarios} · max_wf_windows=
          {dto.max_walk_forward_windows} · monte_carlo={dto.monte_carlo_simulations.join('–')} ·
          default_regime_timeframe={dto.default_regime_timeframe}
        </p>
      )}
    </section>
  );
}

interface PublishedProps {
  readonly items: readonly ValidationSummaryDto[];
  readonly total: number;
  readonly offset: number;
  readonly selected: string | null;
  readonly onSelect: (id: string) => void;
  readonly onPage: (offset: number) => void;
  readonly pro: boolean;
}

function Published({ items, total, offset, selected, onSelect, onPage, pro }: PublishedProps) {
  if (total === 0) {
    return (
      <section className="sources-card" aria-labelledby="validation-list">
        <h3 id="validation-list">Published validations</h3>
        <p className="sources-empty">
          No validation has been published yet. No empty scorecard or sample result is shown.
        </p>
      </section>
    );
  }
  return (
    <section className="sources-card" aria-labelledby="validation-list">
      <h3 id="validation-list">Published validations ({total})</h3>
      <ul className="sources-list validation-list">
        {items.map((item) => (
          <li key={item.validation_id}>
            <button
              type="button"
              aria-pressed={selected === item.validation_id}
              onClick={() => onSelect(item.validation_id)}
            >
              {item.symbol} · {item.strategy_id} {item.strategy_version}
            </button>
            <span className="sources-hint">
              {formatTimestamp(item.created_at)} · holdout: {item.holdout_trades} trades
            </span>
            {pro && <code className="sources-code">{item.validation_id}</code>}
          </li>
        ))}
      </ul>
      {total > VALIDATION_PAGE_SIZE && (
        <div className="sources-form">
          <button
            type="button"
            disabled={offset === 0}
            onClick={() => onPage(Math.max(0, offset - VALIDATION_PAGE_SIZE))}
          >
            Previous
          </button>
          <button
            type="button"
            disabled={offset + VALIDATION_PAGE_SIZE >= total}
            onClick={() => onPage(offset + VALIDATION_PAGE_SIZE)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}

function Detail({ id, pro }: { id: string; pro: boolean }) {
  const [tab, setTab] = useState<Tab>('overview');
  const detail = useQuery({
    queryKey: ['validation', id],
    queryFn: ({ signal }) => getValidation(id, signal),
  });
  if (detail.isError) {
    return (
      <p className="sources-error" role="alert">
        {detail.error instanceof Error ? detail.error.message : 'The validation could not be read.'}
      </p>
    );
  }
  if (!detail.data) return <p className="sources-empty">Loading…</p>;
  const doc = detail.data.document;

  return (
    <section className="sources-stack" aria-labelledby="validation-detail">
      <h3 id="validation-detail" className="sources-screen__heading">
        {doc.provenance.symbol} · {doc.provenance.strategy_id} {doc.provenance.strategy_version}{' '}
        <SyntheticDemoBadge />
      </h3>
      <p className="sources-hint">
        Computed once when it was created and published unchanged · data source:{' '}
        {doc.provenance.dataset_provenance === 'USER_SUPPLIED_STORED_HISTORICAL_DATASET'
          ? 'historical data uploaded by the user (not exchange data)'
          : doc.provenance.dataset_provenance}
      </p>

      <div className="sources-tabs" role="tablist" aria-label="Validation sections">
        {TABS.map((name, index) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`validation-tab-${name}`}
            aria-selected={tab === name}
            aria-controls={`validation-panel-${name}`}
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
              document.getElementById(`validation-tab-${next}`)?.focus();
            }}
          >
            {TAB_LABEL[name]}
          </button>
        ))}
      </div>

      <div
        id={`validation-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`validation-tab-${tab}`}
        tabIndex={-1}
        className="sources-panel"
      >
        {tab === 'overview' && <Overview doc={doc} pro={pro} />}
        {tab === 'partitions' && <Partitions doc={doc} pro={pro} />}
        {tab === 'walk' && <WalkForward doc={doc} pro={pro} />}
        {tab === 'regimes' && <Regimes doc={doc} pro={pro} />}
        {tab === 'robustness' && <Robustness doc={doc} pro={pro} />}
        {tab === 'montecarlo' && <MonteCarlo doc={doc} pro={pro} />}
        {tab === 'shadow' && <Shadow doc={doc} pro={pro} />}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------

interface SectionProps {
  readonly doc: ValidationDocumentDto;
  readonly pro: boolean;
}

function Overview({ doc, pro }: SectionProps) {
  return (
    <div className="sources-stack">
      <p className="validation-statement">{doc.scorecard.statement}</p>
      {!pro && (
        <p className="sources-hint">
          The seven dimensions are read separately; there is deliberately no single total score. A
          strong dimension does not hide a weak one.
        </p>
      )}
      <ul className="validation-scorecard" aria-label="Research scorecard">
        {doc.scorecard.dimensions.map((d) => (
          <li key={d.dimension} className="sources-card">
            <div className="validation-dimension">
              <h4>{DIMENSION_LABEL[d.dimension]}</h4>
              <span className={`validation-status validation-status--${d.status}`}>
                {STATUS_LABEL[d.status]}
              </span>
            </div>
            {!pro && <p className="sources-hint">{DIMENSION_HINT[d.dimension]}</p>}
            <ul className="validation-reasons">
              {d.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
            {pro && (
              <div className="validation-pro">
                <p className="sources-code">
                  {d.dimension} · {d.status}
                </p>
                <p className="sources-hint">Rule: {d.rule}</p>
                {d.thresholds.length > 0 && (
                  <p className="sources-code">
                    thresholds: {d.thresholds.map(([k, v]) => `${k}=${v}`).join(' · ')}
                  </p>
                )}
                {d.evidence.length > 0 && (
                  <p className="sources-code">
                    evidence: {d.evidence.map(([k, v]) => `${k}=${v}`).join(' · ')}
                  </p>
                )}
                {d.missing.length > 0 && (
                  <p className="sources-code">missing: {d.missing.join(', ')}</p>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <Provenance doc={doc} pro={pro} />
    </div>
  );
}

function Provenance({ doc, pro }: SectionProps) {
  const p = doc.provenance;
  return (
    <section className="sources-card" aria-labelledby="validation-provenance">
      <h4 id="validation-provenance">Data provenance and assumptions</h4>
      <dl className="sources-facts">
        <dt>Data range</dt>
        <dd>
          {formatTimestamp(p.data_start)} – {formatTimestamp(p.data_end)}
        </dd>
        <dt>Decision timeframe</dt>
        <dd>{p.driver}</dd>
        <dt>Slippage / fees</dt>
        <dd>
          {p.simulation['slippage_mode'] ?? MISSING_DISPLAY} /{' '}
          {p.simulation['fee_mode'] ?? MISSING_DISPLAY}
        </dd>
        <dt>Contract metadata</dt>
        <dd>
          multiplier: {p.financial_metadata['multiplier_status'] ?? 'none'} · tick size:{' '}
          {p.financial_metadata['tick_size_status'] ?? 'none'}
        </dd>
        <dt>Evaluated at</dt>
        <dd>{formatTimestamp(p.evaluated_at)}</dd>
      </dl>
      {pro && (
        <>
          <p className="sources-code">
            dataset={p.dataset_id} · rules={p.rules_version} · runner={p.runner_version}
          </p>
          <p className="sources-code">
            parameters:{' '}
            {Object.entries(p.strategy_parameters)
              .map(([k, v]) => `${k}=${v}`)
              .join(' · ')}
          </p>
          <p className="sources-code">
            metadata:{' '}
            {Object.entries(p.financial_metadata)
              .map(([k, v]) => `${k}=${v}`)
              .join(' · ')}
          </p>
          <p className="sources-code">
            runs:{' '}
            {Object.entries(p.run_ids)
              .map(([label, run]) => `${label}=${run} (${p.run_fingerprints[label] ?? '?'})`)
              .join(' · ')}
          </p>
        </>
      )}
    </section>
  );
}

function SegmentRow({ name, segment }: { name: string; segment: SegmentDto }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>{segment.trade_count}</td>
      <td>{SUFFICIENCY_LABEL[segment.sufficiency]}</td>
      <td>{metricText(segment.expectancy)}</td>
      <td>{metricText(segment.win_rate, 'percentage')}</td>
      <td>{metricText(segment.total_result)}</td>
      <td>{metricText(segment.drawdown.max_drawdown)}</td>
    </tr>
  );
}

const SEGMENT_HEAD = (
  <tr>
    <th scope="col">Period</th>
    <th scope="col">Trades</th>
    <th scope="col">Sample</th>
    <th scope="col">Expectancy</th>
    <th scope="col">Win rate</th>
    <th scope="col">Total</th>
    <th scope="col">Maximum drawdown</th>
  </tr>
);

function Partitions({ doc, pro }: SectionProps) {
  const plan = doc.provenance.plan;
  const rows: [string, SegmentDto, { start: string; end: string }][] = [
    ['Development (in-sample)', doc.in_sample, plan.development],
    ...(doc.validation && plan.validation
      ? ([['Validation', doc.validation, plan.validation]] as [
          string,
          SegmentDto,
          { start: string; end: string },
        ][])
      : []),
    ['Holdout (out-of-sample)', doc.out_of_sample, plan.holdout],
  ];
  return (
    <div className="sources-stack">
      {!pro && (
        <p className="sources-hint">
          The data is split in time order. The holdout is evaluated last and once, with settings
          fixed beforehand; no choice is made by looking at it.
        </p>
      )}
      <div className="sources-table-wrap">
        <table className="sources-table">
          <caption>Periods and results (completed trades, {doc.in_sample.basis})</caption>
          <thead>{SEGMENT_HEAD}</thead>
          <tbody>
            {rows.map(([name, segment]) => (
              <SegmentRow key={name} name={name} segment={segment} />
            ))}
          </tbody>
        </table>
      </div>
      <ul className="sources-list">
        {rows.map(([name, , w]) => (
          <li key={name}>
            <span className="sources-list__name">{name}</span>
            <span>
              {formatTimestamp(w.start)} – {formatTimestamp(w.end)}
            </span>
          </li>
        ))}
      </ul>
      <p className="sources-hint">
        Trades that cross a partition boundary count in no period: {doc.straddling}.
      </p>
      <Intervals segment={doc.out_of_sample} pro={pro} />
    </div>
  );
}

function Intervals({ segment, pro }: { segment: SegmentDto; pro: boolean }) {
  const items = [
    ['Win-rate interval', segment.win_rate_interval],
    ['Expectancy interval', segment.expectancy_interval],
  ] as const;
  return (
    <section className="sources-card" aria-labelledby="validation-intervals">
      <h4 id="validation-intervals">Holdout uncertainty intervals</h4>
      <ul className="sources-list">
        {items.map(([name, i]) => (
          <li key={name}>
            <span className="sources-list__name">{name}</span>
            <span>
              {i.lower === null || i.upper === null
                ? `${MISSING_DISPLAY} (${i.reason ?? 'not computed'})`
                : `${i.lower} – ${i.upper}`}
            </span>
            {i.caveats.length > 0 && (
              <span className="sources-hint">Caveats: {i.caveats.join(', ')}</span>
            )}
            {pro && (
              <span className="sources-code">
                {i.method} · assumption: {i.assumption}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function WalkForward({ doc, pro }: SectionProps) {
  const wf = doc.walk_forward;
  if (!wf) {
    return (
      <p className="sources-empty">
        No walk-forward evaluation was requested for this validation, so generalization is reported
        as insufficient evidence.
      </p>
    );
  }
  return (
    <div className="sources-stack">
      {!pro && (
        <p className="sources-hint">
          Each window is read separately; bad windows stay in the list. The pooled view does not
          replace the windows.
        </p>
      )}
      <p>
        Positive: {wf.positive} · not positive: {wf.non_positive} · insufficient sample:{' '}
        {wf.insufficient}
        {wf.worst_window !== null && ` · worst window: #${wf.worst_window}`}
      </p>
      <div className="sources-table-wrap">
        <table className="sources-table">
          <caption>Evaluation windows</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Evaluation period</th>
              <th scope="col">Trades</th>
              <th scope="col">Sample</th>
              <th scope="col">Expectancy</th>
              {pro && <th scope="col">Development expectancy</th>}
              {pro && <th scope="col">Excluded</th>}
            </tr>
          </thead>
          <tbody>
            {wf.windows.map((w) => (
              <tr key={w.window.index}>
                <th scope="row">{w.window.index}</th>
                <td>
                  {formatTimestamp(w.window.evaluation.start)} –{' '}
                  {formatTimestamp(w.window.evaluation.end)}
                </td>
                <td>{w.evaluation.trade_count}</td>
                <td>{SUFFICIENCY_LABEL[w.evaluation.sufficiency]}</td>
                <td>{metricText(w.evaluation.expectancy)}</td>
                {pro && <td>{metricText(w.development.expectancy)}</td>}
                {pro && <td>{w.excluded}</td>}
              </tr>
            ))}
            <SegmentSummary
              name="Pooled (out-of-sample)"
              segment={wf.pooled_evaluation}
              pro={pro}
            />
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SegmentSummary({
  name,
  segment,
  pro,
}: {
  name: string;
  segment: SegmentDto;
  pro: boolean;
}) {
  return (
    <tr>
      <th scope="row">—</th>
      <td>{name}</td>
      <td>{segment.trade_count}</td>
      <td>{SUFFICIENCY_LABEL[segment.sufficiency]}</td>
      <td>{metricText(segment.expectancy)}</td>
      {pro && <td />}
      {pro && <td />}
    </tr>
  );
}

function RegimeTable({ caption, report }: { caption: string; report: RegimeReportDto }) {
  return (
    <div className="sources-table-wrap">
      <table className="sources-table">
        <caption>
          {caption} — tagged: {report.tagged_trades}/{report.total_trades}
        </caption>
        <thead>
          <tr>
            <th scope="col">Regime</th>
            <th scope="col">Trades</th>
            <th scope="col">Sufficient</th>
            <th scope="col">Expectancy</th>
          </tr>
        </thead>
        <tbody>
          {report.slices.map((s) => (
            <tr key={s.regime}>
              <th scope="row">{s.regime === 'UNTAGGED' ? 'Untagged' : s.regime}</th>
              <td>{s.metrics.trade_count}</td>
              <td>{s.sufficient ? 'Yes' : 'No (below the slice threshold)'}</td>
              <td>{metricText(s.metrics.expectancy)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Regimes({ doc, pro }: SectionProps) {
  return (
    <div className="sources-stack">
      {!pro && (
        <p className="sources-hint">
          Each trade's regime is determined at the moment of the decision, using only candles closed
          by then. Later data, the trade's outcome and the full dataset are never used.
        </p>
      )}
      {doc.regime_unavailable && (
        <p className="validation-refusal">No regime evidence: {doc.regime_unavailable}</p>
      )}
      {doc.regime_timeframe && <p>Regime timeframe: {doc.regime_timeframe}</p>}
      <RegimeTable caption="Holdout" report={doc.regimes} />
      <RegimeTable caption="Development" report={doc.development_regimes} />
      {doc.regimes.concentrated_in && (
        <p className="validation-refusal">
          The result is concentrated in one regime: {doc.regimes.concentrated_in}
        </p>
      )}
      {pro && doc.decision_regimes.length > 0 && (
        <div className="sources-table-wrap">
          <table className="sources-table">
            <caption>Decision-time evidence ({doc.decision_regimes.length})</caption>
            <thead>
              <tr>
                <th scope="col">Decision</th>
                <th scope="col">Regime</th>
                <th scope="col">Last candle read, ending</th>
                <th scope="col">Candles</th>
                <th scope="col">Reason</th>
              </tr>
            </thead>
            <tbody>
              {doc.decision_regimes.map((r) => (
                <tr key={`${r.run_id}-${r.decision_sequence}`}>
                  <th scope="row">{formatTimestamp(r.decided_at)}</th>
                  <td>{r.regime ?? 'Unknown'}</td>
                  <td>{formatTimestamp(r.inputs_through)}</td>
                  <td>{r.candle_count}</td>
                  <td>{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Robustness({ doc, pro }: SectionProps) {
  const costs = doc.costs;
  const parameters = doc.parameters;
  return (
    <div className="sources-stack">
      {!pro && (
        <p className="sources-hint">
          These run on the development period only and never touch the holdout. The aim is not to
          find the best setting but to see how robust the result is to small changes.
        </p>
      )}
      <section className="sources-card" aria-labelledby="validation-costs">
        <h4 id="validation-costs">Cost scenarios</h4>
        {costs === null ? (
          <p className="sources-empty">No cost scenario was stated.</p>
        ) : (
          <ul className="sources-list">
            {costs.expectancy_change.map(([name, change]) => {
              const survives = costs.survives.find(([n]) => n === name)?.[1] ?? null;
              return (
                <li key={name}>
                  <span className="sources-list__name">{name}</span>
                  <span>change in expectancy: {metricText(change)}</span>
                  <span>stays positive: {yesNo(survives)}</span>
                  {pro && (
                    <span className="sources-code">
                      {Object.entries(
                        costs.scenarios.find((s) => s.name === name)?.assumptions ?? {},
                      )
                        .map(([k, v]) => `${k}=${v}`)
                        .join(' · ')}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="sources-card" aria-labelledby="validation-parameters">
        <h4 id="validation-parameters">Parameter neighbours</h4>
        {parameters === null ? (
          <p className="sources-empty">Parameter sensitivity was not run.</p>
        ) : (
          <>
            <p>
              Any neighbour reversing the sign: {yesNo(parameters.any_sign_flip)} · largest relative
              change: {parameters.largest_relative_change ?? MISSING_DISPLAY}
            </p>
            <div className="sources-table-wrap">
              <table className="sources-table">
                <caption>In the stated order; there is no &quot;best&quot; row</caption>
                <thead>
                  <tr>
                    <th scope="col">Parameter</th>
                    <th scope="col">Role</th>
                    <th scope="col">Value</th>
                    <th scope="col">Trades</th>
                    <th scope="col">Expectancy</th>
                    <th scope="col">Sign reversed</th>
                  </tr>
                </thead>
                <tbody>
                  {parameters.rows.map((r) => (
                    <tr key={`${r.row.parameter ?? 'base'}-${r.row.role}`}>
                      <th scope="row">{r.row.parameter ?? 'Base setting'}</th>
                      <td>{r.row.role}</td>
                      <td>{r.row.value ?? MISSING_DISPLAY}</td>
                      <td>{r.row.sample.trade_count}</td>
                      <td>{metricText(r.metrics.expectancy)}</td>
                      <td>{r.row.role === 'BASE' ? MISSING_DISPLAY : yesNo(r.sign_flip)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      <section className="sources-card" aria-labelledby="validation-concentration">
        <h4 id="validation-concentration">Concentration (development)</h4>
        <ul className="sources-list">
          {doc.concentration.map((c) => (
            <li key={c.top}>
              <span className="sources-list__name">Top {c.top} trade(s)</span>
              <span>share of gains: {metricText(c.winners_share, 'percentage')}</span>
              <span>total without them: {metricText(c.total_without)}</span>
              <span>sign changes: {yesNo(c.sign_changes)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function DistributionRow({ name, d }: { name: string; d: DistributionDto | null }) {
  if (!d) {
    return (
      <tr>
        <th scope="row">{name}</th>
        <td colSpan={6}>{MISSING_DISPLAY}</td>
      </tr>
    );
  }
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>{d.p05}</td>
      <td>{d.p25}</td>
      <td>{d.p50}</td>
      <td>{d.p75}</td>
      <td>{d.p95}</td>
      <td>{d.adverse_extreme}</td>
    </tr>
  );
}

function MonteCarlo({ doc, pro }: SectionProps) {
  const mc = doc.monte_carlo;
  if (!mc) {
    return (
      <p className="sources-empty">No Monte Carlo simulation was requested for this validation.</p>
    );
  }
  const insufficient = mc.sufficiency !== 'ADEQUATE' && mc.sufficiency !== 'LIMITED';
  return (
    <div className="sources-stack">
      <p className="validation-statement">{mc.statement}</p>
      {insufficient && (
        <p className="validation-refusal">
          Holdout sample: {sufficiencyLabel(mc.sufficiency).toLowerCase()} ({mc.trade_count}{' '}
          trades). The distribution below only describes the ordering of these trades; it is not
          evidence.
        </p>
      )}
      {mc.reason && <p className="validation-refusal">{mc.reason}</p>}
      {!pro && (
        <p className="sources-hint">
          If the same trades had arrived in a different order, what would the drawdowns and losing
          streaks have been? Trades are assumed independent; in real markets losses can cluster.
        </p>
      )}
      <dl className="sources-facts">
        <dt>Observed maximum drawdown</dt>
        <dd>{mc.observed_max_drawdown ?? MISSING_DISPLAY}</dd>
        <dt>Observed longest losing streak</dt>
        <dd>{mc.observed_max_loss_streak ?? MISSING_DISPLAY}</dd>
        <dt>Share of simulations with a drawdown at or below the observed one</dt>
        <dd>{formatValue(mc.drawdown_at_or_below_observed, 'ratio')}</dd>
      </dl>
      <div className="sources-table-wrap">
        <table className="sources-table">
          <caption>Distribution (percentiles; no &quot;best simulation&quot; is shown)</caption>
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">P5</th>
              <th scope="col">P25</th>
              <th scope="col">P50</th>
              <th scope="col">P75</th>
              <th scope="col">P95</th>
              <th scope="col">Most adverse</th>
            </tr>
          </thead>
          <tbody>
            <DistributionRow name="Maximum drawdown" d={mc.max_drawdown} />
            <DistributionRow name="Longest losing streak" d={mc.max_loss_streak} />
            {mc.config.method === 'BOOTSTRAP' && (
              <DistributionRow name="Total result" d={mc.terminal} />
            )}
          </tbody>
        </table>
      </div>
      {mc.terminal_invariant && (
        <p className="sources-hint">
          Reordering does not change the total result, so no distribution is shown for the total.
        </p>
      )}
      {pro && (
        <p className="sources-code">
          method={mc.config.method} · seed={mc.config.seed} · simulations={mc.config.simulations} ·
          trades={mc.trade_count} · sufficiency={mc.sufficiency}
        </p>
      )}
    </div>
  );
}

function TallyColumn({ label, t }: { label: string; t: TallyDto }): ReactNode {
  return (
    <section className="sources-card" aria-label={label}>
      <h4>{label}</h4>
      <dl className="sources-facts">
        <dt>Decisions evaluated</dt>
        <dd>{t.boundaries}</dd>
        <dt>Entry proposals</dt>
        <dd>
          {t.entry_proposals} (long {t.long_proposals} · short {t.short_proposals})
        </dd>
        <dt>No signal / wait</dt>
        <dd>
          {t.no_signal} / {t.wait}
        </dd>
        <dt>Unavailable</dt>
        <dd>{t.unavailable}</dd>
        <dt>Data gaps</dt>
        <dd>{t.gaps}</dd>
      </dl>
      {t.level_touches.length > 0 && (
        <ul className="sources-list" aria-label="Level touches">
          {t.level_touches.map(([name, count]) => (
            <li key={name}>
              <span className="sources-list__name">Level touch: {name}</span>
              <span>{count}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Shadow({ doc, pro }: SectionProps) {
  const shadow = doc.shadow;
  if (!shadow) {
    return (
      <p className="sources-empty">This validation was not compared with a Shadow Mode run.</p>
    );
  }
  if (!shadow.available || !shadow.comparison) {
    return (
      <div className="sources-stack">
        <p className="validation-refusal">
          The comparison could not be made. Two sides are compared only when they observed the same
          dataset, the same rules and parameters, the same decision timeframe and the same market
          time.
        </p>
        <ul className="validation-reasons">
          {shadow.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
    );
  }
  const c = shadow.comparison;
  return (
    <div className="sources-stack">
      <p className="validation-statement">{c.realized_result}</p>
      {!pro && (
        <p className="sources-hint">
          Shadow Mode records that price <strong>touched</strong> a level; that is not an executed
          trade. So only decisions are compared, never profit or loss.
        </p>
      )}
      <div className="sources-grid">
        <TallyColumn label="Backtest" t={c.backtest} />
        <TallyColumn label="Shadow Mode" t={c.shadow} />
      </div>
      <p>
        Proposal rate (backtest / shadow): {formatValue(c.proposal_rate[0], 'percentage')} /{' '}
        {formatValue(c.proposal_rate[1], 'percentage')}
      </p>
      {pro && (
        <p className="sources-code">
          long_share={c.long_share.join(' / ')} · shadow_unavailable_rate=
          {c.shadow_unavailable_rate ?? 'none'}
        </p>
      )}
    </div>
  );
}
