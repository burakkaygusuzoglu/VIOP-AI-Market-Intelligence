import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  getBreakdowns,
  getJournalPage,
  getPerformance,
  getTags,
  type PerformanceFilters,
} from '../api/performance';
import { JournalPanel } from '../components/JournalPanel';
import { PerformanceBreakdowns } from '../components/PerformanceBreakdowns';
import { PerformanceOverview } from '../components/PerformanceOverview';
import { PaperErrorNotice } from '../components/PaperErrorNotice';
import { SyntheticDemoBadge } from '../components/ResearchDemo';
import type { ExperienceMode } from '../components/AnalysisDashboard';
import { DateEcho } from '../components/DateEcho';
import { useLocale, useT } from '../i18n';
import '../components/Performance.css';

/**
 * The performance and journal workspace.
 *
 * One filter state drives all three requests, so the headline, the breakdowns
 * and the journal always describe the same population - a filtered chart beside
 * unfiltered headline numbers would be a lie told by layout.
 *
 * Every number on this screen arrives from the server. The screen decides only
 * what to call things and where to put them.
 */

type Tab = 'overview' | 'breakdowns' | 'journal';

const TABS: readonly Tab[] = ['overview', 'breakdowns', 'journal'];

export interface PerformanceScreenProps {
  readonly mode: ExperienceMode;
  /** Optional: the shell's primary navigation already offers Dashboard. */
  readonly onBack?: () => void;
}

