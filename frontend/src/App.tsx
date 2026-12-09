import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { requestAnalysis, type AnalysisRequestPayload } from './api/analysis';
import { mapAnalysis } from './api/mapAnalysis';
import { BrandMark } from './components/BrandMark';
import { ModeToggle } from './components/ModeToggle';
import {
  DeploymentProvider,
  ResearchDemoBanner,
  ResearchDemoNavTag,
} from './components/ResearchDemo';
import type { AnalysisReadModel } from './domain/models';
import type { ExperienceMode, PlannedLevels } from './screens/AnalysisWorkspace';
import { Dashboard } from './screens/Dashboard';
import {
  AnalysisWorkspace,
  AnalyzeMarket,
  BacktestScreen,
  LiveScreen,
  PaperTrading,
  PerformanceScreen,
  preloadScreens,
  ReplayScreen,
  ShadowScreen,
  SourcesScreen,
  ValidationScreen,
} from './screens/screens';
import { useT, type T } from './i18n';
import { describeError } from './i18n/describeError';
import { LanguageSwitcher } from './components/LanguageSwitcher';

/**
 * The workstation shell.
 *
 * Phase 8A's shell rendered one honest "no analysis exists" state, with a
 * failing test standing in for the query nobody could write yet. Phase 8 wires
 * `POST /api/analysis`, so that tripwire has been paid off: this component now
 * makes the real request.
 *
 * ## Navigation without a router, deliberately
 *
 * Three screens, and the analysis is **ephemeral**: it exists only in this
 * component's state and cannot survive a reload. A router would give each
 * screen a URL, and a URL for the workspace would be a promise the system
 * cannot keep - a bookmark or a refresh would land on an empty page that looks
 * broken. So navigation is a state machine, the workspace has no address, and
 * the screen says out loud that the result is not saved.
 *
 * Worth revisiting the moment analyses become persistent; until then a routing
 * dependency would buy an address for something with no permanent existence.
 *
 * ## A stale response cannot overwrite a newer one (§34)
 *
 * Phase 8A had no analysis request and correctly deferred this. Now there is
 * one, and two are easy to have in flight: submit, change a file, submit again.
 * If the first finishes second, its result must not replace the second's.
 *
 * Each submission takes a sequence number and an `AbortController`. Starting a
 * request aborts the previous one, and a result is written to state only if its
 * ticket is still the newest - so a slow answer is both cancelled and, should
 * it arrive anyway, ignored.
 */

type Screen =
  | 'dashboard'
  | 'analyze'
  | 'workspace'
  | 'paper'
  | 'performance'
  | 'replay'
  | 'backtest'
  | 'live'
  | 'shadow'
  | 'sources'
  | 'validation';

type NavGroup = keyof T['shell']['nav']['groups'];

const NAV_GROUPS: readonly { group: NavGroup; screens: readonly Screen[] }[] = [
  { group: 'overview', screens: ['dashboard'] },
  { group: 'workspace', screens: ['analyze', 'paper', 'performance', 'replay'] },
  { group: 'research', screens: ['backtest', 'validation', 'live', 'shadow'] },
  { group: 'system', screens: ['sources'] },
];

