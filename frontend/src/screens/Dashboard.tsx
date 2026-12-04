import { capabilitiesFor, type CapabilityState } from '../domain/capabilities';
import { runtimeOf, useDeployment } from '../components/deploymentContext';
import { SystemStatus } from '../components/SystemStatus';
import './Dashboard.css';

/**
 * Research Overview - the entry point (§26), redesigned for v1.0.0.
 *
 * Built only from what exists now: one primary action, the modules as cards,
 * and an honest status on each card derived from the deployment the backend
 * reports (never assumed). Technical detail - system health internals, the
 * capability registry and what is outside this release - stays available in
 * expandable sections instead of dominating the page. Nothing is shown that
 * the runtime has not composed.
 */

const STATE_LABEL: Record<CapabilityState, string> = {
  AVAILABLE_NOW: 'Available',
  ENDPOINT_NOT_WIRED: 'Endpoint exists, no provider connected',
  REQUIRES_CONFIGURATION: 'Requires configuration',
  APPLICATION_ONLY: 'Application-internal only',
  DEFERRED: 'Deferred',
  NOT_IMPLEMENTED: 'Not implemented',
};

/** Modules outside this release. Named, never faked. */
const FUTURE_MODULES = [
  { name: 'Watchlist', phase: 'Not in v1.0.0', reason: 'Requires live market data.' },
  {
    name: 'Real-time exchange data',
    phase: 'Needs a licensed provider',
    reason:
      'No licensed market data provider is connected. Live Simulation only plays back stored historical data as a simulated stream. Source status is on the Data Sources screen.',
  },
  {
    name: 'Strategy and setup performance',
    phase: 'Not in v1.0.0',
    reason:
      'Positions are not recorded against an analysis, so setup/regime performance cannot be derived.',
  },
] as const;

type Tone = 'ok' | 'demo' | 'off' | 'refused';

interface ModuleCard {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly onOpen: () => void;
  readonly status: { readonly label: string; readonly tone: Tone };
}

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

