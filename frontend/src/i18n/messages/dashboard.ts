/** Research Overview: the first screen. */
export const dashboard = {
  en: {
    hero: {
      title: 'Analyse a market, size the risk, test the idea honestly',
      lede: 'Deterministic analysis of historical OHLCV data. Each analysis is temporary: it is not saved and is lost when the page is refreshed. Nothing here is investment advice, and no real order is ever created.',
      cta: 'Start Market Analysis',
      mode: {
        normal:
          'This installation works with your own historical data. No verified contract information is recorded yet, so features that price positions explain why they are refused.',
        demo: 'Research Demo: everything runs on bundled synthetic data. Results show that the research pipeline works, not that a strategy works.',
        unknown:
          'The deployment mode could not be confirmed. Nothing on this page is presented as available until it is.',
        loading: 'Checking which deployment this is…',
      },
    },
    start: {
      title: 'Get started',
      introDemo:
        'A guided path through the bundled synthetic data. Each step opens the screen where it happens.',
      introNormal:
        'A guided path through the workstation with your own historical data. Each step opens the screen where it happens.',
      stepLabel: (n: number) => `Step ${n}`,
      chip: {
        synthetic: 'Synthetic data',
        needsVerified: 'Needs verified contract information',
        unknown: 'Status unknown',
      },
      dataset: {
        title: 'Choose a dataset',
        demo: 'The demo ships synthetic SYNTH-* datasets. They are listed under Stored datasets below and can be picked in Market Replay and Backtesting.',
        normal:
          'Upload your own historical candles as CSV in Market Analysis. Stored datasets are listed under Stored datasets below.',
        action: 'Browse datasets',
      },
      analyse: {
        title: 'Run a market analysis',
        body: 'Deterministic indicators, market structure and scenarios over the candles you choose.',
        demo: 'Deterministic indicators, market structure and scenarios. On the analysis screen, “Load SYNTH-IDX sample” fills in the form with bundled candles; nothing runs until you press Analyse.',
        action: 'Analyse a market',
      },
      risk: {
        title: 'Inspect the risk',
        demo: 'The analysis result shows the risk decision and position sizing, computed with the demo’s test-fixture contract information.',
        normal:
          'The analysis result shows the risk decision. Position sizing needs verified contract information, so here it is refused with its reason.',
        action: 'Review the risk',
      },
      simulate: {
        title: 'Replay history or open a simulated position',
        demo: 'Step through history without look-ahead, or open a paper position on a synthetic instrument.',
        normal:
          'Replay works with your stored data. Opening a simulated position needs verified contract information and is refused in this installation.',
        replay: 'Replay history',
        paper: 'Open a simulated position',
      },
      backtest: {
        title: 'Run a backtest',
        demo: 'Apply fixed rules to a stored dataset and inspect every decision and simulated trade.',
        normal:
          'Backtests price positions, so they need verified contract information and are refused in this installation.',
        action: 'Run a backtest',
      },
      validate: {
        title: 'Validate the strategy',
        demo: 'Read published validations: walk-forward windows, holdout, Monte Carlo and sample sufficiency. On synthetic data, “insufficient evidence” is the expected verdict.',
        normal:
          'Validations are built from backtests, so they need the same verified contract information.',
        action: 'Read validations',
      },
    },
    glance: {
      title: 'Research at a glance',
      intro:
        'Read from what the server has stored. Nothing here is estimated, and no analysis history is kept.',
      viewAll: 'Open',
      error: 'This section could not be loaded.',
      datasets: {
        title: 'Stored datasets',
        empty:
          'No dataset is stored yet. Upload historical candles in Market Analysis or start a Market Replay to begin.',
        candles: (count: string) => `${count} candles`,
        coverage: (from: string, to: string) => `${from} → ${to}`,
        latest: (when: string) => `Latest stored candle: ${when}`,
        noCoverage: 'Coverage not reported',
        more: (shown: number, total: number) => `Showing ${shown} of ${total} datasets`,
      },
      positions: {
        title: 'Simulated positions',
        total: 'Recorded',
        open: 'Open',
        closed: 'Closed',
        recent: 'Most recent',
        emptyDemo:
          'No simulated position yet. Open one in Paper Trading or inside a Market Replay session.',
        emptyNormal:
          'No simulated position yet. Opening one needs verified contract information, which this installation does not have yet.',
        state: {
          PENDING_ENTRY: 'Entry pending',
          OPEN: 'Open',
          PARTIALLY_CLOSED: 'Partially closed',
          AMBIGUOUS_HALTED: 'Halted on an ambiguous bar',
          CLOSED: 'Closed',
          CANCELLED: 'Cancelled',
          REJECTED: 'Entry rejected',
        },
      },
      backtests: {
        title: 'Recent backtest runs',
        empty: 'No backtest has been run yet.',
        positions: (n: number) => `${n} simulated trades`,
        runnerNote: 'Open a run in Backtesting to see which test runner version produced it.',
        status: {
          PENDING: 'Pending',
          RUNNING: 'Running',
          COMPLETED: 'Completed',
          FAILED: 'Failed',
        },
      },
      validations: {
        title: 'Recent validations',
        empty: 'No validation has been published yet.',
        holdout: (n: number) => `${n} holdout trades`,
        scorecard: 'Latest scorecard',
        scorecardLoading: 'Loading the latest scorecard…',
        evidenceDemo:
          'Computed from synthetic data: it shows that the research pipeline works, not that a strategy works.',
        evidenceNormal:
          'Simulations over historical data you supplied. Read the full scorecard before drawing any conclusion.',
        dimension: {
          PERFORMANCE: 'Performance',
          RISK: 'Risk',
          GENERALIZATION: 'Generalisation',
          ROBUSTNESS: 'Robustness',
          COST_SENSITIVITY: 'Cost sensitivity',
          REGIME_STABILITY: 'Regime stability',
          SAMPLE_QUALITY: 'Sample sufficiency',
        },
        status: {
          STRONG: 'Strong',
          ACCEPTABLE: 'Acceptable',
          WEAK: 'Weak',
          INSUFFICIENT_EVIDENCE: 'Insufficient evidence',
        },
      },
    },
    modules: {
      title: 'Modules',
      paper: 'Simulated positions on an append-only ledger. No real order is ever sent.',
      performance: 'Simulation results, breakdowns and your own notes and tags.',
      replay: 'Step through stored history candle by candle, with no look-ahead.',
      backtest: 'Fixed rules over stored datasets, with a full decision trace and ledger.',
      validation: 'Walk-forward, holdout, Monte Carlo, sensitivity and sample sufficiency.',
      sources: 'Where data comes from and what is verified. No licensed provider is connected.',
      live: 'Stored history streamed through the live pipeline. Never an exchange feed.',
      shadow: 'Records signals and later outcomes without opening any position.',
    },
    capabilities: {
      summary: 'What works in this installation',
      intro:
        'Derived from what the server reports for this deployment, not from what the code contains.',
      outside: 'Outside this release',
      outsideIntro:
        'These are not part of this release. They are listed by name instead of being shown as empty cards.',
      technical: 'Show the internal state and route of each feature.',
    },
  },
};

/** The English messages; Turkish (`./tr/dashboard.ts`) is typed against this. */
export type DashboardMessages = (typeof dashboard)['en'];
