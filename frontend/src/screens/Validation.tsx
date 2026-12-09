import { SyntheticDemoBadge } from '../components/ResearchDemo';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  getValidation,
  getValidationCapability,
  listValidations,
  VALIDATION_PAGE_SIZE,
  type DistributionDto,
  type IntervalDto,
  type MetricDto,
  type RegimeReportDto,
  type SegmentDto,
  type TallyDto,
  type ValidationCapabilityDto,
  type ValidationDocumentDto,
  type ValidationSummaryDto,
} from '../api/validation';
import type { ExperienceMode } from '../components/AnalysisDashboard';
import { QuantileBands, SampleGauge, StatusStrip, ValueBars } from '../components/ResearchCharts';
import { ServerText } from '../components/ServerText';
import { useDeployment } from '../components/deploymentContext';
import { formatDecimal, formatTimestamp, formatValue, MISSING_DISPLAY } from '../format/display';
import { useT, type T } from '../i18n';
import { labelOf, parameterLabel, simulationValue } from './researchLabels';
import { ErrorNotice, Pager, TechFacts } from './researchShared';
import '../components/Sources.css';
import '../components/Validation.css';

/**
 * The research scorecard (strategy-validation workstream).
 *
 * Read-only by construction: it lists validations the backend published and
 * shows one, section by section. Nothing here starts, recomputes or edits a
 * validation, chooses a "best" variant, or turns a status into advice. Every
 * status, label and threshold arrives from the server with its reason; the
 * screen only translates the codes and arranges them. Server-written reasons
 * are shown through `ServerText`.
 *
 * "Insufficient evidence" is a legitimate research outcome and is explained
 * as one; it is never coloured as a failure or upgraded to anything better.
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

function count(value: number): string {
  return formatDecimal(String(value));
}

/** A metric: its value, or a dash with the server's own reason. */
function Metric({
  m,
  unit = 'unknown',
}: {
  m: MetricDto;
  unit?: 'percentage' | 'ratio' | 'unknown';
}) {
  if (m.value === null) {
    return m.reason ? (
      <>
        {MISSING_DISPLAY} (<ServerText text={m.reason} />)
      </>
    ) : (
      <>{MISSING_DISPLAY}</>
    );
  }
  return <>{formatValue(m.value, unit)}</>;
}

function yesNo(t: T, value: boolean | null, unknown: string): string {
  return value === null ? unknown : value ? t.common.yes : t.common.no;
}

function pairs(entries: readonly (readonly [string, string])[]): ReactNode {
  if (entries.length === 0) return MISSING_DISPLAY;
  return (
    <ul className="validation-pairs">
      {entries.map(([k, v]) => (
        <li key={k}>
          <code>{`${k} = ${v}`}</code>
        </li>
      ))}
    </ul>
  );
}

export interface ValidationScreenProps {
  readonly mode: ExperienceMode;
  /** Optional: the shell's primary navigation already offers Dashboard. */
  readonly onBack?: () => void;
}

