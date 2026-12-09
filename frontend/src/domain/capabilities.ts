/**
 * What the backend can actually do, and how that is presented to a person.
 *
 * The UI is not allowed to imply a capability the runtime cannot perform, and
 * the reliable way to enforce that is to make the claim a value rather than a
 * memory. Two layers live here:
 *
 * 1. `CAPABILITIES` - the engineering registry: each feature's development
 *    state and HTTP surface. It never changes with the deployment and is never
 *    shown to a user as primary text (its codes belong in a technical-details
 *    disclosure).
 * 2. `presentCapabilities()` - the user-facing category of each feature for
 *    *this* deployment, derived from the authoritative runtime answer
 *    (`/api/deployment`: mode plus the composed runtime flags). It fails
 *    closed: an unconfirmed deployment never makes anything "available".
 */

/** Development state of a feature, independent of any deployment. */
export type CapabilityState =
  /** Reachable over HTTP, and a call can succeed when its gate (if any) is open. */
  | 'AVAILABLE_NOW'
  /**
   * The route exists and is documented, but nothing is composed behind it in
   * the normal application, so every call returns a typed refusal. Distinct
   * from `AVAILABLE_NOW`: a route in the OpenAPI document is not a working
   * feature.
   */
  | 'ENDPOINT_NOT_WIRED'
  /**
   * Composed at the root only when configured, and typed NOT_CONFIGURED when
   * not. The runtime flags decide; the UI never offers it as working until the
   * runtime says it is.
   */
  | 'REQUIRES_CONFIGURATION'
  /** Implemented in the backend, but not exposed over HTTP. */
  | 'APPLICATION_ONLY'
  /** Intentionally postponed, with a known reason. */
  | 'DEFERRED'
  /** No implementation exists at any layer. */
  | 'NOT_IMPLEMENTED';

/** The runtime flag a feature depends on, as `/api/deployment` reports it. */
export type RuntimeGate = 'live_simulation' | 'shadow_mode' | 'vision' | 'synthesis';

/**
 * What must be true for a feature to work beyond its development state.
 *
 * `contract-info` means it prices money: it needs contract information
 * (multiplier, tick size). The normal application has no verified record, so
 * it refuses; the Research Demo uses disclosed test-fixture information for
 * synthetic instruments only.
 */
export type CapabilityGate = RuntimeGate | 'contract-info';

export interface Capability {
  readonly id: string;
  /** English engineering label. User-facing names come from the `capabilities` messages. */
  readonly label: string;
  readonly state: CapabilityState;
  /** The HTTP surface, when there is one. Technical detail only. */
  readonly endpoint: string | null;
  /** Why it is in this state. English engineering note; never primary UI text. */
  readonly detail: string;
  /** What else must hold, at runtime, for it to work. */
  readonly gate?: CapabilityGate;
}

