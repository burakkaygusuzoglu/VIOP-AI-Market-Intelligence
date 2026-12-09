import { SyntheticDemoBadge } from './ResearchDemo';
import type { MetricDto, PerformanceDto } from '../api/performance';
import {
  MISSING,
  codeLabel,
  coverageSentence,
  metricReason,
  metricText,
  percentExact,
  percentText,
  statusLabel,
  streakSentence,
  timelineRows,
} from '../domain/performance';
import { formatDecimal } from '../format/display';
import { useT } from '../i18n';
import { ResultCurve } from './ResultCurve';
import { ServerText } from './ServerText';
import type { ExperienceMode } from './AnalysisDashboard';

/**
 * What the simulated history actually says.
 *
 * Each figure is printed as the server sent it (in the reader's separators),
 * next to the population it describes. A figure the server could not compute
 * shows a dash, a status in words and the server's reason in its place - a
 * zero would be a different claim entirely. Rendered by Performance, Backtest
 * and Replay; its props are deliberately just the response and the mode.
 */

interface MetricCardProps {
  readonly label: string;
  readonly text: string;
  readonly metric: MetricDto;
  readonly hint?: string | undefined;
  /** The exact value, when `text` is a rounded display of it. */
  readonly exact?: string | undefined;
}

function MetricCard({ label, text, metric, hint, exact }: MetricCardProps) {
  const t = useT();
  const reason = metricReason(metric);
  const missing = text === MISSING;
  return (
    <div className={`perf-metric perf-metric--${metric.status.toLowerCase()}`}>
      <dt>{label}</dt>
      <dd>
        {/* aria-label is not allowed on a plain span, so a missing value is
            said in visually hidden text instead of the dash. */}
        <span className="perf-metric__value" title={exact}>
          {missing ? (
            <>
              <span aria-hidden="true">{text}</span>
              <span className="visually-hidden">{t.performance.noValue}</span>
            </>
          ) : (
            text
          )}
        </span>
        {metric.status !== 'AVAILABLE' && (
          <span className="perf-metric__status">{statusLabel(metric.status, t.performance)}</span>
        )}
        {reason && <ServerText className="perf-metric__reason" text={reason} />}
        {hint && metric.status === 'AVAILABLE' && <span className="perf-metric__hint">{hint}</span>}
      </dd>
    </div>
  );
}

export interface PerformanceOverviewProps {
  readonly dto: PerformanceDto;
  readonly mode: ExperienceMode;
}