export function PerformanceScreen({ mode, onBack }: PerformanceScreenProps) {
  const t = useT();
  const { locale } = useLocale();
  const m = t.performance;
  const f = m.filters;
  const [filters, setFilters] = useState<PerformanceFilters>({});
  const [tab, setTab] = useState<Tab>('overview');
  const directionId = useId();
  const timeframeId = useId();
  const symbolId = useId();
  const tagId = useId();
  const fromId = useId();
  const toId = useId();

  const key = ['paper-performance', filters] as const;
  const performance = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getPerformance(filters, signal),
  });
  const breakdowns = useQuery({
    queryKey: ['paper-breakdowns', filters] as const,
    queryFn: ({ signal }) => getBreakdowns(filters, signal),
    enabled: tab === 'breakdowns',
  });
  const journal = useQuery({
    queryKey: ['paper-journal', filters] as const,
    queryFn: ({ signal }) => getJournalPage(filters, 0, signal),
    enabled: tab === 'journal',
  });
  const tags = useQuery({ queryKey: ['paper-tags'], queryFn: ({ signal }) => getTags(signal) });

  /** Merge a change and drop cleared fields, so an empty control means "all". */
  const update = (change: Record<string, string | undefined>) =>
    setFilters((current) =>
      Object.fromEntries(
        Object.entries({ ...current, ...change }).filter(
          ([, value]) => value !== '' && value !== undefined,
        ),
      ),
    );

  return (
    <div className="perf-screen">
      <h2 className="perf-screen__title">
        {m.title} <SyntheticDemoBadge />
      </h2>
      <section className="perf-screen__banner" role="note" aria-label={m.banner.region}>
        <p className="perf-screen__banner-title">{m.banner.title}</p>
        <p>{m.banner.body}</p>
      </section>

      <div className="perf-screen__row">
        {onBack ? (
          <button type="button" onClick={onBack}>
            {m.back}
          </button>
        ) : null}
      </div>

      <form className="perf-filters" aria-label={f.region}>
        <p className="perf-filters__rule">{f.rule}</p>
        <div className="perf-filters__grid">
          <div>
            <label htmlFor={fromId}>{f.from}</label>
            <input
              id={fromId}
              type="date"
              lang={locale}
              aria-describedby={`${fromId}-echo`}
              value={filters.from?.slice(0, 10) ?? ''}
              onChange={(event) =>
                update({ from: event.target.value ? `${event.target.value}T00:00:00Z` : undefined })
              }
            />
            <DateEcho id={`${fromId}-echo`} value={filters.from?.slice(0, 10) ?? ''} kind="date" />
          </div>
          <div>
            <label htmlFor={toId}>{f.to}</label>
            <input
              id={toId}
              type="date"
              lang={locale}
              aria-describedby={`${toId}-echo`}
              value={filters.to?.slice(0, 10) ?? ''}
              onChange={(event) =>
                update({ to: event.target.value ? `${event.target.value}T23:59:59Z` : undefined })
              }
            />
            <DateEcho id={`${toId}-echo`} value={filters.to?.slice(0, 10) ?? ''} kind="date" />
          </div>
          <div>
            <label htmlFor={directionId}>{f.direction}</label>
            <select
              id={directionId}
              value={filters.direction ?? ''}
              onChange={(event) =>
                update({ direction: (event.target.value || undefined) as 'LONG' | 'SHORT' })
              }
            >
              <option value="">{f.all}</option>
              <option value="LONG">{m.direction.LONG}</option>
              <option value="SHORT">{m.direction.SHORT}</option>
            </select>
          </div>
          <div>
            <label htmlFor={timeframeId}>{f.timeframe}</label>
            <select
              id={timeframeId}
              value={filters.timeframe ?? ''}
              onChange={(event) =>
                update({
                  timeframe: (event.target.value || undefined) as '5M' | '15M' | '1H' | '1D',
                })
              }
            >
              <option value="">{f.all}</option>
              <option value="5M">5M</option>
              <option value="15M">15M</option>
              <option value="1H">1H</option>
              <option value="1D">1D</option>
            </select>
          </div>
          <div>
            <label htmlFor={symbolId}>{f.symbol}</label>
            <input
              id={symbolId}
              value={filters.symbol ?? ''}
              onChange={(event) => update({ symbol: event.target.value || undefined })}
            />
          </div>
          <div>
            <label htmlFor={tagId}>{f.tag}</label>
            <select
              id={tagId}
              value={filters.tag ?? ''}
              onChange={(event) => update({ tag: event.target.value || undefined })}
            >
              <option value="">{f.all}</option>
              {(tags.data?.items ?? []).map((item) => (
                <option key={item.tag} value={item.tag} data-i18n-exempt>
                  {item.tag} ({item.positions})
                </option>
              ))}
            </select>
          </div>
        </div>
      </form>

      <div className="perf-tabs" role="tablist" aria-label={m.tabs.region}>
        {TABS.map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`perf-tab-${name}`}
            aria-selected={tab === name}
            aria-controls={`perf-panel-${name}`}
            className={tab === name ? 'perf-tab perf-tab--active' : 'perf-tab'}
            onClick={() => setTab(name)}
          >
            {m.tabs[name]}
          </button>
        ))}
      </div>

      {performance.isError && (
        <PaperErrorNotice error={performance.error} local={m.errors} className="perf-error" />
      )}
      {tab === 'breakdowns' && breakdowns.isError && (
        <PaperErrorNotice error={breakdowns.error} local={m.errors} className="perf-error" />
      )}
      {tab === 'journal' && journal.isError && (
        <PaperErrorNotice error={journal.error} local={m.errors} className="perf-error" />
      )}

      <div
        id={`perf-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`perf-tab-${tab}`}
        tabIndex={-1}
      >
        {tab === 'overview' &&
          (performance.data ? (
            <PerformanceOverview dto={performance.data} mode={mode} />
          ) : (
            <p className="perf-empty">{performance.isLoading ? t.common.loading : ''}</p>
          ))}

        {tab === 'breakdowns' &&
          (breakdowns.data ? (
            <PerformanceBreakdowns dto={breakdowns.data} />
          ) : (
            <p className="perf-empty">{breakdowns.isLoading ? t.common.loading : ''}</p>
          ))}

        {tab === 'journal' &&
          (journal.data ? (
            <JournalPanel rows={journal.data.items} total={journal.data.total} />
          ) : (
            <p className="perf-empty">{journal.isLoading ? t.common.loading : ''}</p>
          ))}
      </div>
    </div>
  );
}
