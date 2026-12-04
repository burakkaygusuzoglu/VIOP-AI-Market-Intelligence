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
import type { ExperienceMode } from '../components/AnalysisDashboard';
import '../components/Performance.css';

/**
 * The performance and journal workspace (Phase 10).
 *
 * One filter state drives all three requests, so the headline, the breakdowns
 * and the journal always describe the same population - a filtered chart beside
 * unfiltered headline numbers would be a lie told by layout.
 *
 * Every number on this screen arrives from the server. The screen decides only
 * what to call things and where to put them.
 */

type Tab = 'overview' | 'breakdowns' | 'journal';

const TAB_LABEL: Record<Tab, string> = {
  overview: 'Overview',
  breakdowns: 'Breakdowns',
  journal: 'Journal',
};

export interface PerformanceScreenProps {
  readonly mode: ExperienceMode;
  /** Optional: the shell's primary navigation already offers Dashboard. */
  readonly onBack?: () => void;
}

export function PerformanceScreen({ mode, onBack }: PerformanceScreenProps) {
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
      <section className="perf-screen__banner" role="note" aria-label="Simulation notice">
        <p className="perf-screen__banner-title">PAPER TRADING PERFORMANCE — SIMULATION</p>
        <p>
          Every figure here is the result of a simulation run over bars you uploaded yourself. It is
          not a trade history verified by an exchange or a broker, and it says nothing about future
          results.
        </p>
      </section>

      <div className="perf-screen__row">
        {onBack ? (
          <button type="button" onClick={onBack}>
            Back to dashboard
          </button>
        ) : null}
      </div>

      <form className="perf-filters" aria-label="Filtreler">
        <p className="perf-filters__rule">
          The date range applies to each trade&apos;s <strong>close in market time</strong> and is
          reflected the same way in all three views.
        </p>
        <div className="perf-filters__grid">
          <div>
            <label htmlFor={fromId}>From (UTC)</label>
            <input
              id={fromId}
              type="date"
              value={filters.from?.slice(0, 10) ?? ''}
              onChange={(event) =>
                update({ from: event.target.value ? `${event.target.value}T00:00:00Z` : undefined })
              }
            />
          </div>
          <div>
            <label htmlFor={toId}>To (UTC)</label>
            <input
              id={toId}
              type="date"
              value={filters.to?.slice(0, 10) ?? ''}
              onChange={(event) =>
                update({ to: event.target.value ? `${event.target.value}T23:59:59Z` : undefined })
              }
            />
          </div>
          <div>
            <label htmlFor={directionId}>Direction</label>
            <select
              id={directionId}
              value={filters.direction ?? ''}
              onChange={(event) =>
                update({ direction: (event.target.value || undefined) as 'LONG' | 'SHORT' })
              }
            >
              <option value="">All</option>
              <option value="LONG">Long</option>
              <option value="SHORT">Short</option>
            </select>
          </div>
          <div>
            <label htmlFor={timeframeId}>Timeframe</label>
            <select
              id={timeframeId}
              value={filters.timeframe ?? ''}
              onChange={(event) =>
                update({
                  timeframe: (event.target.value || undefined) as '5M' | '15M' | '1H' | '1D',
                })
              }
            >
              <option value="">All</option>
              <option value="5M">5M</option>
              <option value="15M">15M</option>
              <option value="1H">1H</option>
              <option value="1D">1D</option>
            </select>
          </div>
          <div>
            <label htmlFor={symbolId}>Symbol</label>
            <input
              id={symbolId}
              value={filters.symbol ?? ''}
              onChange={(event) => update({ symbol: event.target.value || undefined })}
            />
          </div>
          <div>
            <label htmlFor={tagId}>Tag</label>
            <select
              id={tagId}
              value={filters.tag ?? ''}
              onChange={(event) => update({ tag: event.target.value || undefined })}
            >
              <option value="">All</option>
              {(tags.data?.items ?? []).map((item) => (
                <option key={item.tag} value={item.tag}>
                  {item.tag} ({item.positions})
                </option>
              ))}
            </select>
          </div>
        </div>
      </form>

      <div className="perf-tabs" role="tablist" aria-label="Performance views">
        {(Object.keys(TAB_LABEL) as Tab[]).map((name) => (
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
            {TAB_LABEL[name]}
          </button>
        ))}
      </div>

      {performance.isError && (
        <p className="perf-error" role="alert">
          {performance.error instanceof Error
            ? performance.error.message
            : 'Performance could not be read.'}
        </p>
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
            <p className="perf-empty">{performance.isLoading ? 'Loading…' : ''}</p>
          ))}

        {tab === 'breakdowns' &&
          (breakdowns.data ? (
            <PerformanceBreakdowns dto={breakdowns.data} />
          ) : (
            <p className="perf-empty">{breakdowns.isLoading ? 'Loading…' : ''}</p>
          ))}

        {tab === 'journal' &&
          (journal.data ? (
            <JournalPanel rows={journal.data.items} total={journal.data.total} />
          ) : (
            <p className="perf-empty">{journal.isLoading ? 'Loading…' : ''}</p>
          ))}
      </div>
    </div>
  );
}
