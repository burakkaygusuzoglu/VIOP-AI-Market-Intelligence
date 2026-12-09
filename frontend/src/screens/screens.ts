import { lazyScreen } from './lazyScreen';

/**
 * Every screen except the Research Overview, each in its own chunk. The
 * overview is the first thing a visitor sees, so it stays in the initial
 * bundle; the rest are fetched in the background once it has painted.
 */
export const AnalyzeMarket = lazyScreen(() =>
  import('./AnalyzeMarket').then((m) => m.AnalyzeMarket),
);
export const AnalysisWorkspace = lazyScreen(() =>
  import('./AnalysisWorkspace').then((m) => m.AnalysisWorkspace),
);
export const PaperTrading = lazyScreen(() => import('./PaperTrading').then((m) => m.PaperTrading));
export const PerformanceScreen = lazyScreen(() =>
  import('./Performance').then((m) => m.PerformanceScreen),
);
export const BacktestScreen = lazyScreen(() => import('./Backtest').then((m) => m.BacktestScreen));
export const ReplayScreen = lazyScreen(() => import('./Replay').then((m) => m.ReplayScreen));
export const LiveScreen = lazyScreen(() => import('./Live').then((m) => m.LiveScreen));
export const ShadowScreen = lazyScreen(() => import('./Shadow').then((m) => m.ShadowScreen));
export const SourcesScreen = lazyScreen(() => import('./Sources').then((m) => m.SourcesScreen));
export const ValidationScreen = lazyScreen(() =>
  import('./Validation').then((m) => m.ValidationScreen),
);

const ALL = [
  AnalyzeMarket,
  AnalysisWorkspace,
  PaperTrading,
  PerformanceScreen,
  BacktestScreen,
  ReplayScreen,
  LiveScreen,
  ShadowScreen,
  SourcesScreen,
  ValidationScreen,
];

/** Fetch every screen chunk. Called after first paint, and by test setup. */
export function preloadScreens(): Promise<void> {
  return Promise.all(ALL.map((screen) => screen.preload())).then(() => undefined);
}
