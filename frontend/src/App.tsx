import { useCallback, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { requestAnalysis, type AnalysisRequestPayload } from './api/analysis';
import { ApiError } from './api/client';
import { mapAnalysis } from './api/mapAnalysis';
import { BrandMark } from './components/BrandMark';
import { ModeToggle } from './components/ModeToggle';
import {
  DeploymentProvider,
  ResearchDemoBanner,
  ResearchDemoNavTag,
} from './components/ResearchDemo';
import type { AnalysisReadModel } from './domain/models';
import { AnalysisWorkspace, type ExperienceMode } from './screens/AnalysisWorkspace';
import { AnalyzeMarket } from './screens/AnalyzeMarket';
import { Dashboard } from './screens/Dashboard';
import { PaperTrading } from './screens/PaperTrading';
import { PerformanceScreen } from './screens/Performance';
import { BacktestScreen } from './screens/Backtest';
import { ReplayScreen } from './screens/Replay';
import { LiveScreen } from './screens/Live';
import { ShadowScreen } from './screens/Shadow';
import { SourcesScreen } from './screens/Sources';
import { ValidationScreen } from './screens/Validation';
import { useTranslations } from './i18n';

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

const NAV_GROUPS: readonly {
  title: string;
  items: readonly { screen: Screen; label: string }[];
}[] = [
  {
    title: 'Workspace',
    items: [
      { screen: 'dashboard', label: 'Dashboard' },
      { screen: 'analyze', label: 'Market Analysis' },
      { screen: 'paper', label: 'Paper Trading' },
      { screen: 'performance', label: 'Performance & Journal' },
      { screen: 'replay', label: 'Replay' },
    ],
  },
  {
    title: 'Research',
    items: [
      { screen: 'backtest', label: 'Backtesting' },
      { screen: 'validation', label: 'Strategy Validation' },
    ],
  },
  {
    title: 'System',
    items: [
      { screen: 'sources', label: 'Data Sources' },
      { screen: 'live', label: 'Live Simulation' },
      { screen: 'shadow', label: 'Shadow Mode' },
    ],
  },
];

export function App() {
  const t = useTranslations();
  const [mode, setMode] = useState<ExperienceMode>('BEGINNER');
  const [screen, setScreen] = useState<Screen>('dashboard');
  const [analysis, setAnalysis] = useState<AnalysisReadModel | null>(null);

  const latestTicket = useRef(0);
  const inFlight = useRef<AbortController | null>(null);

  const mutation = useMutation({
    mutationFn: async (payload: AnalysisRequestPayload) => {
      inFlight.current?.abort();
      const controller = new AbortController();
      inFlight.current = controller;

      const ticket = ++latestTicket.current;
      const dto = await requestAnalysis(payload, controller.signal);
      return { ticket, model: mapAnalysis(dto) };
    },
    onSuccess: (result) => {
      // The guard. A response from an older submission is discarded rather
      // than rendered over a newer one.
      if (result.ticket !== latestTicket.current) return;
      setAnalysis(result.model);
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

  const error =
    mutation.error instanceof ApiError
      ? mutation.error.message
      : mutation.error
        ? 'The analysis request could not be completed.'
        : null;

  return (
    <DeploymentProvider>
      <main className={`app app--${mode === 'PRO' ? 'pro' : 'beginner'}`}>
        <ResearchDemoBanner />
        <header className="app__header">
          <div className="app__brand">
            <BrandMark size={40} />
            <div>
              <h1 className="app__title">{t.appName}</h1>
              <p className="app__tagline">{t.tagline}</p>
            </div>
          </div>
          <div className="app__header-controls">
            <span className="app__mode-chip" aria-hidden="true">
              {mode === 'PRO' ? 'Pro view · technical detail' : 'Beginner view · guided'}
            </span>
            <ModeToggle mode={mode} onChange={setMode} />
          </div>
        </header>

        {/* One persistent way to move between screens. The analysis workspace
            has no entry of its own: it belongs to "Market Analysis". */}
        <div className="app__workspace">
          <nav className="app-nav" aria-label="Primary">
            {NAV_GROUPS.map((group) => (
              <div className="app-nav__group" key={group.title}>
                <p className="app-nav__group-title" id={`nav-${group.title}`}>
                  {group.title}
                </p>
                <ul className="app-nav__list" aria-labelledby={`nav-${group.title}`}>
                  {group.items.map((item) => {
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
            <ResearchDemoNavTag />
          </nav>
          <div className="app__content">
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

            {screen === 'paper' && <PaperTrading mode={mode} />}

            {screen === 'replay' && <ReplayScreen mode={mode} />}

            {screen === 'backtest' && <BacktestScreen mode={mode} />}

            {screen === 'live' && <LiveScreen mode={mode} />}

            {screen === 'shadow' && <ShadowScreen mode={mode} />}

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
                mode={mode}
                onBack={() => {
                  setAnalysis(null);
                  setScreen('analyze');
                }}
              />
            )}

            <section className="panel">
              <h2 className="panel__title">{t.executionMode.title}</h2>
              <p className="status-badge status-badge--degraded">
                <span className="status-badge__dot" aria-hidden="true" />
                {t.executionMode.value}
              </p>
              <p className="notice notice--warning">{t.executionMode.detail}</p>
            </section>
          </div>
        </div>
      </main>
    </DeploymentProvider>
  );
}
