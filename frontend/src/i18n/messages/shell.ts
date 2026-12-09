/** The application shell: brand, navigation, view and language controls, the
 * deployment disclosure, system status and the execution-mode notice. */
export const shell = {
  en: {
    appName: 'VIOP Intelligence',
    skipToContent: 'Skip to content',
    tagline: 'Market intelligence & strategy research workstation',
    documentTitle: (screen: string) => `${screen} · VIOP Intelligence`,
    nav: {
      label: 'Primary',
      openMenu: 'Open navigation',
      closeMenu: 'Close navigation',
      groups: {
        overview: 'Overview',
        workspace: 'Workspace',
        research: 'Research',
        system: 'System',
      },
      screens: {
        dashboard: 'Research Overview',
        analyze: 'Market Analysis',
        workspace: 'Analysis Workspace',
        paper: 'Paper Trading',
        performance: 'Performance & Journal',
        replay: 'Market Replay',
        backtest: 'Backtesting',
        validation: 'Strategy Validation',
        live: 'Live Simulation',
        shadow: 'Shadow Mode',
        sources: 'Data Sources',
      },
    },
    mode: {
      legend: 'View',
      beginner: 'Beginner',
      beginnerHint: 'Summary and reasoning',
      pro: 'Pro',
      proHint: 'Raw values and references',
      chipBeginner: 'Beginner view · guided',
      chipPro: 'Pro view · technical detail',
    },
    language: {
      legend: 'Language',
      en: 'English',
      tr: 'Türkçe',
      changed: (name: string) => `Language changed to ${name}.`,
    },
    demo: {
      unknownTitle: 'Deployment mode could not be confirmed.',
      unknownBody:
        'Treat every result on this page as unverified until the connection to the backend is restored.',
      region: 'Research Demo disclosure',
      tag: 'RESEARCH DEMO',
      title: 'Synthetic data, not real market evidence.',
      details: 'What this means and what the demo cannot show',
      instruments: (symbols: string) => `Synthetic instruments: ${symbols}`,
      trustPolicy: (policy: string) => `Contract trust policy: ${policy}`,
      badge: 'SYNTHETIC DEMO',
      badgeTitle:
        'Computed by the real engines from synthetic candles and test-fixture contract information. Not real market evidence.',
      unconfirmed: 'MODE UNCONFIRMED',
      unconfirmedTitle:
        'The deployment mode could not be confirmed. Treat this result as unverified.',
      navTag: 'RESEARCH DEMO · synthetic data',
      serverText: 'Provided by the server in English.',
    },
    systemStatus: {
      title: 'System Status',
      checking: 'Checking…',
      ok: 'Operational',
      degraded: 'Degraded',
      unreachable: 'Server unreachable',
      environment: 'Environment',
      version: 'Version',
      checkedAt: 'Checked at',
      components: 'Components',
      database: 'Database',
      latency: 'Latency',
      retry: 'Retry',
      details: 'System details',
    },
    executionMode: {
      title: 'Execution Mode',
      value: 'ANALYSIS AND SIGNALS ONLY',
      detail:
        'This application never sends real orders. Any real trade is entered manually by the user at their own broker.',
    },
  },
};

/** The English messages; Turkish (`./tr/shell.ts`) is typed against this. */
export type ShellMessages = (typeof shell)['en'];
