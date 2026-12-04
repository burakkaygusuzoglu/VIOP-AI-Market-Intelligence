import { SyntheticDemoBadge } from './ResearchDemo';
import type { PerformanceDto } from '../api/performance';
import {
  BASIS_LABEL,
  MISSING,
  STATUS_LABEL,
  coverageSentence,
  metricReason,
  metricText,
  percentText,
  sparklinePoints,
  streakSentence,
  timelineRows,
} from '../domain/performance';
import type { ExperienceMode } from './AnalysisDashboard';

/**
 * What the simulated history actually says (Phase 10).
 *
 * Each figure is printed exactly as the server sent it, next to the population
 * it describes. A figure the server could not compute shows its reason in its
 * place - a zero would be a different claim entirely.
 */

interface MetricCardProps {
  readonly label: string;
  readonly text: string;
  readonly metric: PerformanceDto['win_rate'];
  readonly hint?: string | undefined;
}

function MetricCard({ label, text, metric, hint }: MetricCardProps) {
  const reason = metricReason(metric);
  return (
    <div className={`perf-metric perf-metric--${metric.status.toLowerCase()}`}>
      <dt>{label}</dt>
      <dd>
        <span className="perf-metric__value">{text}</span>
        {metric.status !== 'AVAILABLE' && (
          <span className="perf-metric__status">{STATUS_LABEL[metric.status]}</span>
        )}
        {reason && <span className="perf-metric__reason">{reason}</span>}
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
  const streak = streakSentence(dto);
  const rows = timelineRows(dto);
  const basis = BASIS_LABEL[dto.basis] ?? dto.basis;

  return (
    <section className="perf-overview" aria-labelledby="perf-overview-heading">
      <div className="perf-overview__header">
        <h3 id="perf-overview-heading">
          Simulation performance <SyntheticDemoBadge />
        </h3>
        <p className="perf-basis">
          Measurement basis: <strong>{basis}</strong>
        </p>
      </div>
      <p className="perf-coverage">{coverageSentence(dto)}</p>

      {dto.sample_size === 0 ? (
        <p className="perf-empty" role="status">
          No completed trades yet. Open, cancelled or rejected positions do not enter the win rate,
          so a reason is shown here instead of a rate.
        </p>
      ) : (
        <dl className="perf-metrics">
          <MetricCard
            label="Win rate"
            text={percentText(dto.win_rate)}
            metric={dto.win_rate}
            hint={
              dto.win_rate.numerator !== null && dto.win_rate.denominator !== null
                ? `${dto.win_rate.numerator} / ${dto.win_rate.denominator} completed trades`
                : undefined
            }
          />
          <MetricCard
            label="Gross P&L of completed trades"
            text={metricText(dto.realized_gross)}
            metric={dto.realized_gross}
          />
          <MetricCard
            label="Fees of completed trades"
            text={metricText(dto.fees_known)}
            metric={dto.fees_known}
          />
          <MetricCard
            label="Net P&L of completed trades"
            text={metricText(dto.realized_net)}
            metric={dto.realized_net}
          />
          <MetricCard
            label="Expectancy (average per trade)"
            text={metricText(dto.expectancy)}
            metric={dto.expectancy}
            hint={`sample of ${dto.expectancy.sample_size} trades`}
          />
          <MetricCard
            label="Profit factor"
            text={metricText(dto.profit_factor)}
            metric={dto.profit_factor}
          />
          <MetricCard
            label="Maximum realized drawdown"
            text={metricText(dto.max_drawdown_absolute)}
            metric={dto.max_drawdown_absolute}
          />
          <MetricCard
            label="Unrealized P&L of open positions"
            text={metricText(dto.unrealized_gross_open)}
            metric={dto.unrealized_gross_open}
          />
        </dl>
      )}

      <section className="perf-accounting" aria-labelledby="perf-accounting-heading">
        <h4 id="perf-accounting-heading">Realized money (including positions not yet closed)</h4>
        <p className="perf-accounting__note">
          This section is not a completed-trade statistic. A position that reached a target and
          closed in part but is still open shows its realized money here; it does not enter the win
          rate, expectancy or streaks. Each fill belongs to its own market time.
        </p>
        <dl className="perf-metrics">
          <MetricCard
            label="Realized gross (all fills)"
            text={metricText(dto.realized_accounting.gross)}
            metric={dto.realized_accounting.gross}
            hint={`${dto.realized_accounting.fill_count} fills · ${dto.realized_accounting.from_completed_positions} completed + ${dto.realized_accounting.from_open_positions} open positions`}
          />
          <MetricCard
            label="Known fees (all fills)"
            text={metricText(dto.realized_accounting.fees_known)}
            metric={dto.realized_accounting.fees_known}
          />
          <MetricCard
            label="Realized net (all fills)"
            text={metricText(dto.realized_accounting.net)}
            metric={dto.realized_accounting.net}
          />
        </dl>
      </section>

      <div className="perf-counts">
        <h4>Positions</h4>
        <ul>
          <li>
            Completed (trade sample): <strong>{dto.sample_size}</strong>
          </li>
          <li>
            Open: <strong>{dto.counts.open_exposure}</strong>
          </li>
          <li>
            Wins / losses / breakevens:{' '}
            <strong>
              {dto.wins} / {dto.losses} / {dto.breakevens}
            </strong>
          </li>
          <li>
            Never entered (pending, cancelled, rejected):{' '}
            <strong>{dto.counts.never_entered}</strong>
          </li>
        </ul>
        <p className="perf-streak">{streak.text}</p>
      </div>

      {mode === 'PRO' && (
        <div className="perf-pro">
          <h4>Detail and source</h4>
          <dl className="perf-detail-grid">
            <div>
              <dt>Basis selection</dt>
              <dd>{dto.basis_reason}</dd>
            </div>
            <div>
              <dt>Fee coverage</dt>
              <dd>
                {dto.fee_coverage.covered} / {dto.fee_coverage.total}
              </dd>
            </div>
            <div>
              <dt>Average win</dt>
              <dd>{metricText(dto.average_win)}</dd>
            </div>
            <div>
              <dt>Average loss (absolute)</dt>
              <dd>{metricText(dto.average_loss)}</dd>
            </div>
            <div>
              <dt>Longest winning / losing streak</dt>
              <dd>
                {dto.streaks.max_win_streak} / {dto.streaks.max_loss_streak}
              </dd>
            </div>
            <div>
              <dt>Breakeven streak rule</dt>
              <dd>{dto.streaks.policy}</dd>
            </div>
            <div>
              <dt>Fill count (including partial exits)</dt>
              <dd>{dto.fill_count}</dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>{dto.source}</dd>
            </div>
            <div>
              <dt>Date rule</dt>
              <dd>{dto.filters.range_rule}</dd>
            </div>
            <div>
              <dt>Fill time rule</dt>
              <dd>{dto.realized_accounting.time_rule}</dd>
            </div>
            <div>
              <dt>Fill fee coverage</dt>
              <dd>
                {dto.realized_accounting.coverage.covered} /{' '}
                {dto.realized_accounting.coverage.total}
              </dd>
            </div>
          </dl>

          <h4>Metrics that cannot be calculated</h4>
          <ul className="perf-unavailable">
            {(
              [
                ['Percentage drawdown', dto.drawdown_percentage],
                ['R-multiple expectancy', dto.realized_r_expectancy],
                ['MAE', dto.mae],
                ['MFE', dto.mfe],
                ['Sharpe', dto.sharpe_ratio],
                ['Sortino', dto.sortino_ratio],
                ['Annualised return', dto.annualised_return],
              ] as const
            ).map(([label, metric]) => (
              <li key={label}>
                <strong>{label}:</strong> {STATUS_LABEL[metric.status]} — {metric.reason}
              </li>
            ))}
          </ul>
          <p className="perf-linkage">{dto.analysis_linkage}</p>
        </div>
      )}

      <section className="perf-timeline" aria-labelledby="perf-timeline-heading">
        <h4 id="perf-timeline-heading">Cumulative realized P&L</h4>
        <p className="perf-timeline__note">
          This is not an account balance curve; it is only the cumulative realized result of
          completed simulated trades.
        </p>
        {rows.length === 0 ? (
          <p className="perf-empty">There are no completed trades to show.</p>
        ) : (
          <>
            <svg
              className="perf-sparkline"
              viewBox="0 0 320 80"
              role="img"
              aria-label={`Cumulative realized P&L curve, ${rows.length} points. Last value ${
                rows[rows.length - 1]?.cumulative ?? MISSING
              }.`}
              preserveAspectRatio="none"
            >
              <polyline points={sparklinePoints(dto, 320, 80)} fill="none" strokeWidth="2" />
            </svg>
            <div className="perf-table-scroll">
              <table className="perf-table">
                <caption>Each row is one completed position.</caption>
                <thead>
                  <tr>
                    <th scope="col">Close (market time)</th>
                    <th scope="col">Trade result</th>
                    <th scope="col">Cumulative</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.positionId}>
                      <td>{row.when}</td>
                      <td>{row.amount}</td>
                      <td>{row.cumulative}</td>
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