export function ValidationScreen({ mode, onBack }: ValidationScreenProps) {
  const t = useT();
  const v = t.validation;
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
      <section className="sources-banner" role="note" aria-label={v.banner.label}>
        <p className="sources-banner__title">{v.banner.title}</p>
        <p>
          {v.banner.bodyBefore}
          <strong>{v.banner.bodyStrong}</strong>
          {v.banner.bodyAfter}
        </p>
      </section>

      <div className="sources-screen__row">
        {onBack ? (
          <button type="button" onClick={onBack}>
            {v.back}
          </button>
        ) : null}
        <h2 className="sources-screen__heading">{v.title}</h2>
      </div>

      {capability.isError && <ErrorNotice error={capability.error} className="sources-error" />}
      {capability.data && <Capability dto={capability.data} pro={pro} />}

      {list.isError && <ErrorNotice error={list.error} className="sources-error" />}
      {list.isLoading && <p className="sources-empty">{t.common.loading}</p>}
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
  const t = useT();
  const c = t.validation.capability;
  const deployment = useDeployment();
  const policy = dto.sample_policy;
  return (
    <section className="sources-card" aria-labelledby="validation-capability">
      <h3 id="validation-capability">{c.heading}</h3>
      {dto.available ? (
        <>
          <p>{deployment.kind === 'demo' ? c.availableDemo : c.available}</p>
          <p className="sources-hint">{c.readOnly}</p>
        </>
      ) : (
        <>
          <p className="validation-refusal">
            <strong>{c.refusalStrong}</strong>
            {c.refusalBody}
          </p>
          <p className="sources-hint">{c.refusalNext}</p>
        </>
      )}
      <TechFacts
        rows={[
          [
            c.thresholdsLabel,
            c.thresholds(
              count(policy.minimum_trades),
              count(policy.adequate_trades - 1),
              count(policy.adequate_trades),
              count(policy.minimum_group_trades),
            ),
          ],
          [c.regimeSourceLabel, c.regimeSource],
        ]}
      />
      <p className="sources-hint">{c.thresholdsHint}</p>
      <details className="research-details" open={pro}>
        <summary>{t.common.technicalDetails}</summary>
        <ServerText text={dto.reason} as="p" />
        {pro && (
          <TechFacts
            label={c.techLabel}
            rows={[
              [c.techAvailable, dto.available ? t.common.yes : t.common.no],
              [c.techRefusal, <code key="r">{dto.refusal_code ?? t.common.none}</code>],
              [c.techPolicy, <code key="p">{policy.policy}</code>],
              [c.techMaxRuns, count(dto.max_runs)],
              [c.techMaxParameters, count(dto.max_parameters)],
              [c.techMaxCosts, count(dto.max_cost_scenarios)],
              [c.techMaxWindows, count(dto.max_walk_forward_windows)],
              [
                c.techMonteCarlo,
                `${count(dto.monte_carlo_simulations[0])}–${count(dto.monte_carlo_simulations[1])}`,
              ],
              [c.techRegimeTimeframe, dto.default_regime_timeframe],
            ]}
          />
        )}
      </details>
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
  const t = useT();
  const l = t.validation.list;
  if (total === 0) {
    return (
      <section className="sources-card" aria-labelledby="validation-list">
        <h3 id="validation-list">{l.heading}</h3>
        <p className="sources-empty">{l.empty}</p>
      </section>
    );
  }
  return (
    <section className="sources-card" aria-labelledby="validation-list">
      <h3 id="validation-list">{l.headingCount(count(total))}</h3>
      <p className="sources-hint">{l.verdictNote}</p>
      <div className="sources-table-wrap">
        <table className="sources-table validation-list">
          <caption>{l.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{l.symbol}</th>
              <th scope="col">{l.strategy}</th>
              <th scope="col" className="validation-num">
                {l.holdoutTrades}
              </th>
              <th scope="col">{l.published}</th>
              {pro && <th scope="col">{l.id}</th>}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const date = formatTimestamp(item.created_at);
              return (
                <tr
                  key={item.validation_id}
                  className={selected === item.validation_id ? 'is-selected' : undefined}
                >
                  <th scope="row">
                    <button
                      type="button"
                      aria-pressed={selected === item.validation_id}
                      aria-label={l.openLabel(item.symbol, date)}
                      onClick={() => onSelect(item.validation_id)}
                    >
                      {item.symbol}
                    </button>
                  </th>
                  <td>
                    <code>
                      {item.strategy_id} {item.strategy_version}
                    </code>
                  </td>
                  <td className="validation-num">{count(item.holdout_trades)}</td>
                  <td>{date}</td>
                  {pro && (
                    <td>
                      <code>{item.validation_id}</code>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager
        offset={offset}
        pageSize={VALIDATION_PAGE_SIZE}
        shown={items.length}
        total={total}
        onPage={onPage}
        label={l.pagination}
      />
    </section>
  );
}

function Detail({ id, pro }: { id: string; pro: boolean }) {
  const t = useT();
  const v = t.validation;
  const deployment = useDeployment();
  const [tab, setTab] = useState<Tab>('overview');
  const detail = useQuery({
    queryKey: ['validation', id],
    queryFn: ({ signal }) => getValidation(id, signal),
  });
  if (detail.isError) return <ErrorNotice error={detail.error} className="sources-error" />;
  if (!detail.data) return <p className="sources-empty">{t.common.loading}</p>;
  const doc = detail.data.document;
  const source = doc.provenance.dataset_provenance;

  return (
    <section className="sources-stack" aria-labelledby="validation-detail">
      <h3 id="validation-detail" className="sources-screen__heading">
        <span data-i18n-exempt>
          {doc.provenance.symbol} · {doc.provenance.strategy_id} {doc.provenance.strategy_version}
        </span>{' '}
        <SyntheticDemoBadge />
      </h3>
      <p className="sources-hint">
        {v.detail.computedOnce} {v.detail.dataSource}:{' '}
        {source === 'USER_SUPPLIED_STORED_HISTORICAL_DATASET' ? (
          deployment.kind === 'demo' ? (
            v.detail.sourceDemo
          ) : (
            v.detail.sourceUploaded
          )
        ) : (
          <code>{source}</code>
        )}
      </p>

      <div className="sources-tabs" role="tablist" aria-label={v.detail.label}>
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
            {v.tabs[name]}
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
  const t = useT();
  const v = t.validation;
  const o = v.overview;
  const anyInsufficient = doc.scorecard.dimensions.some(
    (d) => d.status === 'INSUFFICIENT_EVIDENCE',
  );
  return (
    <div className="sources-stack">
      <ServerText text={doc.scorecard.statement} as="p" className="validation-statement" />
      <StatusStrip
        label={v.charts.scorecard}
        items={doc.scorecard.dimensions.map((d) => ({
          key: d.dimension,
          label: v.dimension[d.dimension],
          status: d.status,
          statusLabel: v.status[d.status],
        }))}
      />
      {!pro && <p className="sources-hint">{o.separate}</p>}
      {anyInsufficient && <p className="validation-explain">{o.insufficientExplained}</p>}
      <ul className="validation-scorecard" aria-label={o.scorecardLabel}>
        {doc.scorecard.dimensions.map((d) => (
          <li key={d.dimension} className="sources-card">
            <div className="validation-dimension">
              <h4>{v.dimension[d.dimension]}</h4>
              <span className={`validation-status validation-status--${d.status}`}>
                {v.status[d.status]}
              </span>
            </div>
            {!pro && <p className="sources-hint">{v.dimensionHint[d.dimension]}</p>}
            <ul className="validation-reasons">
              {d.reasons.map((reason) => (
                <ServerText key={reason} text={reason} as="li" />
              ))}
            </ul>
            {pro && (
              <TechFacts
                className="research-facts validation-pro"
                rows={[
                  [
                    o.code,
                    <code key="c">
                      {d.dimension} · {d.status}
                    </code>,
                  ],
                  [o.rule, <ServerText key="r" text={d.rule} />],
                  ...(d.thresholds.length > 0
                    ? ([[o.thresholds, pairs(d.thresholds)]] as [string, ReactNode][])
                    : []),
                  ...(d.evidence.length > 0
                    ? ([[o.evidence, pairs(d.evidence)]] as [string, ReactNode][])
                    : []),
                  ...(d.missing.length > 0
                    ? ([
                        [
                          o.missing,
                          <ul key="m" className="validation-pairs">
                            {d.missing.map((item) => (
                              <li key={item}>
                                <code>{item}</code>
                              </li>
                            ))}
                          </ul>,
                        ],
                      ] as [string, ReactNode][])
                    : []),
                ]}
              />
            )}
          </li>
        ))}
      </ul>
      <Provenance doc={doc} pro={pro} />
    </div>
  );
}

function Provenance({ doc, pro }: SectionProps) {
  const t = useT();
  const p = doc.provenance;
  const n = t.validation.provenance;
  const status = (key: string) => {
    const value = p.financial_metadata[key];
    return value === undefined ? t.common.none : labelOf(n.metadataStatus, value);
  };
  const sim = (key: string) => {
    const value = p.simulation[key];
    return value === undefined ? MISSING_DISPLAY : simulationValue(t, value);
  };
  const rows: [string, ReactNode][] = [
    [n.range, `${formatTimestamp(p.data_start)} – ${formatTimestamp(p.data_end)}`],
    [n.driver, p.driver],
    [n.slippage, sim('slippage_mode')],
    [n.fees, sim('fee_mode')],
    [
      n.metadata,
      `${n.multiplier}: ${status('multiplier_status')} · ${n.tickSize}: ${status('tick_size_status')}`,
    ],
    [n.evaluatedAt, formatTimestamp(p.evaluated_at)],
  ];
  if (pro) {
    rows.push(
      [n.dataset, <code key="d">{p.dataset_id}</code>],
      [n.rules, <code key="r">{p.rules_version}</code>],
      [n.runner, <code key="u">{p.runner_version}</code>],
      [
        n.parameters,
        <ul key="p" className="validation-pairs">
          {Object.entries(p.strategy_parameters).map(([k, value]) => (
            <li key={k}>
              {parameterLabel(t, k)}: {value} <code>{k}</code>
            </li>
          ))}
        </ul>,
      ],
      [n.metadataRaw, pairs(Object.entries(p.financial_metadata))],
      [
        n.runs,
        <ul key="runs" className="validation-pairs">
          {Object.entries(p.run_ids).map(([label, run]) => (
            <li key={label}>
              <code>{`${label}: ${run} (${p.run_fingerprints[label] ?? '?'})`}</code>
            </li>
          ))}
        </ul>,
      ],
    );
  }
  return (
    <section className="sources-card" aria-labelledby="validation-provenance">
      <h4 id="validation-provenance">{n.heading}</h4>
      <TechFacts rows={rows} />
    </section>
  );
}

function SegmentRow({ name, segment }: { name: string; segment: SegmentDto }) {
  const t = useT();
  return (
    <tr>
      <th scope="row">{name}</th>
      <td className="validation-num">{count(segment.trade_count)}</td>
      <td>{t.validation.sufficiency[segment.sufficiency]}</td>
      <td className="validation-num">
        <Metric m={segment.expectancy} />
      </td>
      <td className="validation-num">
        <Metric m={segment.win_rate} unit="percentage" />
      </td>
      <td className="validation-num">
        <Metric m={segment.total_result} />
      </td>
      <td className="validation-num">
        <Metric m={segment.drawdown.max_drawdown} />
      </td>
    </tr>
  );
}

function Partitions({ doc, pro }: SectionProps) {
  const t = useT();
  const s = t.validation.segment;
  const plan = doc.provenance.plan;
  const rows: [string, SegmentDto, { start: string; end: string }][] = [
    [s.development, doc.in_sample, plan.development],
    ...(doc.validation && plan.validation
      ? ([[s.validation, doc.validation, plan.validation]] as [
          string,
          SegmentDto,
          { start: string; end: string },
        ][])
      : []),
    [s.holdout, doc.out_of_sample, plan.holdout],
  ];
  return (
    <div className="sources-stack">
      {!pro && <p className="sources-hint">{s.timeOrder}</p>}
      <div className="sources-table-wrap">
        <table className="sources-table">
          <caption>{s.caption(labelOf(s.basis, doc.in_sample.basis))}</caption>
          <thead>
            <tr>
              <th scope="col">{s.period}</th>
              <th scope="col">{s.trades}</th>
              <th scope="col">{s.sample}</th>
              <th scope="col">{s.expectancy}</th>
              <th scope="col">{s.winRate}</th>
              <th scope="col">{s.total}</th>
              <th scope="col">{s.maxDrawdown}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, segment]) => (
              <SegmentRow key={name} name={name} segment={segment} />
            ))}
          </tbody>
        </table>
      </div>
      <ValueBars
        label={t.validation.charts.segments}
        valueLegend={t.validation.charts.expectancy}
        missing={t.validation.charts.notComputable}
        rows={rows.map(([name, segment]) => ({
          key: name,
          label: name,
          value: segment.expectancy.value,
        }))}
      />
      <SampleGauge
        trades={doc.out_of_sample.trade_count}
        minimum={doc.sample_rules.minimum_trades}
        adequate={doc.sample_rules.adequate_trades}
        label={t.validation.charts.sample(
          count(doc.out_of_sample.trade_count),
          count(doc.sample_rules.minimum_trades),
          count(doc.sample_rules.adequate_trades),
        )}
        minimumLabel={t.validation.charts.minimum}
        adequateLabel={t.validation.charts.adequate}
      />
      <p className="sources-hint">
        {t.validation.charts.sample(
          count(doc.out_of_sample.trade_count),
          count(doc.sample_rules.minimum_trades),
          count(doc.sample_rules.adequate_trades),
        )}{' '}
        {t.validation.sufficiency[doc.out_of_sample.sufficiency]}
      </p>
      <TechFacts
        label={s.windowsLabel}
        rows={rows.map(([name, , w]) => [
          name,
          `${formatTimestamp(w.start)} – ${formatTimestamp(w.end)}`,
        ])}
      />
      <p className="sources-hint">{s.straddling(count(doc.straddling))}</p>
      <Intervals segment={doc.out_of_sample} pro={pro} />
    </div>
  );
}

function Interval({ i, pro }: { i: IntervalDto; pro: boolean }) {
  const t = useT();
  const n = t.validation.intervals;
  return (
    <>
      {i.lower === null || i.upper === null ? (
        <>
          {MISSING_DISPLAY} ({i.reason ? <ServerText text={i.reason} /> : n.notComputed})
        </>
      ) : (
        `${formatDecimal(i.lower)} – ${formatDecimal(i.upper)}`
      )}
      {i.caveats.length > 0 && (
        <span className="sources-hint">
          {' '}
          {n.caveats}:{' '}
          {i.caveats.map((caveat) => (
            <ServerText key={caveat} text={caveat} />
          ))}
        </span>
      )}
      {pro && (
        <TechFacts
          rows={[
            [n.method, <code key="m">{i.method}</code>],
            [n.assumption, <ServerText key="a" text={i.assumption} />],
          ]}
        />
      )}
    </>
  );
}

function Intervals({ segment, pro }: { segment: SegmentDto; pro: boolean }) {
  const n = useT().validation.intervals;
  return (
    <section className="sources-card" aria-labelledby="validation-intervals">
      <h4 id="validation-intervals">{n.heading}</h4>
      <TechFacts
        rows={[
          [n.winRate, <Interval key="w" i={segment.win_rate_interval} pro={pro} />],
          [n.expectancy, <Interval key="e" i={segment.expectancy_interval} pro={pro} />],
        ]}
      />
    </section>
  );
}

function WalkForward({ doc, pro }: SectionProps) {
  const t = useT();
  const w = t.validation.walk;
  const wf = doc.walk_forward;
  if (!wf) return <p className="sources-empty">{w.none}</p>;
  return (
    <div className="sources-stack">
      {!pro && <p className="sources-hint">{w.hint}</p>}
      <p>
        {w.summary(count(wf.positive), count(wf.non_positive), count(wf.insufficient))}
        {wf.worst_window !== null && w.worst(String(wf.worst_window))}
      </p>
      <ValueBars
        label={t.validation.charts.walk}
        valueLegend={t.validation.charts.evaluation}
        compareLegend={t.validation.charts.development}
        missing={t.validation.charts.notComputable}
        rows={wf.windows.map((item) => ({
          key: String(item.window.index),
          label: t.validation.charts.window(String(item.window.index)),
          value: item.evaluation.expectancy.value,
          compare: item.development.expectancy.value,
        }))}
      />
      <div className="sources-table-wrap">
        <table className="sources-table">
          <caption>{w.caption}</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">{w.evaluation}</th>
              <th scope="col">{t.validation.segment.trades}</th>
              <th scope="col">{t.validation.segment.sample}</th>
              <th scope="col">{t.validation.segment.expectancy}</th>
              {pro && <th scope="col">{w.devExpectancy}</th>}
              {pro && <th scope="col">{w.excluded}</th>}
            </tr>
          </thead>
          <tbody>
            {wf.windows.map((item) => (
              <tr key={item.window.index}>
                <th scope="row">{item.window.index}</th>
                <td>
                  {formatTimestamp(item.window.evaluation.start)} –{' '}
                  {formatTimestamp(item.window.evaluation.end)}
                </td>
                <td className="validation-num">{count(item.evaluation.trade_count)}</td>
                <td>{t.validation.sufficiency[item.evaluation.sufficiency]}</td>
                <td className="validation-num">
                  <Metric m={item.evaluation.expectancy} />
                </td>
                {pro && (
                  <td className="validation-num">
                    <Metric m={item.development.expectancy} />
                  </td>
                )}
                {pro && <td className="validation-num">{count(item.excluded)}</td>}
              </tr>
            ))}
            <tr>
              <th scope="row">—</th>
              <td>{w.pooled}</td>
              <td className="validation-num">{count(wf.pooled_evaluation.trade_count)}</td>
              <td>{t.validation.sufficiency[wf.pooled_evaluation.sufficiency]}</td>
              <td className="validation-num">
                <Metric m={wf.pooled_evaluation.expectancy} />
              </td>
              {pro && <td />}
              {pro && <td />}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RegimeTable({ name, report }: { name: string; report: RegimeReportDto }) {
  const t = useT();
  const r = t.validation.regimes;
  return (
    <div className="sources-table-wrap">
      <table className="sources-table">
        <caption>
          {r.caption(name, count(report.tagged_trades), count(report.total_trades))}
        </caption>
        <thead>
          <tr>
            <th scope="col">{r.regime}</th>
            <th scope="col">{r.trades}</th>
            <th scope="col">{r.sufficient}</th>
            <th scope="col">{r.expectancy}</th>
          </tr>
        </thead>
        <tbody>
          {report.slices.map((s) => (
            <tr key={s.regime}>
              <th scope="row">{labelOf(r.name, s.regime)}</th>
              <td className="validation-num">{count(s.metrics.trade_count)}</td>
              <td>{s.sufficient ? t.common.yes : r.belowThreshold}</td>
              <td className="validation-num">
                <Metric m={s.metrics.expectancy} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Regimes({ doc, pro }: SectionProps) {
  const t = useT();
  const r = t.validation.regimes;
  return (
    <div className="sources-stack">
      {!pro && <p className="sources-hint">{r.hint}</p>}
      {doc.regime_unavailable && (
        <div className="validation-refusal">
          <strong>{r.unavailable}</strong> <ServerText text={doc.regime_unavailable} />
        </div>
      )}
      {doc.regime_timeframe && <p>{r.timeframe(doc.regime_timeframe)}</p>}
      <RegimeTable name={r.holdout} report={doc.regimes} />
      <RegimeTable name={r.development} report={doc.development_regimes} />
      {doc.regimes.concentrated_in && (
        <p className="validation-refusal">
          {r.concentrated(labelOf(r.name, doc.regimes.concentrated_in))}
        </p>
      )}
      {pro && doc.decision_regimes.length > 0 && (
        <div className="sources-table-wrap">
          <table className="sources-table">
            <caption>{r.decisionCaption(count(doc.decision_regimes.length))}</caption>
            <thead>
              <tr>
                <th scope="col">{r.decision}</th>
                <th scope="col">{r.regime}</th>
                <th scope="col">{r.lastCandle}</th>
                <th scope="col">{r.candles}</th>
                <th scope="col">{r.reason}</th>
              </tr>
            </thead>
            <tbody>
              {doc.decision_regimes.map((item) => (
                <tr key={`${item.run_id}-${item.decision_sequence}`}>
                  <th scope="row">{formatTimestamp(item.decided_at)}</th>
                  <td>{item.regime === null ? r.unknown : labelOf(r.name, item.regime)}</td>
                  <td>{formatTimestamp(item.inputs_through)}</td>
                  <td className="validation-num">{count(item.candle_count)}</td>
                  <td>
                    <ServerText text={item.reason} />
                  </td>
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
  const t = useT();
  const r = t.validation.robustness;
  const costs = doc.costs;
  const parameters = doc.parameters;
  return (
    <div className="sources-stack">
      {!pro && <p className="sources-hint">{r.hint}</p>}
      <section className="sources-card" aria-labelledby="validation-costs">
        <h4 id="validation-costs">{r.costs}</h4>
        {costs === null ? (
          <p className="sources-empty">{r.noCosts}</p>
        ) : (
          <>
            <ValueBars
              label={t.validation.charts.costs}
              valueLegend={t.validation.charts.change}
              missing={t.validation.charts.notComputable}
              rows={costs.expectancy_change.map(([name, change]) => ({
                key: name,
                label: name,
                value: change.value,
              }))}
            />
            <div className="sources-table-wrap">
              <table className="sources-table">
                <thead>
                  <tr>
                    <th scope="col">{r.costs}</th>
                    <th scope="col">{r.expectancyChange}</th>
                    <th scope="col">{r.staysPositive}</th>
                    {pro && <th scope="col">{r.assumptions}</th>}
                  </tr>
                </thead>
                <tbody>
                  {costs.expectancy_change.map(([name, change]) => {
                    const survives = costs.survives.find(([n]) => n === name)?.[1] ?? null;
                    return (
                      <tr key={name}>
                        <th scope="row" data-i18n-exempt>
                          {name}
                        </th>
                        <td className="validation-num">
                          <Metric m={change} />
                        </td>
                        <td>{yesNo(t, survives, r.unknown)}</td>
                        {pro && (
                          <td>
                            {pairs(
                              Object.entries(
                                costs.scenarios.find((s) => s.name === name)?.assumptions ?? {},
                              ),
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      <section className="sources-card" aria-labelledby="validation-parameters">
        <h4 id="validation-parameters">{r.parameters}</h4>
        {parameters === null ? (
          <p className="sources-empty">{r.noParameters}</p>
        ) : (
          <>
            <TechFacts
              rows={[
                [r.anyFlip, yesNo(t, parameters.any_sign_flip, r.unknown)],
                [
                  r.largestChange,
                  parameters.largest_relative_change === null
                    ? MISSING_DISPLAY
                    : formatDecimal(parameters.largest_relative_change),
                ],
              ]}
            />
            <ValueBars
              label={t.validation.charts.parameters}
              valueLegend={t.validation.charts.expectancy}
              missing={t.validation.charts.notComputable}
              rows={parameters.rows.map((item) => ({
                key: `${item.row.parameter ?? 'base'}-${item.row.role}`,
                label:
                  item.row.parameter === null
                    ? r.base
                    : `${parameterLabel(t, item.row.parameter)} ${
                        item.row.value === null ? '' : formatDecimal(item.row.value)
                      }`.trim(),
                value: item.metrics.expectancy.value,
              }))}
            />
            <div className="sources-table-wrap">
              <table className="sources-table">
                <caption>{r.tableCaption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{r.parameter}</th>
                    <th scope="col">{r.role}</th>
                    <th scope="col">{r.value}</th>
                    <th scope="col">{r.trades}</th>
                    <th scope="col">{r.expectancy}</th>
                    <th scope="col">{r.signReversed}</th>
                  </tr>
                </thead>
                <tbody>
                  {parameters.rows.map((item) => (
                    <tr key={`${item.row.parameter ?? 'base'}-${item.row.role}`}>
                      <th scope="row">
                        {item.row.parameter === null
                          ? r.base
                          : parameterLabel(t, item.row.parameter)}
                        {pro && item.row.parameter !== null ? (
                          <>
                            {' '}
                            <code>{item.row.parameter}</code>
                          </>
                        ) : null}
                      </th>
                      <td>{r.roleName[item.row.role]}</td>
                      <td className="validation-num">
                        {item.row.value === null ? MISSING_DISPLAY : formatDecimal(item.row.value)}
                      </td>
                      <td className="validation-num">{count(item.row.sample.trade_count)}</td>
                      <td className="validation-num">
                        <Metric m={item.metrics.expectancy} />
                      </td>
                      <td>
                        {item.row.role === 'BASE'
                          ? MISSING_DISPLAY
                          : yesNo(t, item.sign_flip, r.unknown)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      <section className="sources-card" aria-labelledby="validation-concentration">
        <h4 id="validation-concentration">{r.concentration}</h4>
        <div className="sources-table-wrap">
          <table className="sources-table">
            <thead>
              <tr>
                <th scope="col">{r.concentration}</th>
                <th scope="col">{r.shareOfGains}</th>
                <th scope="col">{r.totalWithout}</th>
                <th scope="col">{r.signChanges}</th>
              </tr>
            </thead>
            <tbody>
              {doc.concentration.map((c) => (
                <tr key={c.top}>
                  <th scope="row">{r.top(count(c.top))}</th>
                  <td className="validation-num">
                    <Metric m={c.winners_share} unit="percentage" />
                  </td>
                  <td className="validation-num">
                    <Metric m={c.total_without} />
                  </td>
                  <td>{yesNo(t, c.sign_changes, r.unknown)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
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
      {[d.p05, d.p25, d.p50, d.p75, d.p95, d.adverse_extreme].map((value, index) => (
        <td key={index} className="validation-num">
          {formatDecimal(value)}
        </td>
      ))}
    </tr>
  );
}

function quantiles(d: DistributionDto) {
  return { p05: d.p05, p25: d.p25, p50: d.p50, p75: d.p75, p95: d.p95, adverse: d.adverse_extreme };
}

function MonteCarlo({ doc, pro }: SectionProps) {
  const t = useT();
  const m = t.validation.sequenceRisk;
  const mc = doc.monte_carlo;
  if (!mc) return <p className="sources-empty">{m.none}</p>;
  const insufficient = mc.sufficiency !== 'ADEQUATE' && mc.sufficiency !== 'LIMITED';
  const sample = labelOf(t.validation.sufficiency, mc.sufficiency);
  return (
    <div className="sources-stack">
      <ServerText text={mc.statement} as="p" className="validation-statement" />
      {insufficient && (
        <p className="validation-refusal">
          {m.insufficient(sample.toLocaleLowerCase(), count(mc.trade_count))}
        </p>
      )}
      {mc.reason && <ServerText text={mc.reason} as="p" className="validation-refusal" />}
      {!pro && <p className="sources-hint">{m.hint}</p>}
      <TechFacts
        rows={[
          [
            m.observedDrawdown,
            mc.observed_max_drawdown === null
              ? MISSING_DISPLAY
              : formatDecimal(mc.observed_max_drawdown),
          ],
          [
            m.observedStreak,
            mc.observed_max_loss_streak === null
              ? MISSING_DISPLAY
              : count(mc.observed_max_loss_streak),
          ],
          [m.shareAtOrBelow, formatValue(mc.drawdown_at_or_below_observed, 'ratio')],
        ]}
      />
      <QuantileBands
        label={t.validation.charts.sequence}
        observedLegend={t.validation.charts.observed}
        adverseLegend={t.validation.charts.adverse}
        rows={[
          ...(mc.max_drawdown
            ? [
                {
                  key: 'drawdown',
                  label: m.maxDrawdown,
                  ...quantiles(mc.max_drawdown),
                  observed: mc.observed_max_drawdown,
                },
              ]
            : []),
          ...(mc.max_loss_streak
            ? [
                {
                  key: 'streak',
                  label: m.lossStreak,
                  ...quantiles(mc.max_loss_streak),
                  observed:
                    mc.observed_max_loss_streak === null
                      ? null
                      : String(mc.observed_max_loss_streak),
                },
              ]
            : []),
          ...(mc.config.method === 'BOOTSTRAP' && mc.terminal
            ? [{ key: 'total', label: m.total, ...quantiles(mc.terminal) }]
            : []),
        ]}
      />
      <div className="sources-table-wrap">
        <table className="sources-table">
          <caption>{m.caption}</caption>
          <thead>
            <tr>
              <th scope="col">{m.measure}</th>
              <th scope="col">P5</th>
              <th scope="col">P25</th>
              <th scope="col">P50</th>
              <th scope="col">P75</th>
              <th scope="col">P95</th>
              <th scope="col">{m.mostAdverse}</th>
            </tr>
          </thead>
          <tbody>
            <DistributionRow name={m.maxDrawdown} d={mc.max_drawdown} />
            <DistributionRow name={m.lossStreak} d={mc.max_loss_streak} />
            {mc.config.method === 'BOOTSTRAP' && <DistributionRow name={m.total} d={mc.terminal} />}
          </tbody>
        </table>
      </div>
      {mc.terminal_invariant && <p className="sources-hint">{m.invariant}</p>}
      {pro && (
        <TechFacts
          label={m.techLabel}
          rows={[
            [m.method, `${m.methodName[mc.config.method]}`],
            [m.seed, <code key="s">{mc.config.seed}</code>],
            [m.simulations, count(mc.config.simulations)],
            [m.trades, count(mc.trade_count)],
            [m.sufficiency, sample],
          ]}
        />
      )}
    </div>
  );
}

function TallyColumn({ label, tally }: { label: string; tally: TallyDto }) {
  const s = useT().validation.shadow;
  return (
    <section className="sources-card" aria-label={label}>
      <h4>{label}</h4>
      <TechFacts
        rows={[
          [s.decisions, count(tally.boundaries)],
          [
            s.proposals,
            s.proposalsDetail(
              count(tally.entry_proposals),
              count(tally.long_proposals),
              count(tally.short_proposals),
            ),
          ],
          [s.noSignalWait, `${count(tally.no_signal)} / ${count(tally.wait)}`],
          [s.unavailable, count(tally.unavailable)],
          [s.gaps, count(tally.gaps)],
        ]}
      />
      {tally.level_touches.length > 0 && (
        <ul className="sources-list" aria-label={s.touchesLabel}>
          {tally.level_touches.map(([name, value]) => (
            <li key={name}>
              <span className="sources-list__name">{s.levelTouch(name)}</span>
              <span>{count(value)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Shadow({ doc, pro }: SectionProps) {
  const s = useT().validation.shadow;
  const shadow = doc.shadow;
  if (!shadow) return <p className="sources-empty">{s.none}</p>;
  if (!shadow.available || !shadow.comparison) {
    return (
      <div className="sources-stack">
        <p className="validation-refusal">{s.incompatible}</p>
        <ul className="validation-reasons">
          {shadow.reasons.map((reason) => (
            <ServerText key={reason} text={reason} as="li" />
          ))}
        </ul>
      </div>
    );
  }
  const c = shadow.comparison;
  const rate = (value: string | null) => formatValue(value, 'percentage');
  return (
    <div className="sources-stack">
      <ServerText text={c.realized_result} as="p" className="validation-statement" />
      {!pro && (
        <p className="sources-hint">
          {s.hintBefore}
          <strong>{s.hintStrong}</strong>
          {s.hintAfter}
        </p>
      )}
      <div className="sources-grid">
        <TallyColumn label={s.backtest} tally={c.backtest} />
        <TallyColumn label={s.shadowName} tally={c.shadow} />
      </div>
      <p>{s.proposalRate(rate(c.proposal_rate[0]), rate(c.proposal_rate[1]))}</p>
      {pro && (
        <TechFacts
          rows={[
            [s.longShare, `${rate(c.long_share[0])} / ${rate(c.long_share[1])}`],
            [
              s.unavailableRate,
              c.shadow_unavailable_rate === null ? s.none2 : rate(c.shadow_unavailable_rate),
            ],
          ]}
        />
      )}
    </div>
  );
}
