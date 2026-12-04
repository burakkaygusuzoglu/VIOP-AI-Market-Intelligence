/**
 * What the backend can actually do today (§2, §3).
 *
 * The UI is not allowed to imply a capability the runtime cannot perform, and
 * the reliable way to enforce that is to make the claim a value rather than a
 * memory. Every screen that offers an action checks here first.
 *
 * Derived from the live OpenAPI surface and the composition root, not from
 * what the codebase *contains*. Phase 8 moved three entries, and the reasons
 * are worth keeping:
 *
 * * `deterministic-analysis` and `market-data` became `AVAILABLE_NOW` because
 *   `POST /api/analysis` now runs the Phase 1-4 engines over user-supplied
 *   OHLCV. They were `APPLICATION_ONLY` while the engines existed and no HTTP
 *   surface reached them - an internal Python function is not a product
 *   feature.
 * * `screenshot-analysis` left `ENDPOINT_NOT_WIRED` because the composition
 *   root now builds the analyzer when Vision is configured, proven by a test
 *   that installs no dependency override. It is `REQUIRES_CONFIGURATION`
 *   rather than `AVAILABLE_NOW`: this deployment has no credential.
 * * `synthesis` left `DEFERRED` because a trusted `SynthesisContext` now has a
 *   producer. It is an optional step inside the analysis flow, not an endpoint
 *   of its own.
 */

export type CapabilityState =
  /** Reachable over HTTP right now, and a call can actually succeed. */
  | 'AVAILABLE_NOW'
  /**
   * The route exists and is documented, but no adapter is composed behind it,
   * so every call returns a typed failure.
   *
   * This is deliberately distinct from `AVAILABLE_NOW`. A route in the OpenAPI
   * document is not a working feature, and the difference is invisible unless
   * someone traces the dependency to the composition root - which is exactly
   * the kind of gap this matrix exists to keep out of the UI.
   *
   * No capability is in this state after Phase 8. The member is kept because
   * it names a condition that recurs, and because deleting it would delete the
   * distinction that caught the Phase 6 wiring gap.
   */
  | 'ENDPOINT_NOT_WIRED'
  /**
   * Composed at the root **when configured**, and typed NOT_CONFIGURED when
   * not. The difference from `ENDPOINT_NOT_WIRED` is that a credential would
   * actually make it work: there is a configuration that reaches the provider,
   * proven by a composition-root test that installs no dependency override.
   *
   * A UI may describe such a feature and must not offer it as working until
   * the runtime says it is - which is why `isLive()` stays false here.
   */
  | 'REQUIRES_CONFIGURATION'
  /** Implemented and tested in the backend, but not exposed over HTTP. */
  | 'APPLICATION_ONLY'
  /** Intentionally postponed to a later phase, with a known reason. */
  | 'DEFERRED'
  /** No implementation exists at any layer. */
  | 'NOT_IMPLEMENTED';

