import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { listBacktestRuns, listDatasets } from '../api/backtest';
import { listPaperPositions } from '../api/paper';
import { getPerformance } from '../api/performance';
import { getValidation, listValidations } from '../api/validation';
import { runtimeOf, useDeployment } from '../components/deploymentContext';
import { SyntheticDemoBadge } from '../components/ResearchDemo';
import { ServerText } from '../components/ServerText';
import { SystemStatus } from '../components/SystemStatus';
import {
  CATEGORY_ORDER,
  presentCapabilities,
  type CapabilityCategory,
  type DeploymentMode,
  type PresentedCapability,
} from '../domain/capabilities';
import { formatDecimal, formatTimestamp } from '../format/display';
import { useT, type T } from '../i18n';
import { describeError } from '../i18n/describeError';
import './Dashboard.css';

/**
 * Research Overview - the entry point.
 *
 * Built only from what exists: a guided path through the workflows, a summary
 * read from the server's stored records (every widget with its own loading,
 * empty and error state), the modules with a status derived from the
 * deployment answer, and - collapsed - what works in this installation.
 * Nothing is fetched except by GET, nothing is estimated, and no analysis
 * history is claimed.
 */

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

type Tone = 'ok' | 'demo' | 'off' | 'refused';

const TONE: Record<CapabilityCategory, Tone> = {
  AVAILABLE: 'ok',
  DEMO_ONLY: 'demo',
  NEEDS_VERIFIED_INFO: 'refused',
  OPTIONAL_SETUP: 'off',
  TEMPORARILY_UNAVAILABLE: 'off',
  OUTSIDE_RELEASE: 'off',
  UNKNOWN: 'off',
};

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

type ModuleId = Exclude<keyof typeof ICONS, 'analysis'>;

/** Which capability decides each module card's status. */
const MODULE_CAPABILITY: Record<ModuleId, string> = {
  paper: 'paper-trading',
  performance: 'paper-performance',
  replay: 'market-replay',
  backtest: 'backtesting',
  validation: 'strategy-validation',
  sources: 'source-status',
  live: 'simulated-live-stream',
  shadow: 'shadow-mode',
};

/** Product name and description of a capability, in the active language. */
function capabilityText(t: T, id: string): { name: string; description: string } {
  const items = t.capabilities.items as Readonly<
    Record<string, { readonly name: string; readonly description: string } | undefined>
  >;
  return items[id] ?? { name: id, description: '' };
}

