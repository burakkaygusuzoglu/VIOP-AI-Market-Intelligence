/**
 * Product names and descriptions of every capability, and the user-facing
 * categories they fall into in a given deployment
 * (`domain/capabilities.ts` → `presentCapabilities`). Engineering states and
 * routes are never written here; they appear only as codes in a
 * technical-details disclosure.
 */
export const capabilities = {
  en: {
    categories: {
      AVAILABLE: {
        label: 'Available',
        badge: 'Available',
        explanation: 'Works in this installation.',
      },
      DEMO_ONLY: {
        label: 'Available in Research Demo',
        badge: 'Synthetic demo',
        explanation:
          'Works on the synthetic SYNTH-* instruments only. Their contract information is a test fixture and is never labelled verified, so every result is a simulation, not market evidence.',
      },
      NEEDS_VERIFIED_INFO: {
        label: 'Requires verified market information',
        badge: 'Needs verified metadata',
        explanation:
          'Prices positions, so it needs verified contract information such as the multiplier and tick size. This installation has no verified record yet, so the server refuses it with the reason. The Research Demo shows the same workflow on synthetic data.',
      },
      OPTIONAL_SETUP: {
        label: 'Optional setup required',
        badge: 'Off in this deployment',
        explanation:
          'Not enabled in this installation. It is an optional feature that can be switched on in the local setup.',
      },
      TEMPORARILY_UNAVAILABLE: {
        label: 'Temporarily unavailable',
        badge: 'Temporarily unavailable',
        explanation: 'Built, but not connected in this installation right now.',
      },
      OUTSIDE_RELEASE: {
        label: 'Outside this release',
        badge: 'Not in this release',
        explanation:
          'Not part of this release. Listed by name so nothing appears to work when it does not.',
      },
      UNKNOWN: {
        label: 'Unknown',
        badge: 'Status unknown',
        explanation:
          'The deployment mode could not be confirmed, so this feature is not presented as available.',
      },
    },
    items: {
      health: {
        name: 'System status',
        description: 'Checks that the server and its database are reachable and healthy.',
      },
      'deterministic-analysis': {
        name: 'Market Analysis',
        description:
          'Deterministic indicators, market structure and scenarios over historical candles you supply. Each analysis is temporary and is not saved.',
      },
      'market-data': {
        name: 'Historical data upload',
        description:
          'Upload your own historical candles as CSV files. The application never downloads market data by itself.',
      },
      'screenshot-analysis': {
        name: 'Chart screenshot reading',
        description:
          'An AI vision model reads a chart screenshot as an observation to confirm, never as a market fact.',
      },
      'screenshot-correction': {
        name: 'Observation corrections',
        description:
          'Confirm, correct or reject what was read from a screenshot. The original observation is always kept.',
      },
      synthesis: {
        name: 'AI explanation',
        description:
          'An optional written explanation of a finished analysis. It interprets the numbers; it never produces them.',
      },
      'paper-trading': {
        name: 'Paper Trading',
        description:
          'Simulated positions on an append-only ledger. No real order is ever created or sent.',
      },
      'paper-performance': {
        name: 'Performance & Journal',
        description:
          'Results of your simulated positions, with your own notes and tags. A metric that cannot be computed is shown with its reason, never as zero.',
      },
      'market-replay': {
        name: 'Market Replay',
        description:
          'Step through stored history candle by candle. Nothing after the chosen moment is ever read.',
      },
      backtesting: {
        name: 'Backtesting',
        description:
          'Fixed rules applied to a stored dataset, with a full decision trace and position ledger.',
      },
      'strategy-validation': {
        name: 'Strategy Validation',
        description:
          'Walk-forward windows, a holdout period, Monte Carlo, cost sensitivity and sample sufficiency for a strategy.',
      },
      'simulated-live-stream': {
        name: 'Live Simulation',
        description:
          'Stored history played back through the live pipeline. It is never an exchange feed or a current price.',
      },
      'shadow-mode': {
        name: 'Shadow Mode',
        description:
          'Records signals and their later outcomes on a simulated stream without opening any position.',
      },
      'source-status': {
        name: 'Data Sources',
        description:
          'Where data comes from and the verification status of contract information. Read-only.',
      },
      'persisted-analysis': {
        name: 'Saved analyses',
        description:
          'Analyses are not stored in this release; each one is gone when the page is refreshed.',
      },
      'historical-analysis': {
        name: 'Analysis history',
        description: 'Needs saved analyses, which this release does not have.',
      },
      'live-analysis': {
        name: 'Live market analysis',
        description:
          'Needs a licensed real-time market data provider, and none is connected in this release.',
      },
      watchlist: {
        name: 'Watchlist',
        description: 'Needs live market data, which this release does not have.',
      },
      'setup-performance': {
        name: 'Strategy and setup performance',
        description:
          'Positions are not linked to the analysis that suggested them, so results by setup or market regime cannot be derived.',
      },
    },
  },
};

/** The English messages; Turkish (`./tr/capabilities.ts`) is typed against this. */
export type CapabilitiesMessages = (typeof capabilities)['en'];