export interface Capability {
  readonly id: string;
  /** User-facing label, shown wherever the state is surfaced to a user. */
  readonly label: string;
  readonly state: CapabilityState;
  /** The HTTP surface, when there is one. */
  readonly endpoint: string | null;
  /** Why it is in this state. Shown in the developer/audit view. */
  readonly detail: string;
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
    id: 'screenshot-analysis',
    label: 'Screenshot analysis',
    state: 'REQUIRES_CONFIGURATION',
    endpoint: 'POST /api/screenshots/analyse',
    detail:
      'Phase 8 wired the composition root: when a vision model is configured, the real analyzer is built. When it is not, a typed 503 VISION_NOT_CONFIGURED is returned - a system status, not a market opinion. This deployment has no credential.',
  },
  {
    id: 'screenshot-correction',
    label: 'Observation correction',
    state: 'AVAILABLE_NOW',
    endpoint: 'POST /api/screenshots/corrections',
    detail:
      'CONFIRM / CORRECT / REJECT. The endpoint works and the original observation is never deleted; but because the vision analysis that produces observations is not connected, it is not yet reachable in the user flow.',
  },
  {
    id: 'deterministic-analysis',
    label: 'Deterministic market analysis',
    state: 'AVAILABLE_NOW',
    endpoint: 'POST /api/analysis',
    detail:
      'The Phase 1-4 engines run over historical OHLCV data supplied by the user. The result is temporary: it is not saved and cannot be recalled.',
  },
  {
    id: 'market-data',
    label: 'Market data upload',
    state: 'AVAILABLE_NOW',
    endpoint: 'POST /api/analysis',
    detail:
      'The user uploads a CSV. The system never downloads market data on its own; live data belongs to Phase 13 and external providers to Phase 15.',
  },
  {
    id: 'synthesis',
    label: 'Claude synthesis',
    state: 'REQUIRES_CONFIGURATION',
    endpoint: 'POST /api/analysis',
    detail:
      'Phase 8 produced the real analysis context; synthesis is now an optional step of this flow. When it is not configured the deterministic analysis is still returned and the synthesis status is NOT_CONFIGURED. There is no separate synthesis endpoint.',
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
    detail: 'Requires persistence.',
  },
  {
    id: 'live-analysis',
    label: 'Live analysis',
    state: 'NOT_IMPLEMENTED',
    endpoint: null,
    detail: 'There is no live market data provider.',
  },
  {
    id: 'simulated-live-stream',
    label: 'Live monitoring (simulated historical stream)',
    // Phase 13 Part 2A. Real routes, a real stream and the real Part 1 market
    // state - over *stored historical* datasets. Its provenance is
    // SIMULATED_HISTORICAL_STREAM and its market currency HISTORICAL, so it is
    // available now without making `live-analysis` (a real exchange feed) any
    // less unimplemented. Local development only: production composes none.
    state: 'AVAILABLE_NOW',
    endpoint: 'POST /api/live/sessions',
    detail:
      'Previously uploaded historical datasets are played back through the live streaming pipeline. It is not connected to an exchange and prices are not current prices. It is enabled only in local development; without authentication it is disabled in any public deployment.',
  },
  {
    id: 'paper-trading',
    label: 'Paper trading (simulation)',
    // Phase 9. The engine, the ledger, persistence and every route exist and are
    // reachable, but no verified contract metadata provider is composed, so the
    // server refuses every new position with PRODUCT_METADATA_UNAVAILABLE. That is
    // exactly ENDPOINT_NOT_WIRED: a documented route whose calls return a typed
    // failure. Not AVAILABLE_NOW, and never offered as if it were.
    state: 'ENDPOINT_NOT_WIRED',
    endpoint: 'POST /api/paper/positions',
    detail:
      'The simulation engine, event ledger and persistence are ready; but this deployment has no verified contract metadata provider, so the server refuses every new paper position. Real order execution is permanently disabled (master specification 120).',
  },
  {
    id: 'paper-performance',
    label: 'Paper trading performance and journal (simulation)',
    // Phase 10. The analytics read the append-only ledger, so the endpoint works
    // whatever is in it: with no positions it truthfully reports that nothing has
    // completed. Writing a note works as soon as a position exists.
    state: 'AVAILABLE_NOW',
    endpoint: 'GET /api/paper/performance',
    detail:
      'Computed from the immutable event ledger of recorded paper positions. Metrics that cannot be computed are shown with their reason, never as zero. Notes and tags belong to the user and change no financial value.',
  },
  {
    id: 'market-replay',
    label: 'Market replay (deterministic simulation)',
    // Phase 11. The session, the cursor and every read are reachable and work
    // against real storage; opening a position inside a replay goes through the
    // Phase 9 engine and is refused for the same reason it is elsewhere - no
    // verified contract metadata is composed here.
    state: 'AVAILABLE_NOW',
    endpoint: 'POST /api/replay/sessions',
    detail:
      "You step candle by candle through immutable historical data you uploaded. Every number is produced for the session's historical market time; no candle that closes after that moment is read. Opening a paper position in a session is refused because this deployment has no verified contract metadata.",
  },
  {
    id: 'source-status',
    label: 'Data sources and verification status',
    // Phase 15 Part 2B. Read-only routes over what this process composed and the
    // durable verification journal. Always answers: with no provider, every
    // category reads NOT_CONFIGURED. Writes happen only through the local
    // operator command, never over HTTP.
    state: 'AVAILABLE_NOW',
    endpoint: 'GET /api/sources/capabilities',
    detail:
      'Source status per category, verified contract metadata, session calendar status and review history. Read-only: verification cannot be done from the browser, only with the operator command on the server. No real data provider is connected.',
  },
] as const;

export function capability(id: string): Capability | undefined {
  return CAPABILITIES.find((item) => item.id === id);
}

/** Whether a feature may be offered as a working action in the product UI. */
export function isLive(id: string): boolean {
  return capability(id)?.state === 'AVAILABLE_NOW';
}

/**
 * Whether any runtime path can produce an analysis to display.
 *
 * True since Phase 8. It stays a function rather than becoming a constant so
 * the shell keeps asking the matrix rather than remembering the answer.
 */
export function analysisIsAvailable(): boolean {
  return isLive('deterministic-analysis');
}

/**
 * Whether a capability is described but gated on deployment configuration.
 *
 * Distinct from `isLive`: the UI may explain such a feature and must not
 * present it as working. The runtime's own typed status is the authority.
 */
export function requiresConfiguration(id: string): boolean {
  return capability(id)?.state === 'REQUIRES_CONFIGURATION';
}

/**
 * v1.0.0: the same registry as the Research Demo actually behaves.
 *
 * The demo composes disclosed TEST_FIXTURE contract metadata for SYNTH-*
 * instruments, so paper trading and replay positions work there. Describing
 * them with the normal application's refusal would be false; describing them
 * as verified would be worse. Only these entries differ.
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

function runtimeOverrides(runtime: RuntimeFlags | undefined): Record<string, Partial<Capability>> {
  return {
    'simulated-live-stream': runtime?.live_simulation
      ? {}
      : {
          state: 'REQUIRES_CONFIGURATION',
          detail:
            'Off in this deployment. It runs only in local development with LIVE_SIMULATION_ENABLED=true; Shadow mode depends on it.',
        },
    'screenshot-analysis': runtime?.vision ? { state: 'AVAILABLE_NOW' } : {},
    synthesis: runtime?.synthesis ? { state: 'AVAILABLE_NOW' } : {},
  };
}

/**
 * The registry for this deployment: the demo's honest variant where it
 * applies, and optional capabilities marked available only when the backend
 * reports them composed. With no runtime answer they stay unavailable.
 */
export function capabilitiesFor(
  researchDemo: boolean,
  runtime?: RuntimeFlags,
): readonly Capability[] {
  const optional = runtimeOverrides(runtime);
  return CAPABILITIES.map((item) => ({
    ...item,
    ...(researchDemo ? RESEARCH_DEMO_OVERRIDES[item.id] : undefined),
    ...optional[item.id],
  }));
}