export function App() {
  const t = useT();
  const [mode, setMode] = useState<ExperienceMode>('BEGINNER');
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [menuOpen, setMenuOpen] = useState(false);
  const [analysis, setAnalysis] = useState<AnalysisReadModel | null>(null);
  // The entry and stop the user submitted with that analysis. They are the
  // user's own inputs, kept only to draw them on the chart.
  const [planned, setPlanned] = useState<PlannedLevels>({ entry: null, stop: null });

  const latestTicket = useRef(0);
  const inFlight = useRef<AbortController | null>(null);

  const mutation = useMutation({
    mutationFn: async (payload: AnalysisRequestPayload) => {
      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;

      const ticket = ++latestTicket.current;
      const dto = await requestAnalysis(payload, controller.signal);
      return {
        ticket,
        model: mapAnalysis(dto),
        planned: { entry: payload.entry_price ?? null, stop: payload.stop_price ?? null },
      };
    },
    onSuccess: (result) => {
      // The guard. A response from an older submission is discarded rather
      // than rendered over a newer one.
      if (result.ticket !== latestTicket.current) return;
      setAnalysis(result.model);
      setPlanned(result.planned);
      setScreen('workspace');
    },
  });

  const { mutate, reset } = mutation;

  const analyse = useCallback(
    (payload: AnalysisRequestPayload) => {
      mutate(payload);
    },
    [mutate],
  );

  const cancel = useCallback(() => {
    inFlight.current?.abort();
    // Invalidate whatever is outstanding, so a late success cannot land.
    latestTicket.current += 1;
    reset();
  }, [reset]);

  const error = mutation.error ? describeError(mutation.error, t).message : null;

  // Other screens' chunks are fetched once the overview has painted, so a
  // navigation is instant without making the first load pay for them.
  useEffect(() => {
    const timer = window.setTimeout(() => void preloadScreens().catch(() => undefined), 300);
    return () => window.clearTimeout(timer);
  }, []);

  // A new screen starts at its top, not at the previous screen's scroll depth.
  useEffect(() => {
    document.documentElement.scrollTop = 0;
  }, [screen]);

  // The browser tab names the screen, in the reader's language.
  const screenTitle = t.shell.nav.screens[screen];
  useEffect(() => {
    document.title = t.shell.documentTitle(screenTitle);
  }, [t, screenTitle]);

  return (
    <DeploymentProvider>
      <main className={`app app--${mode === 'PRO' ? 'pro' : 'beginner'}`}>
        <a className="skip-link" href="#app-content">
          {t.shell.skipToContent}
        </a>
        <ResearchDemoBanner />
        <header className="app__header">
          <div className="app__brand">
            <BrandMark size={40} />
            <div>
              <h1 className="app__title">{t.shell.appName}</h1>
              <p className="app__tagline">{t.shell.tagline}</p>
            </div>
          </div>
          <div className="app__header-controls">
            <span className="app__mode-chip" aria-hidden="true">
              {mode === 'PRO' ? t.shell.mode.chipPro : t.shell.mode.chipBeginner}
            </span>
            <ModeToggle mode={mode} onChange={setMode} />
            <LanguageSwitcher />
          </div>
        </header>

        {/* One persistent way to move between screens. The analysis workspace
            has no entry of its own: it belongs to "Market Analysis". */}
        <div className="app__workspace">
          <nav className="app-nav" aria-label={t.shell.nav.label}>
            {/* Below the sidebar breakpoint the destinations fold into a menu,
                so no label is ever clipped on a phone. */}
            <button
              type="button"
              className="app-nav__toggle"
              aria-expanded={menuOpen}
              aria-controls="app-nav-groups"
              aria-label={menuOpen ? t.shell.nav.closeMenu : t.shell.nav.openMenu}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span className="app-nav__toggle-icon" aria-hidden="true">
                {menuOpen ? '✕' : '☰'}
              </span>
              <span>{screenTitle}</span>
            </button>
            <div
              id="app-nav-groups"
              className={`app-nav__groups${menuOpen ? ' app-nav__groups--open' : ''}`}
            >
              {NAV_GROUPS.map((group) => (
                <div className="app-nav__group" key={group.group}>
                  <p className="app-nav__group-title" id={`nav-${group.group}`}>
                    {t.shell.nav.groups[group.group]}
                  </p>
                  <ul className="app-nav__list" aria-labelledby={`nav-${group.group}`}>
                    {group.screens.map((target) => {
                      const item = { screen: target, label: t.shell.nav.screens[target] };
                      const current =
                        screen === item.screen ||
                        (item.screen === 'analyze' && screen === 'workspace');
                      return (
                        <li key={item.screen}>
                          <button
                            type="button"
                            className={`app-nav__item${current ? ' app-nav__item--current' : ''}`}
                            aria-current={current ? 'page' : undefined}
                            onClick={() => {
                              setMenuOpen(false);
                              if (screen === 'analyze' || screen === 'workspace') cancel();
                              if (item.screen === 'analyze' && analysis && screen !== 'analyze') {
                                setScreen('workspace');
                                return;
                              }
                              setScreen(item.screen);
                            }}
                          >
                            {item.label}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
            <ResearchDemoNavTag />
          </nav>
          <div className="app__content" id="app-content" tabIndex={-1}>
            {screen === 'dashboard' && (
              <Dashboard
                onAnalyse={() => setScreen('analyze')}
                onPaper={() => setScreen('paper')}
                onPerformance={() => setScreen('performance')}
                onReplay={() => setScreen('replay')}
                onBacktest={() => setScreen('backtest')}
                onLive={() => setScreen('live')}
                onShadow={() => setScreen('shadow')}
                onSources={() => setScreen('sources')}
                onValidation={() => setScreen('validation')}
              />
            )}

            {/* Screens arrive in their own chunks; until one is ready, a single
                localized line stands in for it. */}
            <Suspense
              fallback={
                <p className="panel screen-loading" role="status">
                  {t.common.loading}
                </p>
              }
            >
              {screen === 'paper' && <PaperTrading mode={mode} />}

              {screen === 'replay' && <ReplayScreen mode={mode} />}

              {screen === 'backtest' && <BacktestScreen mode={mode} />}

              {screen === 'live' && (
                <LiveScreen
                  mode={mode}
                  onOpenReplay={() => setScreen('replay')}
                  onOpenShadow={() => setScreen('shadow')}
                />
              )}

              {screen === 'shadow' && (
                <ShadowScreen
                  mode={mode}
                  onOpenReplay={() => setScreen('replay')}
                  onOpenLive={() => setScreen('live')}
                />
              )}

              {screen === 'sources' && <SourcesScreen mode={mode} />}

              {screen === 'validation' && <ValidationScreen mode={mode} />}

              {screen === 'performance' && <PerformanceScreen mode={mode} />}

              {screen === 'analyze' && (
                <AnalyzeMarket
                  onAnalyse={analyse}
                  onCancel={cancel}
                  busy={mutation.isPending}
                  error={error}
                />
              )}

              {screen === 'workspace' && analysis && (
                <AnalysisWorkspace
                  analysis={analysis}
                  planned={planned}
                  mode={mode}
                  onBack={() => {
                    setAnalysis(null);
                    setScreen('analyze');
                  }}
                />
              )}
            </Suspense>

            <section className="panel">
              <h2 className="panel__title">{t.shell.executionMode.title}</h2>
              <p className="status-badge status-badge--degraded">
                <span className="status-badge__dot" aria-hidden="true" />
                {t.shell.executionMode.value}
              </p>
              <p className="notice notice--warning">{t.shell.executionMode.detail}</p>
            </section>
          </div>
        </div>
      </main>
    </DeploymentProvider>
  );
}
