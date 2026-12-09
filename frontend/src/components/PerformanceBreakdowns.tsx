import { SyntheticDemoBadge } from './ResearchDemo';
import type { BreakdownsDto, GroupDto, GroupSetDto } from '../api/performance';
import {
  codeLabel,
  metricText,
  percentExact,
  percentText,
  statusLabel,
} from '../domain/performance';
import { useLocale, useT } from '../i18n';
import { ServerText } from './ServerText';

/**
 * The same population, grouped.
 *
 * Long against short, instrument against instrument, timeframe against
 * timeframe - all computed by the same server engine, so no row can disagree
 * with the headline it sits under. The groups that cannot exist are listed by
 * name, because an absent breakdown should read as a decision.
 */

function GroupTable({
  caption,
  set,
  labelOf,
}: {
  readonly caption: string;
  readonly set: GroupSetDto;
  readonly labelOf?: (row: GroupDto) => string;
}) {
  const t = useT();
  const { locale } = useLocale();
  const m = t.performance;
  const b = m.breakdowns;
  const rows = set.rows;
  if (rows.length === 0) {
    return (
      <div className="perf-group">
        <h4>{caption}</h4>
        <p className="perf-empty">{b.empty}</p>
      </div>
    );
  }
  return (
    <div className="perf-group">
      <h4>{caption}</h4>
      {!set.is_complete && (
        <p className="perf-incomplete" role="note">
          {b.incomplete(set.returned, set.total, set.omitted)}
        </p>
      )}
      <div className="perf-table-scroll">
        <table className="perf-table">
          <caption className="visually-hidden">{caption}</caption>
          <thead>
            <tr>
              <th scope="col">{b.group}</th>
              <th scope="col">{b.completed}</th>
              <th scope="col">
                <abbr title={b.outcomesFull}>{b.outcomes}</abbr>
              </th>
              <th scope="col">{b.winRate}</th>
              <th scope="col">{b.gross}</th>
              <th scope="col">{b.net}</th>
              <th scope="col">{b.expectancy}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key}>
                <th scope="row" data-i18n-exempt={labelOf ? undefined : true}>
                  {labelOf ? labelOf(row) : row.label}
                </th>
                <td>{row.sample_size}</td>
                <td>
                  {row.wins} / {row.losses} / {row.breakevens}
                </td>
                <td title={percentExact(row.win_rate, m)}>{percentText(row.win_rate)}</td>
                <td>{metricText(row.realized_gross)}</td>
                <td title={locale === 'en' ? (row.realized_net.reason ?? undefined) : undefined}>
                  {row.realized_net.status === 'AVAILABLE'
                    ? metricText(row.realized_net)
                    : statusLabel(row.realized_net.status, m)}
                  {/* The server's reason is English; in another language it is
                      offered to assistive technology marked as English rather
                      than as an English tooltip on a translated cell. */}
                  {locale !== 'en' && row.realized_net.reason && (
                    <ServerText className="visually-hidden" text={` ${row.realized_net.reason}`} />
                  )}
                </td>
                <td>{metricText(row.expectancy)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * One entry of the server's list of impossible breakdowns: `dimension: reason`.
 * The dimension is a code and is named in the reader's language; the reason is
 * the server's sentence.
 */
function UnavailableBreakdown({ entry }: { readonly entry: string }) {
  const t = useT();
  const dimensions = t.performance.breakdowns.dimension as Readonly<Record<string, string>>;
  const split = entry.indexOf(': ');
  const code = split > 0 ? entry.slice(0, split) : null;
  const name = code ? dimensions[code] : undefined;
  if (!code || !name) return <ServerText as="li" text={entry} />;
  return (
    <li>
      <strong>{name}:</strong> <ServerText text={entry.slice(split + 2)} />
    </li>
  );
}

export function PerformanceBreakdowns({ dto }: { readonly dto: BreakdownsDto }) {
  const t = useT();
  const m = t.performance;
  const b = m.breakdowns;
  return (
    <section className="perf-breakdowns" aria-labelledby="perf-breakdowns-heading">
      <h3 id="perf-breakdowns-heading">
        {b.heading} <SyntheticDemoBadge />
      </h3>
      <GroupTable
        caption={b.byDirection}
        set={dto.by_direction}
        labelOf={(row) => codeLabel(m.direction, row.key) || row.label}
      />
      <GroupTable caption={b.byInstrument} set={dto.by_instrument} />
      <GroupTable caption={b.byTimeframe} set={dto.by_timeframe} />
      <div className="perf-group">
        <h4>{b.notInModel}</h4>
        <ul className="perf-unavailable">
          {dto.unavailable_breakdowns.map((entry) => (
            <UnavailableBreakdown key={entry} entry={entry} />
          ))}
        </ul>
      </div>
    </section>
  );
}
