import { CAPABILITIES, type CapabilityState } from '../domain/capabilities';
import { SystemStatus } from '../components/SystemStatus';
import './Dashboard.css';

/**
 * The entry point (§26).
 *
 * Built only from what exists **now**. The master spec's dashboard also lists
 * watchlists, live setup cards, paper positions and a journal. Paper positions
 * have their own screen since Phase 9, reached from a secondary control rather
 * than a dashboard card; the rest belong to phases that own their data sources,
 * and a card showing zero items would be indistinguishable from a working
 * feature with nothing in it.
 *
 * So the unavailable ones are listed as unavailable, by name, with the reason —
 * which is more useful than omitting them (a reader wonders whether they were
 * forgotten) and far more honest than rendering an empty widget.
 */

const STATE_LABEL: Record<CapabilityState, string> = {
  AVAILABLE_NOW: 'Available',
  ENDPOINT_NOT_WIRED: 'Endpoint exists, no provider connected',
  REQUIRES_CONFIGURATION: 'Requires configuration',
  APPLICATION_ONLY: 'Application-internal only',
  DEFERRED: 'Deferred',
  NOT_IMPLEMENTED: 'Not implemented',
};

/** Modules the master spec describes for later phases. Named, never faked. */
const FUTURE_MODULES = [
  { name: 'Watchlist', phase: 'Later phase', reason: 'Requires live market data.' },
  {
    name: 'Real-time exchange data',
    phase: 'Phase 15',
    reason:
      'No licensed market data provider is connected. The live monitoring screen only plays back stored historical data as a simulated stream. Source status is on the "Data Sources" screen.',
  },
  {
    name: 'Strategy and setup performance',
    phase: 'Later phase',
    reason:
      'Positions are not recorded against an analysis, so setup/regime performance cannot be derived.',
  },
] as const;

export interface DashboardProps {
  readonly onAnalyse: () => void;
  readonly onPaper: () => void;
  readonly onPerformance: () => void;
  readonly onReplay: () => void;
  readonly onBacktest: () => void;
  readonly onLive: () => void;
  readonly onShadow: () => void;
  readonly onSources: () => void;
  readonly onValidation: () => void;
}

export function Dashboard({
  onAnalyse,
  onPaper,
  onPerformance,
  onReplay,
  onBacktest,
  onLive,
  onShadow,
  onSources,
  onValidation,
}: DashboardProps) {
  return (
    <div className="dashboard-screen">
      <section className="dashboard-screen__hero" aria-labelledby="dashboard-heading">
        <h2 className="dashboard-screen__heading" id="dashboard-heading">
          Start an analysis
        </h2>
        <p className="dashboard-screen__intro">
          Produce a deterministic analysis from your own historical OHLCV data. The analysis is
          temporary: it is not saved and is lost when the page is refreshed.
        </p>
        <button type="button" className="dashboard-screen__cta" onClick={onAnalyse}>
          MARKET ANALYSIS
        </button>
        <button type="button" className="dashboard-screen__secondary" onClick={onPaper}>
          PAPER TRADING (SIMULATION)
        </button>
        <button type="button" className="dashboard-screen__secondary" onClick={onPerformance}>
          PERFORMANCE AND JOURNAL (SIMULATION)
        </button>
        <button type="button" className="dashboard-screen__secondary" onClick={onReplay}>
          MARKET REPLAY (SIMULATION)
        </button>
        <button type="button" className="dashboard-screen__secondary" onClick={onBacktest}>
          BACKTESTING (SIMULATION)
        </button>
        <button type="button" className="dashboard-screen__secondary" onClick={onLive}>
          LIVE MONITORING (SIMULATED HISTORICAL STREAM)
        </button>
        <button type="button" className="dashboard-screen__secondary" onClick={onShadow}>
          SHADOW MODE (OBSERVATION ONLY)
        </button>
        <button type="button" className="dashboard-screen__secondary" onClick={onSources}>
          DATA SOURCES AND VERIFICATION
        </button>
        <button type="button" className="dashboard-screen__secondary" onClick={onValidation}>
          STRATEGY VALIDATION (RESEARCH)
        </button>
        <p className="dashboard-screen__intro">
          Paper trades are simulation only: no real order is created or sent.
        </p>
      </section>

      <SystemStatus />

      <section className="dashboard-screen__capabilities" aria-labelledby="capabilities-heading">
        <h3 className="dashboard-screen__subheading" id="capabilities-heading">
          Capabilities that actually work today
        </h3>
        <ul className="dashboard-screen__list">
          {CAPABILITIES.map((item) => (
            <li key={item.id} className={`dashboard-screen__item--${item.state}`}>
              <span className="dashboard-screen__name">{item.label}</span>
              <span className="dashboard-screen__state">{STATE_LABEL[item.state]}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="dashboard-screen__future" aria-labelledby="future-heading">
        <h3 className="dashboard-screen__subheading" id="future-heading">
          Modules not yet available
        </h3>
        <p className="dashboard-screen__note">
          These modules belong to later phases. Rather than showing an empty card, they are listed
          here by name; none is presented as if it were working.
        </p>
        <ul className="dashboard-screen__list">
          {FUTURE_MODULES.map((item) => (
            <li key={item.name} className="dashboard-screen__item--NOT_IMPLEMENTED">
              <span className="dashboard-screen__name">{item.name}</span>
              <span className="dashboard-screen__state">{item.phase}</span>
              <span className="dashboard-screen__reason">{item.reason}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