function deploymentMode(kind: ReturnType<typeof useDeployment>['kind']): DeploymentMode {
  if (kind === 'demo') return 'RESEARCH_DEMO';
  if (kind === 'normal') return 'NORMAL';
  return 'UNKNOWN';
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
  const t = useT();
  const d = t.dashboard;
  const deployment = useDeployment();
  const mode = deploymentMode(deployment.kind);
  const presented = presentCapabilities(mode, runtimeOf(deployment));
  const categoryOf = (id: string): CapabilityCategory =>
    presented.find((item) => item.id === id)?.category ?? 'UNKNOWN';

  const modeLine =
    deployment.kind === 'loading'
      ? d.hero.mode.loading
      : mode === 'RESEARCH_DEMO'
        ? d.hero.mode.demo
        : mode === 'NORMAL'
          ? d.hero.mode.normal
          : d.hero.mode.unknown;

  const groups: readonly {
    readonly key: string;
    readonly title: string;
    readonly cards: readonly { readonly id: ModuleId; readonly onOpen: () => void }[];
  }[] = [
    {
      key: 'workspace',
      title: t.shell.nav.groups.workspace,
      cards: [
        { id: 'paper', onOpen: onPaper },
        { id: 'performance', onOpen: onPerformance },
        { id: 'replay', onOpen: onReplay },
      ],
    },
    {
      key: 'research',
      title: t.shell.nav.groups.research,
      cards: [
        { id: 'backtest', onOpen: onBacktest },
        { id: 'validation', onOpen: onValidation },
      ],
    },
    {
      key: 'system',
      title: t.shell.nav.groups.system,
      cards: [
        { id: 'sources', onOpen: onSources },
        { id: 'live', onOpen: onLive },
        { id: 'shadow', onOpen: onShadow },
      ],
    },
  ];

  return (
    <div className="dashboard-screen">
      <section className="overview-hero" aria-labelledby="dashboard-heading">
        <div className="overview-hero__text">
          <p className="overview-hero__eyebrow">{t.shell.nav.screens.dashboard}</p>
          <h2 className="overview-hero__title" id="dashboard-heading">
            {d.hero.title}
          </h2>
          <p className="overview-hero__lede">{d.hero.lede}</p>
          <p className={`overview-hero__mode overview-hero__mode--${mode}`} role="note">
            {modeLine}
          </p>
        </div>
        <button type="button" className="overview-hero__cta" onClick={onAnalyse}>
          <Icon d={ICONS.analysis} />
          {d.hero.cta}
        </button>
      </section>

      <GetStarted
        mode={mode}
        onAnalyse={onAnalyse}
        onReplay={onReplay}
        onPaper={onPaper}
        onBacktest={onBacktest}
        onValidation={onValidation}
      />

      <AtAGlance
        mode={mode}
        onReplay={onReplay}
        onPaper={onPaper}
        onBacktest={onBacktest}
        onValidation={onValidation}
      />

      <section className="module-groups" aria-labelledby="modules-heading">
        <h3 className="dashboard-screen__section-title" id="modules-heading">
          {d.modules.title}
        </h3>
        {groups.map((group) => (
          <section key={group.key} className="module-group" aria-labelledby={`group-${group.key}`}>
            <h4 className="module-group__title" id={`group-${group.key}`}>
              {group.title}
            </h4>
            <div className="module-grid">
              {group.cards.map((card) => {
                const category = categoryOf(MODULE_CAPABILITY[card.id]);
                return (
                  <button key={card.id} type="button" className="module-card" onClick={card.onOpen}>
                    <span className="module-card__head">
                      <Icon d={ICONS[card.id]} />
                      <span
                        className={`module-card__status module-card__status--${TONE[category]}`}
                      >
                        {t.capabilities.categories[category].badge}
                      </span>
                    </span>
                    <span className="module-card__title">{t.shell.nav.screens[card.id]}</span>
                    <span className="module-card__description">{d.modules[card.id]}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </section>

      <SystemStatus />

      <CapabilityOverview presented={presented} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Get started

function GetStarted({
  mode,
  onAnalyse,
  onReplay,
  onPaper,
  onBacktest,
  onValidation,
}: {
  readonly mode: DeploymentMode;
  readonly onAnalyse: () => void;
  readonly onReplay: () => void;
  readonly onPaper: () => void;
  readonly onBacktest: () => void;
  readonly onValidation: () => void;
}) {
  const t = useT();
  const s = t.dashboard.start;
  const demo = mode === 'RESEARCH_DEMO';
  // Steps that price positions: honest about the normal installation.
  const pricing =
    mode === 'RESEARCH_DEMO'
      ? { tone: 'demo' as const, label: s.chip.synthetic }
      : mode === 'NORMAL'
        ? { tone: 'refused' as const, label: s.chip.needsVerified }
        : { tone: 'off' as const, label: s.chip.unknown };
  const general =
    mode === 'RESEARCH_DEMO'
      ? { tone: 'demo' as const, label: s.chip.synthetic }
      : mode === 'UNKNOWN'
        ? { tone: 'off' as const, label: s.chip.unknown }
        : null;

  const steps: readonly {
    readonly key: string;
    readonly title: string;
    readonly body: string;
    readonly chip: { readonly tone: Tone; readonly label: string } | null;
    readonly actions: readonly { readonly label: string; readonly onClick: () => void }[];
  }[] = [
    {
      key: 'dataset',
      title: s.dataset.title,
      body: demo ? s.dataset.demo : s.dataset.normal,
      chip: general,
      actions: [{ label: s.dataset.action, onClick: demo ? onReplay : onAnalyse }],
    },
    {
      key: 'analyse',
      title: s.analyse.title,
      body: demo ? s.analyse.demo : s.analyse.body,
      chip: general,
      actions: [{ label: s.analyse.action, onClick: onAnalyse }],
    },
    {
      key: 'risk',
      title: s.risk.title,
      body: demo ? s.risk.demo : s.risk.normal,
      chip: pricing,
      actions: [{ label: s.risk.action, onClick: onAnalyse }],
    },
    {
      key: 'simulate',
      title: s.simulate.title,
      body: demo ? s.simulate.demo : s.simulate.normal,
      chip: pricing,
      actions: [
        { label: s.simulate.replay, onClick: onReplay },
        { label: s.simulate.paper, onClick: onPaper },
      ],
    },
    {
      key: 'backtest',
      title: s.backtest.title,
      body: demo ? s.backtest.demo : s.backtest.normal,
      chip: pricing,
      actions: [{ label: s.backtest.action, onClick: onBacktest }],
    },
    {
      key: 'validate',
      title: s.validate.title,
      body: demo ? s.validate.demo : s.validate.normal,
      chip: pricing,
      actions: [{ label: s.validate.action, onClick: onValidation }],
    },
  ];

  return (
    <section className="get-started panel" aria-labelledby="get-started-heading">
      <h3 className="dashboard-screen__section-title" id="get-started-heading">
        {s.title}
      </h3>
      <p className="dashboard-screen__note">{demo ? s.introDemo : s.introNormal}</p>
      <ol className="get-started__steps">
        {steps.map((step, index) => (
          <li key={step.key} className="get-started__step">
            <span className="get-started__number" aria-hidden="true">
              {index + 1}
            </span>
            <div className="get-started__body">
              <p className="get-started__eyebrow">{s.stepLabel(index + 1)}</p>
              <h4 className="get-started__title">{step.title}</h4>
              {step.chip ? (
                <span className={`module-card__status module-card__status--${step.chip.tone}`}>
                  {step.chip.label}
                </span>
              ) : null}
              <p className="get-started__text">{step.body}</p>
              <div className="get-started__actions">
                {step.actions.map((action) => (
                  <button key={action.label} type="button" onClick={action.onClick}>
                    {action.label}
                  </button>
                ))}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Research at a glance

function GlanceCard({
  id,
  title,
  onOpen,
  children,
}: {
  readonly id: string;
  readonly title: string;
  readonly onOpen: () => void;
  readonly children: ReactNode;
}) {
  const t = useT();
  const headingId = `glance-${id}`;
  return (
    <section className="glance-card" aria-labelledby={headingId}>
      <div className="glance-card__head">
        <h4 className="glance-card__title" id={headingId}>
          {title}
        </h4>
        <button
          type="button"
          className="glance-card__open"
          onClick={onOpen}
          aria-label={`${t.dashboard.glance.viewAll}: ${title}`}
        >
          {t.dashboard.glance.viewAll}
        </button>
      </div>
      {children}
    </section>
  );
}

/** One widget's loading, error and loaded states. */
function Loaded<D>({
  query,
  children,
}: {
  readonly query: UseQueryResult<D>;
  readonly children: (data: D) => ReactNode;
}) {
  const t = useT();
  if (query.isPending) {
    return (
      <p className="glance-card__empty" role="status">
        {t.common.loading}
      </p>
    );
  }
  if (query.isError) {
    const { message, code, diagnostic } = describeError(query.error, t);
    return (
      <div className="glance-card__error" role="alert">
        <p>
          {t.dashboard.glance.error} {message}
        </p>
        <button type="button" onClick={() => void query.refetch()}>
          {t.common.retry}
        </button>
        {code || diagnostic ? (
          <details className="glance-card__technical">
            <summary>{t.common.technicalDetails}</summary>
            {code ? <code>{code}</code> : null}
            {diagnostic ? (
              <p lang="en" className="glance-card__diagnostic">
                {diagnostic}
              </p>
            ) : null}
          </details>
        ) : null}
      </div>
    );
  }
  return <>{children(query.data)}</>;
}

/** The latest of a set of ISO timestamps; ordering only, never arithmetic. */
function latestOf(values: readonly (string | null)[]): string | null {
  let best: string | null = null;
  let bestTime = -Infinity;
  for (const value of values) {
    if (!value) continue;
    const time = Date.parse(value);
    if (!Number.isNaN(time) && time > bestTime) {
      best = value;
      bestTime = time;
    }
  }
  return best;
}

const SHOWN = 4;

function AtAGlance({
  mode,
  onReplay,
  onPaper,
  onBacktest,
  onValidation,
}: {
  readonly mode: DeploymentMode;
  readonly onReplay: () => void;
  readonly onPaper: () => void;
  readonly onBacktest: () => void;
  readonly onValidation: () => void;
}) {
  const t = useT();
  const g = t.dashboard.glance;

  // Read-only summaries. Keys are this screen's own, so a differently shaped
  // page cached by another screen is never reused here.
  const datasets = useQuery({
    queryKey: ['overview', 'datasets'],
    queryFn: ({ signal }) => listDatasets(25, signal),
  });
  const positions = useQuery({
    queryKey: ['overview', 'paper-positions'],
    queryFn: ({ signal }) => listPaperPositions(0, signal),
  });
  const performance = useQuery({
    queryKey: ['overview', 'paper-performance'],
    queryFn: ({ signal }) => getPerformance({}, signal),
  });
  const backtests = useQuery({
    queryKey: ['overview', 'backtest-runs'],
    queryFn: ({ signal }) => listBacktestRuns(5, signal),
  });
  const validations = useQuery({
    queryKey: ['overview', 'validations'],
    queryFn: ({ signal }) => listValidations(0, signal),
  });
  const latestValidationId = validations.data?.items[0]?.validation_id ?? null;
  const latestValidation = useQuery({
    queryKey: ['validation', latestValidationId],
    queryFn: ({ signal }) => getValidation(latestValidationId ?? '', signal),
    enabled: latestValidationId !== null,
  });

  return (
    <section className="glance" aria-labelledby="glance-heading">
      <div className="glance__head">
        <h3 className="dashboard-screen__section-title" id="glance-heading">
          {g.title}
        </h3>
        <SyntheticDemoBadge />
      </div>
      <p className="dashboard-screen__note">{g.intro}</p>
      <div className="glance__grid">
        <GlanceCard id="datasets" title={g.datasets.title} onOpen={onReplay}>
          <Loaded query={datasets}>
            {(data) =>
              data.items.length === 0 ? (
                <p className="glance-card__empty">{g.datasets.empty}</p>
              ) : (
                <>
                  <p className="glance-card__lead">
                    {g.datasets.latest(
                      formatTimestamp(
                        latestOf(
                          data.items.flatMap((item) =>
                            item.timeframes.map((tf) => tf.last_open_time),
                          ),
                        ),
                      ),
                    )}
                  </p>
                  <ul className="glance-list">
                    {data.items.slice(0, SHOWN).map((item) => (
                      <li key={item.dataset_id} className="glance-list__item">
                        <span className="glance-list__primary">
                          <code>{item.symbol}</code>
                          <span className="glance-list__meta">
                            {g.datasets.candles(formatDecimal(String(item.total_rows)))}
                          </span>
                        </span>
                        <ul className="glance-timeframes">
                          {item.timeframes.map((tf) => (
                            <li key={tf.timeframe}>
                              <code>{tf.timeframe}</code>{' '}
                              {g.datasets.candles(formatDecimal(String(tf.candles)))}
                              {' · '}
                              {tf.first_open_time && tf.last_open_time
                                ? g.datasets.coverage(
                                    formatTimestamp(tf.first_open_time),
                                    formatTimestamp(tf.last_open_time),
                                  )
                                : g.datasets.noCoverage}
                            </li>
                          ))}
                        </ul>
                        <ServerText
                          as="p"
                          className="glance-list__provenance"
                          text={item.provenance}
                        />
                      </li>
                    ))}
                  </ul>
                  {data.total > SHOWN ? (
                    <p className="glance-card__foot">
                      {g.datasets.more(Math.min(SHOWN, data.items.length), data.total)}
                    </p>
                  ) : null}
                </>
              )
            }
          </Loaded>
        </GlanceCard>

        <GlanceCard id="positions" title={g.positions.title} onOpen={onPaper}>
          <Loaded query={performance}>
            {(perf) =>
              perf.counts.total === 0 ? (
                <p className="glance-card__empty">
                  {mode === 'NORMAL' ? g.positions.emptyNormal : g.positions.emptyDemo}
                </p>
              ) : (
                <>
                  <dl className="glance-stats">
                    <div>
                      <dt>{g.positions.total}</dt>
                      <dd>{formatDecimal(String(perf.counts.total))}</dd>
                    </div>
                    <div>
                      <dt>{g.positions.open}</dt>
                      <dd>{formatDecimal(String(perf.counts.open_exposure))}</dd>
                    </div>
                    <div>
                      <dt>{g.positions.closed}</dt>
                      <dd>{formatDecimal(String(perf.counts.closed))}</dd>
                    </div>
                  </dl>
                  <Loaded query={positions}>
                    {(list) =>
                      list.items.length === 0 ? null : (
                        <>
                          <p className="glance-card__label">{g.positions.recent}</p>
                          <ul className="glance-list">
                            {list.items.slice(0, 3).map((item) => (
                              <li key={item.id} className="glance-list__row">
                                <code>{item.symbol}</code>
                                <span>
                                  {item.direction === 'LONG'
                                    ? t.common.long
                                    : item.direction === 'SHORT'
                                      ? t.common.short
                                      : item.direction}
                                </span>
                                <span className="glance-list__meta">
                                  {(g.positions.state as Readonly<Record<string, string>>)[
                                    item.state
                                  ] ?? <code>{item.state}</code>}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </>
                      )
                    }
                  </Loaded>
                </>
              )
            }
          </Loaded>
        </GlanceCard>

        <GlanceCard id="backtests" title={g.backtests.title} onOpen={onBacktest}>
          <Loaded query={backtests}>
            {(data) =>
              data.items.length === 0 ? (
                <p className="glance-card__empty">{g.backtests.empty}</p>
              ) : (
                <>
                  <ul className="glance-list">
                    {data.items.slice(0, SHOWN).map((run) => (
                      <li key={run.run_id} className="glance-list__item">
                        <span className="glance-list__primary">
                          <code>{run.symbol}</code> <code>{run.driver_timeframe}</code>
                          <span className={`glance-status glance-status--${run.status}`}>
                            {g.backtests.status[run.status]}
                          </span>
                        </span>
                        <span className="glance-list__meta">
                          <code>
                            {run.strategy_id} v{run.strategy_version}
                          </code>
                          {' · '}
                          {g.backtests.positions(run.position_count)}
                          {' · '}
                          {formatTimestamp(run.created_at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="glance-card__foot">{g.backtests.runnerNote}</p>
                </>
              )
            }
          </Loaded>
        </GlanceCard>

        <GlanceCard id="validations" title={g.validations.title} onOpen={onValidation}>
          <Loaded query={validations}>
            {(data) =>
              data.items.length === 0 ? (
                <p className="glance-card__empty">{g.validations.empty}</p>
              ) : (
                <>
                  <ul className="glance-list">
                    {data.items.slice(0, 3).map((item) => (
                      <li key={item.validation_id} className="glance-list__item">
                        <span className="glance-list__primary">
                          <code>{item.symbol}</code>
                          <code>
                            {item.strategy_id} v{item.strategy_version}
                          </code>
                        </span>
                        <span className="glance-list__meta">
                          {g.validations.holdout(item.holdout_trades)}
                          {' · '}
                          {formatTimestamp(item.created_at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="glance-card__label">{g.validations.scorecard}</p>
                  {latestValidation.isPending ? (
                    <p className="glance-card__empty" role="status">
                      {g.validations.scorecardLoading}
                    </p>
                  ) : (
                    <Loaded query={latestValidation}>
                      {(detail) => (
                        <ul className="glance-scorecard">
                          {detail.document.scorecard.dimensions.map((dim) => (
                            <li key={dim.dimension}>
                              <span>{g.validations.dimension[dim.dimension]}</span>
                              <span className={`glance-verdict glance-verdict--${dim.status}`}>
                                {g.validations.status[dim.status]}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Loaded>
                  )}
                  <p className="glance-card__foot">
                    {mode === 'RESEARCH_DEMO'
                      ? g.validations.evidenceDemo
                      : g.validations.evidenceNormal}
                  </p>
                </>
              )
            }
          </Loaded>
        </GlanceCard>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// What works in this installation

function CapabilityOverview({ presented }: { readonly presented: readonly PresentedCapability[] }) {
  const t = useT();
  const c = t.dashboard.capabilities;
  const inRelease = CATEGORY_ORDER.filter((category) => category !== 'OUTSIDE_RELEASE');
  const outside = presented.filter((item) => item.category === 'OUTSIDE_RELEASE');

  return (
    <details className="panel overview-details">
      <summary>{c.summary}</summary>
      <p className="dashboard-screen__note">{c.intro}</p>
      {inRelease.map((category) => {
        const items = presented.filter((item) => item.category === category);
        if (items.length === 0) return null;
        const label = t.capabilities.categories[category];
        return (
          <section
            key={category}
            className="dashboard-screen__capabilities"
            aria-labelledby={`capability-${category}`}
          >
            <h3 className="dashboard-screen__subheading" id={`capability-${category}`}>
              <span className={`module-card__status module-card__status--${TONE[category]}`}>
                {label.label}
              </span>
            </h3>
            <p className="dashboard-screen__note">{label.explanation}</p>
            <ul className="dashboard-screen__list">
              {items.map((item) => {
                const text = capabilityText(t, item.id);
                return (
                  <li key={item.id}>
                    <span className="dashboard-screen__name">{text.name}</span>
                    <span className="dashboard-screen__reason">{text.description}</span>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      <details className="overview-details__nested">
        <summary>{c.outside}</summary>
        <section className="dashboard-screen__future" aria-label={c.outside}>
          <p className="dashboard-screen__note">{c.outsideIntro}</p>
          <ul className="dashboard-screen__list">
            {outside.map((item) => {
              const text = capabilityText(t, item.id);
              return (
                <li key={item.id}>
                  <span className="dashboard-screen__name">{text.name}</span>
                  <span className="dashboard-screen__reason">{text.description}</span>
                </li>
              );
            })}
          </ul>
        </section>
      </details>

      <details className="overview-details__nested">
        <summary>{t.common.technicalDetails}</summary>
        <p className="dashboard-screen__note">{c.technical}</p>
        <ul className="dashboard-screen__technical">
          {presented.map((item) => (
            <li key={item.id}>
              <code>{item.id}</code> <code>{item.state}</code>{' '}
              {item.endpoint ? <code>{item.endpoint}</code> : null}
            </li>
          ))}
        </ul>
      </details>
    </details>
  );
}