export const CAPABILITIES: readonly Capability[] = [
  {
    id: 'health',
    label: 'System status',
    state: 'AVAILABLE_NOW',
    endpoint: 'GET /api/health',
    detail: 'Liveness, readiness and component health.',
  },
  {
    id: 'deterministic-analysis',
    label: 'Deterministic market analysis',
    state: 'AVAILABLE_NOW',
    endpoint: 'POST /api/analysis',
    detail:
      'The deterministic engines run over historical OHLCV data supplied by the user. The result is temporary: it is not saved and cannot be recalled.',
  },
  {
    id: 'market-data',
    label: 'Market data upload',
    state: 'AVAILABLE_NOW',
    endpoint: 'POST /api/analysis',
    detail:
      'The user uploads a CSV. The system never downloads market data on its own; no licensed provider is connected.',
  },
  {
    id: 'screenshot-analysis',
    label: 'Screenshot analysis',
    state: 'REQUIRES_CONFIGURATION',
    endpoint: 'POST /api/screenshots/analyse',
    detail:
      'Built when a vision model is configured. When it is not, the server answers VISION_NOT_CONFIGURED - a system status, not a market opinion.',
    gate: 'vision',
  },
  {
    id: 'screenshot-correction',
    label: 'Observation correction',
    state: 'AVAILABLE_NOW',
    endpoint: 'POST /api/screenshots/corrections',
    detail:
      'CONFIRM / CORRECT / REJECT. The original observation is never deleted; it is reachable in the user flow only when screenshot analysis produces observations.',
    gate: 'vision',
  },
  {
    id: 'synthesis',
    label: 'Claude synthesis',
    state: 'REQUIRES_CONFIGURATION',
    endpoint: 'POST /api/analysis',
    detail:
      'An optional step of the analysis request. When it is not configured the deterministic analysis is still returned and the synthesis status is NOT_CONFIGURED. There is no separate synthesis endpoint.',
    gate: 'synthesis',
  },
  {
    id: 'paper-trading',
    label: 'Paper trading (simulation)',
    // The engine, the ledger, persistence and every route exist, but no
    // verified contract metadata provider is composed in the normal
    // application, so the server refuses every new position with
    // PRODUCT_METADATA_UNAVAILABLE. Never AVAILABLE_NOW.
    state: 'ENDPOINT_NOT_WIRED',
    endpoint: 'POST /api/paper/positions',
    detail:
      'The simulation engine, event ledger and persistence are ready; but this deployment has no verified contract metadata provider, so the server refuses every new paper position. Real order execution is permanently disabled.',
    gate: 'contract-info',
  },
  {
    id: 'paper-performance',
    label: 'Paper trading performance and journal (simulation)',
    state: 'AVAILABLE_NOW',
    endpoint: 'GET /api/paper/performance',
    detail:
      'Computed from the immutable event ledger of recorded paper positions. Metrics that cannot be computed are shown with their reason, never as zero.',
  },
  {
    id: 'market-replay',
    label: 'Market replay (deterministic simulation)',
    state: 'AVAILABLE_NOW',
    endpoint: 'POST /api/replay/sessions',
    detail:
      "You step candle by candle through immutable historical data you uploaded. Every number is produced for the session's historical market time; no candle that closes after that moment is read. Opening a paper position in a session is refused because this deployment has no verified contract metadata.",
  },
  {
    id: 'backtesting',
    label: 'Backtesting (simulation)',
    state: 'ENDPOINT_NOT_WIRED',
    endpoint: 'POST /api/backtest/runs',
    detail:
      'Fixed rules over stored datasets. Runs price positions, so they need contract metadata; the normal application refuses them until a verified record exists.',
    gate: 'contract-info',
  },
  {
    id: 'strategy-validation',
    label: 'Strategy validation',
    state: 'ENDPOINT_NOT_WIRED',
    endpoint: 'POST /api/validation/runs',
    detail:
      'Walk-forward, holdout, Monte Carlo and sensitivity over backtest runs. Needs the same contract metadata as backtesting.',
    gate: 'contract-info',
  },
  {
    id: 'simulated-live-stream',
    label: 'Live monitoring (simulated historical stream)',
    // Stored historical datasets played back through the live pipeline. Its
    // provenance is SIMULATED_HISTORICAL_STREAM, so it never makes
    // `live-analysis` (a real exchange feed) any less unimplemented.
    state: 'AVAILABLE_NOW',
    endpoint: 'POST /api/live/sessions',
    detail:
      'Previously uploaded historical datasets are played back through the live streaming pipeline. It is not connected to an exchange and prices are not current prices. Composed only when the deployment enables it.',
    gate: 'live_simulation',
  },
  {
    id: 'shadow-mode',
    label: 'Shadow mode',
    state: 'AVAILABLE_NOW',
    endpoint: 'POST /api/shadow/runs',
    detail:
      'Observes signals on a simulated stream and records later outcomes without opening any position. Depends on the simulated live stream.',
    gate: 'shadow_mode',
  },
  {
    id: 'source-status',
    label: 'Data sources and verification status',
    state: 'AVAILABLE_NOW',
    endpoint: 'GET /api/sources/capabilities',
    detail:
      'Source status per category, verified contract metadata, session calendar status and review history. Read-only: verification is recorded by a local operator command, never from the browser.',
  },
  {
    id: 'persisted-analysis',
    label: 'Saved analysis',
    state: 'NOT_IMPLEMENTED',
    endpoint: null,
    detail: 'There is no analysis lifecycle or persistence yet.',
  },
  {
    id: 'historical-analysis',
    label: 'Analysis history',
    state: 'NOT_IMPLEMENTED',
    endpoint: null,
    detail: 'Requires analysis persistence.',
  },
  {
    id: 'live-analysis',
    label: 'Live analysis',
    state: 'NOT_IMPLEMENTED',
    endpoint: null,
    detail: 'There is no licensed live market data provider.',
  },
  {
    id: 'watchlist',
    label: 'Watchlist',
    state: 'NOT_IMPLEMENTED',
    endpoint: null,
    detail: 'Requires live market data.',
  },
  {
    id: 'setup-performance',
    label: 'Strategy and setup performance',
    state: 'NOT_IMPLEMENTED',
    endpoint: null,
    detail:
      'Positions are not recorded against an analysis, so setup and regime performance cannot be derived.',
  },
] as const;