export function PerformanceOverview({ dto, mode }: PerformanceOverviewProps) {
  const t = useT();
  const m = t.performance;
  const o = m.overview;
  const streak = streakSentence(dto, m);
  const rows = timelineRows(dto);
  const basis = codeLabel(o.basisLabel, dto.basis);

  return (
    <section className="perf-overview" aria-labelledby="perf-overview-heading">
      <div className="perf-overview__header">
        <h3 id="perf-overview-heading">
          {o.heading} <SyntheticDemoBadge />
        </h3>
        <p className="perf-basis">
          {o.basis} <strong>{basis}</strong>
        </p>
      </div>
      <p className="perf-coverage">{coverageSentence(dto, m)}</p>

      {dto.sample_size === 0 ? (
        <div className="perf-empty" role="status">
          <p>{o.empty}</p>
          <p>{o.emptyNext}</p>
        </div>
      ) : (
        <dl className="perf-metrics">
          <MetricCard
            label={o.winRate}
            text={percentText(dto.win_rate)}
            exact={percentExact(dto.win_rate, m)}
            metric={dto.win_rate}
            hint={
              dto.win_rate.numerator !== null && dto.win_rate.denominator !== null
                ? o.winRateHint(dto.win_rate.numerator, dto.win_rate.denominator)
                : undefined
            }
          />
          <MetricCard
            label={o.gross}
            text={metricText(dto.realized_gross)}
            metric={dto.realized_gross}
          />
          <MetricCard label={o.fees} text={metricText(dto.fees_known)} metric={dto.fees_known} />
          <MetricCard label={o.net} text={metricText(dto.realized_net)} metric={dto.realized_net} />
          <MetricCard
            label={o.expectancy}
            text={metricText(dto.expectancy)}
            metric={dto.expectancy}
            hint={o.expectancySample(dto.expectancy.sample_size)}
          />
          <MetricCard
            label={o.profitFactor}
            text={metricText(dto.profit_factor)}
            metric={dto.profit_factor}
          />
          <MetricCard
            label={o.maxDrawdown}
            text={metricText(dto.max_drawdown_absolute)}
            metric={dto.max_drawdown_absolute}
          />
          <MetricCard
            label={o.unrealized}
            text={metricText(dto.unrealized_gross_open)}
            metric={dto.unrealized_gross_open}
          />
        </dl>
      )}

      <section className="perf-accounting" aria-labelledby="perf-accounting-heading">
        <h4 id="perf-accounting-heading">{m.accounting.heading}</h4>
        <p className="perf-accounting__note">{m.accounting.note}</p>
        <dl className="perf-metrics">
          <MetricCard
            label={m.accounting.gross}
            text={metricText(dto.realized_accounting.gross)}
            metric={dto.realized_accounting.gross}
            hint={m.accounting.hint(
              dto.realized_accounting.fill_count,
              dto.realized_accounting.from_completed_positions,
              dto.realized_accounting.from_open_positions,
            )}
          />
          <MetricCard
            label={m.accounting.fees}
            text={metricText(dto.realized_accounting.fees_known)}
            metric={dto.realized_accounting.fees_known}
          />
          <MetricCard
            label={m.accounting.net}
            text={metricText(dto.realized_accounting.net)}
            metric={dto.realized_accounting.net}
          />
        </dl>
      </section>

      <div className="perf-counts">
        <h4>{m.counts.heading}</h4>
        <ul>
          <li>
            {m.counts.completed} <strong>{dto.sample_size}</strong>
          </li>
          <li>
            {m.counts.open} <strong>{dto.counts.open_exposure}</strong>
          </li>
          <li>
            {m.counts.outcomes}{' '}
            <strong>
              {dto.wins} / {dto.losses} / {dto.breakevens}
            </strong>
          </li>
          <li>
            {m.counts.neverEntered} <strong>{dto.counts.never_entered}</strong>
          </li>
        </ul>
        <p className="perf-streak">{streak.text}</p>
      </div>

      {mode === 'PRO' && (
        <div className="perf-pro">
          <h4>{m.pro.heading}</h4>
          <dl className="perf-detail-grid">
            <div>
              <dt>{m.pro.basisSelection}</dt>
              <ServerText as="dd" text={dto.basis_reason} />
            </div>
            <div>
              <dt>{m.pro.feeCoverage}</dt>
              <dd>
                {dto.fee_coverage.covered} / {dto.fee_coverage.total}
              </dd>
            </div>
            <div>
              <dt>{m.pro.averageWin}</dt>
              <dd>{metricText(dto.average_win)}</dd>
            </div>
            <div>
              <dt>{m.pro.averageLoss}</dt>
              <dd>{metricText(dto.average_loss)}</dd>
            </div>
            <div>
              <dt>{m.pro.longestStreaks}</dt>
              <dd>
                {dto.streaks.max_win_streak} / {dto.streaks.max_loss_streak}
              </dd>
            </div>
            <div>
              <dt>{m.pro.breakevenRule}</dt>
              <dd>
                {codeLabel(m.policy, dto.streaks.policy)} <code>{dto.streaks.policy}</code>
              </dd>
            </div>
            <div>
              <dt>{m.pro.fillCount}</dt>
              <dd>{dto.fill_count}</dd>
            </div>
            <div>
              <dt>{m.pro.source}</dt>
              <dd>
                {codeLabel(m.source, dto.source)} <code>{dto.source}</code>
              </dd>
            </div>
            <div>
              <dt>{m.pro.fillFeeCoverage}</dt>
              <dd>
                {dto.realized_accounting.coverage.covered} /{' '}
                {dto.realized_accounting.coverage.total}
              </dd>
            </div>
          </dl>
          <details className="perf-rules">
            <summary>{m.pro.dateRuleSummary}</summary>
            <dl className="perf-detail-grid">
              <div>
                <dt>{m.pro.dateRule}</dt>
                <ServerText as="dd" text={dto.filters.range_rule} />
              </div>
              <div>
                <dt>{m.pro.fillTimeRule}</dt>
                <ServerText as="dd" text={dto.realized_accounting.time_rule} />
              </div>
            </dl>
          </details>

          <h4>{m.pro.cannotHeading}</h4>
          <ul className="perf-unavailable">
            {(
              [
                [m.pro.drawdownPercentage, dto.drawdown_percentage],
                [m.pro.rExpectancy, dto.realized_r_expectancy],
                [m.pro.mae, dto.mae],
                [m.pro.mfe, dto.mfe],
                [m.pro.sharpe, dto.sharpe_ratio],
                [m.pro.sortino, dto.sortino_ratio],
                [m.pro.annualised, dto.annualised_return],
              ] as const
            ).map(([label, metric]) => (
              <li key={label}>
                <strong>{m.pro.labelled(label)}</strong> {statusLabel(metric.status, m)}
                {metric.reason ? (
                  <>
                    {' — '}
                    <ServerText text={metric.reason} />
                  </>
                ) : null}
              </li>
            ))}
          </ul>
          <ServerText as="p" className="perf-linkage" text={dto.analysis_linkage} />
        </div>
      )}

      <section className="perf-timeline" aria-labelledby="perf-timeline-heading">
        <h4 id="perf-timeline-heading">{m.timeline.heading}</h4>
        <p className="perf-timeline__note">{m.timeline.note}</p>
        {rows.length === 0 ? (
          <p className="perf-empty">{m.timeline.empty}</p>
        ) : (
          <>
            <ResultCurve
              points={dto.timeline.map((point) => ({
                key: point.position_id,
                time: point.terminal_time,
                amount: point.amount,
                cumulative: point.cumulative,
                drawdown: point.drawdown,
              }))}
            />
            <div className="perf-table-scroll">
              <table className="perf-table">
                <caption>{m.timeline.caption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{m.timeline.close}</th>
                    <th scope="col">{m.timeline.result}</th>
                    <th scope="col">{m.timeline.cumulative}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.positionId}>
                      <td>{row.when}</td>
                      <td>{formatDecimal(row.amount)}</td>
                      <td>{formatDecimal(row.cumulative)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </section>
  );
}