/** Simple line icons, drawn in currentColor. Decorative only. */
function Icon({ d }: { readonly d: string }) {
  return (
    <svg
      className="module-card__icon"
      viewBox="0 0 24 24"
      width="22"
      height="22"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const ICONS = {
  analysis: 'M4 19V5M4 19h16M8 15l3-4 3 2 5-6',
  paper: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
  performance: 'M5 20V11M10 20V6M15 20v-7M20 20V9',
  replay: 'M4 12a8 8 0 1 0 3-6.2M4 4v4h4M12 8v4l3 2',
  backtest: 'M4 6h16M4 12h10M4 18h6M17 15l3 3-3 3',
  validation: 'M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6zM9 12l2 2 4-4',
  sources:
    'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  live: 'M3 12h4l2-5 4 10 2-5h6',
  shadow: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
} as const;

function Card({ card }: { readonly card: ModuleCard }) {
  const titleId = `module-${card.id}`;
  return (
    <button type="button" className="module-card" aria-labelledby={titleId} onClick={card.onOpen}>
      <span className="module-card__head">
        <Icon d={ICONS[card.id as keyof typeof ICONS]} />
        <span className={`module-card__status module-card__status--${card.status.tone}`}>
          {card.status.label}
        </span>
      </span>
      <span className="module-card__title" id={titleId}>
        {card.title}
      </span>
      <span className="module-card__description">{card.description}</span>
    </button>
  );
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
  const deployment = useDeployment();
  const researchDemo = deployment.kind === 'demo';
  const runtime = runtimeOf(deployment);
  const liveOn = runtime?.live_simulation === true;
  const shadowOn = runtime?.shadow_mode === true;

  // A money module either runs on disclosed synthetic metadata (demo) or is
  // refused for lack of verified metadata (normal). Never shown as "ready".
  const money: ModuleCard['status'] = researchDemo
    ? { label: 'Synthetic demo', tone: 'demo' }
    : { label: 'Needs verified metadata', tone: 'refused' };
  const off: ModuleCard['status'] = { label: 'Off in this deployment', tone: 'off' };
  const on: ModuleCard['status'] = { label: 'Available', tone: 'ok' };

  const groups: readonly { title: string; cards: readonly ModuleCard[] }[] = [
    {
      title: 'Workspace',
      cards: [
        {
          id: 'paper',
          title: 'Paper Trading',
          description: 'Simulated positions on an append-only ledger. No real order is ever sent.',
          onOpen: onPaper,
          status: money,
        },
        {
          id: 'performance',
          title: 'Performance & Journal',
          description: 'Simulation metrics, breakdowns and your own notes and tags.',
          onOpen: onPerformance,
          status: on,
        },
        {
          id: 'replay',
          title: 'Market Replay',
          description: 'Step through stored history candle by candle, with no look-ahead.',
          onOpen: onReplay,
          status: on,
        },
      ],
    },
    {
      title: 'Research',
      cards: [
        {
          id: 'backtest',
          title: 'Backtesting',
          description: 'Fixed rules over stored datasets, with a full decision trace and ledger.',
          onOpen: onBacktest,
          status: money,
        },
        {
          id: 'validation',
          title: 'Strategy Validation',
          description: 'Walk-forward, holdout, Monte Carlo, sensitivity and sample sufficiency.',
          onOpen: onValidation,
          status: money,
        },
      ],
    },
    {
      title: 'System',
      cards: [
        {
          id: 'sources',
          title: 'Data Sources',
          description: 'Provenance and verification status. No licensed provider is connected.',
          onOpen: onSources,
          status: on,
        },
        {
          id: 'live',
          title: 'Live Simulation',
          description: 'Stored history streamed through the live pipeline. Never an exchange feed.',
          onOpen: onLive,
          status: liveOn ? on : off,
        },
        {
          id: 'shadow',
          title: 'Shadow Mode',
          description: 'Observes signals and later outcomes without opening any position.',
          onOpen: onShadow,
          status: shadowOn ? on : off,
        },
      ],
    },
  ];

  return (
    <div className="dashboard-screen">
      <section className="overview-hero" aria-labelledby="dashboard-heading">
        <div className="overview-hero__text">
          <p className="overview-hero__eyebrow">Research Overview</p>
          <h2 className="overview-hero__title" id="dashboard-heading">
            Analyse a market, size the risk, test the idea honestly
          </h2>
          <p className="overview-hero__lede">
            Deterministic analysis of your own historical OHLCV data. Each analysis is temporary: it
            is not saved and is lost when the page is refreshed. Nothing here is investment advice,
            and no real order is ever created.
          </p>
        </div>
        <button type="button" className="overview-hero__cta" onClick={onAnalyse}>
          <Icon d={ICONS.analysis} />
          Start Market Analysis
        </button>
      </section>

      {groups.map((group) => (
        <section
          key={group.title}
          className="module-group"
          aria-labelledby={`group-${group.title}`}
        >
          <h3 className="module-group__title" id={`group-${group.title}`}>
            {group.title}
          </h3>
          <div className="module-grid">
            {group.cards.map((card) => (
              <Card key={card.id} card={card} />
            ))}
          </div>
        </section>
      ))}

      <SystemStatus />

      <details className="panel overview-details">
        <summary>Capabilities and release limitations</summary>
        <section className="dashboard-screen__capabilities" aria-labelledby="capabilities-heading">
          <h3 className="dashboard-screen__subheading" id="capabilities-heading">
            Capabilities in this deployment
          </h3>
          <ul className="dashboard-screen__list">
            {capabilitiesFor(researchDemo, runtime).map((item) => (
              <li key={item.id} className={`dashboard-screen__item--${item.state}`}>
                <span className="dashboard-screen__name">{item.label}</span>
                <span className="dashboard-screen__state">{STATE_LABEL[item.state]}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="dashboard-screen__future" aria-labelledby="future-heading">
          <h3 className="dashboard-screen__subheading" id="future-heading">
            Outside this release
          </h3>
          <p className="dashboard-screen__note">
            These modules are not part of v1.0.0. They are listed by name rather than shown as empty
            cards; none is presented as if it were working.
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
      </details>
    </div>
  );
}