export function capability(id: string): Capability | undefined {
  return CAPABILITIES.find((item) => item.id === id);
}

/**
 * Whether a feature is reachable at all, before any deployment gate.
 *
 * This is the static development state only. Whether it works *here* is
 * `presentCapabilities()`'s answer; gated features (contract information,
 * runtime flags) must be checked there before being offered.
 */
export function isLive(id: string): boolean {
  return capability(id)?.state === 'AVAILABLE_NOW';
}

/**
 * Whether any runtime path can produce an analysis to display. A function so
 * the shell keeps asking the matrix rather than remembering the answer.
 */
export function analysisIsAvailable(): boolean {
  return isLive('deterministic-analysis');
}

/**
 * Whether a capability is described but gated on deployment configuration.
 * The UI may explain such a feature and must not present it as working.
 */
export function requiresConfiguration(id: string): boolean {
  return capability(id)?.state === 'REQUIRES_CONFIGURATION';
}

/**
 * The Research Demo composes disclosed TEST_FIXTURE contract metadata for
 * SYNTH-* instruments, so paper trading and replay positions work there.
 * Describing them with the normal application's refusal would be false;
 * describing them as verified would be worse.
 */
const RESEARCH_DEMO_OVERRIDES: Readonly<Record<string, Partial<Capability>>> = {
  'paper-trading': {
    state: 'AVAILABLE_NOW',
    detail:
      'Research Demo: positions on the synthetic SYNTH-* instruments are priced with invented TEST_FIXTURE contract metadata. Every result is a simulation on synthetic data, not market evidence. Real order execution is permanently disabled.',
  },
  'market-replay': {
    detail:
      "You step candle by candle through immutable historical data. Every number is produced for the session's historical market time; no candle that closes after that moment is read. In the Research Demo, paper positions on SYNTH-* instruments can be opened in a session, priced with invented TEST_FIXTURE metadata.",
  },
};

/** Optional capabilities whose availability depends on runtime configuration. */
export interface RuntimeFlags {
  readonly live_simulation: boolean;
  readonly shadow_mode: boolean;
  readonly vision: boolean;
  readonly synthesis: boolean;
}

/**
 * The engineering registry for a deployment: the demo's honest variant where
 * it applies, and gated runtime features marked `REQUIRES_CONFIGURATION`
 * unless the backend reports them composed. Kept for screens that read a
 * single entry's state; the user-facing view is `presentCapabilities()`.
 */
export function capabilitiesFor(
  researchDemo: boolean,
  runtime?: RuntimeFlags,
): readonly Capability[] {
  return CAPABILITIES.map((item) => {
    const merged = { ...item, ...(researchDemo ? RESEARCH_DEMO_OVERRIDES[item.id] : undefined) };
    const gate = item.gate;
    if (gate === undefined || gate === 'contract-info') return merged;
    const state: CapabilityState =
      runtime?.[gate] === true ? 'AVAILABLE_NOW' : 'REQUIRES_CONFIGURATION';
    return { ...merged, state };
  });
}

// ---------------------------------------------------------------------------
// User-facing presentation
// ---------------------------------------------------------------------------

/** How a feature is described to a person in this deployment. */
export type CapabilityCategory =
  /** Works here. */
  | 'AVAILABLE'
  /** Works only on the Research Demo's synthetic instruments. */
  | 'DEMO_ONLY'
  /** Off in this installation; a local setup step can enable it. */
  | 'OPTIONAL_SETUP'
  /** Prices money and needs verified contract information this installation lacks. */
  | 'NEEDS_VERIFIED_INFO'
  /** Built, but nothing is composed behind it right now. */
  | 'TEMPORARILY_UNAVAILABLE'
  /** Not part of this release. */
  | 'OUTSIDE_RELEASE'
  /** The deployment could not be confirmed, so nothing is claimed. */
  | 'UNKNOWN';

/** The deployment as the shell knows it. `UNKNOWN` covers loading and failure. */
export type DeploymentMode = 'NORMAL' | 'RESEARCH_DEMO' | 'UNKNOWN';

export interface PresentedCapability {
  readonly id: string;
  readonly category: CapabilityCategory;
  /** The engineering state and route, for a technical-details disclosure only. */
  readonly state: CapabilityState;
  readonly endpoint: string | null;
}

/** Display order of categories, most useful first. */
export const CATEGORY_ORDER: readonly CapabilityCategory[] = [
  'AVAILABLE',
  'DEMO_ONLY',
  'NEEDS_VERIFIED_INFO',
  'OPTIONAL_SETUP',
  'TEMPORARILY_UNAVAILABLE',
  'UNKNOWN',
  'OUTSIDE_RELEASE',
];

function categoryOf(
  item: Capability,
  mode: DeploymentMode,
  runtime: RuntimeFlags | undefined,
): CapabilityCategory {
  if (
    item.state === 'NOT_IMPLEMENTED' ||
    item.state === 'DEFERRED' ||
    item.state === 'APPLICATION_ONLY'
  ) {
    return 'OUTSIDE_RELEASE';
  }
  // Fail closed: without a confirmed deployment nothing is "available".
  if (mode === 'UNKNOWN') return 'UNKNOWN';
  const gate = item.gate;
  if (gate === 'contract-info') {
    return mode === 'RESEARCH_DEMO' ? 'DEMO_ONLY' : 'NEEDS_VERIFIED_INFO';
  }
  if (gate !== undefined) {
    // An absent runtime answer means "not composed", never "available".
    return runtime?.[gate] === true ? 'AVAILABLE' : 'OPTIONAL_SETUP';
  }
  switch (item.state) {
    case 'AVAILABLE_NOW':
      return 'AVAILABLE';
    case 'REQUIRES_CONFIGURATION':
      return 'OPTIONAL_SETUP';
    default:
      return 'TEMPORARILY_UNAVAILABLE';
  }
}

/**
 * Every capability, categorised for this deployment.
 *
 * Derived only from what `/api/deployment` reported: its mode and runtime
 * flags. A loading or failed deployment answer is `UNKNOWN`, and then no
 * feature is presented as available.
 */
export function presentCapabilities(
  mode: DeploymentMode,
  runtime?: RuntimeFlags,
): readonly PresentedCapability[] {
  return CAPABILITIES.map((item) => ({
    id: item.id,
    category: categoryOf(item, mode, runtime),
    state: item.state,
    endpoint: item.endpoint,
  }));
}
