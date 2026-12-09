/** Market Replay: the session list, the creation form, the workspace and its controls. */
export const replay = {
  en: {
    title: 'Market Replay',
    back: 'Back to dashboard',
    banner: {
      label: 'Simulation notice',
      title: 'Market replay — simulation',
      bodyUploaded:
        'You step candle by candle through historical data you uploaded yourself. Every number is calculated for the historical moment you chose; no candle still open at that moment is shown. No real order is created.',
      bodyDemo:
        'You step candle by candle through a historical dataset — in the Research Demo, the shipped data is synthetic. Every number is calculated for the historical moment you chose; no candle still open at that moment is shown. No real order is created.',
    },
    state: {
      READY: 'Ready',
      IN_PROGRESS: 'In progress',
      END_OF_DATASET: 'End of dataset',
    },
    cursor: {
      heading: 'Historical market time',
      instrument: 'Instrument',
      stepTimeframe: 'Step timeframe',
      status: 'Status',
      revealed: 'Revealed candles',
      version: 'Version',
      dataset: 'Dataset',
      start: 'Start',
      session: 'Session',
    },
    provenance: {
      dataUploaded: 'Data: historical data you supplied',
      dataDemo: 'Data: historical dataset in the Research Demo (the shipped data is synthetic)',
      fills: 'Fills: simulated',
      execution: 'Order execution: disabled',
    },
    chart: {
      heading: 'Revealed candles',
      tabsLabel: 'Timeframe',
      missing: 'This timeframe is not in this dataset.',
      revealed: (revealed: string, total: string) =>
        `${revealed} candles revealed of ${total} in the dataset`,
      truncated: (drawn: string) => `; the latest ${drawn} are drawn on the chart.`,
      all: '; all are drawn.',
      levelEntry: (position: string) => `${position} entry fill`,
      levelStop: (position: string) => `${position} stop`,
      levelTarget: (position: string, index: number) => `${position} target ${index}`,
      levelsNote: 'The lines are the recorded entry fill, stop and open targets of open positions.',
    },
    availability: {
      heading: 'Timeframe availability',
      caption: 'A candle is visible only if it closed at or before the historical market time.',
      timeframe: 'Timeframe',
      revealed: 'Revealed',
      inDataset: 'In dataset',
    },
    analysis: {
      heading: 'Analysis at this moment',
      time: 'Analysis time:',
      produced: 'The deterministic analysis was produced only from candles closed by this moment.',
      notEnough: 'There are not enough closed candles for an analysis at this moment.',
      candles: (timeframe: string, candles: string) => `${timeframe}: ${candles} candles`,
      notIncluded: ' · not included in the analysis',
    },
    positions: {
      heading: 'Simulated positions in this session',
      empty: 'No position has been opened in this session yet.',
      position: 'Position',
      direction: 'Direction',
      status: 'Status',
      gross: 'Realized (gross)',
      bars: 'Candles processed',
    },
    performance: {
      scope: (count: string) => `These metrics cover only the ${count} positions of this session.`,
    },
    sessions: {
      heading: 'Saved market replay sessions',
      empty: 'No sessions yet. Start by uploading historical data below.',
      candles: (revealed: string, total: string) => `${revealed} / ${total} candles`,
    },
    create: {
      heading: 'New market replay session',
      intro:
        'Upload your own historical OHLCV file for each timeframe. The step timeframe sets how many candles one step advances and must be among the uploaded files.',
      symbol: 'Instrument code',
      symbolPlaceholder: 'e.g. the code in your file',
      symbolHint:
        'The code you type is not verified contract metadata: no multiplier, tick or margin information is derived from it.',
      start: 'Start time (UTC)',
      startHint:
        'Candles closed before this moment can be used as warm-up history; later ones are revealed only step by step.',
      stepTimeframe: 'Step timeframe',
      fileLabel: (timeframe: string) => `${timeframe} file`,
      notUploaded: 'Not uploaded',
      submit: 'Start session',
    },
    controls: {
      heading: 'Market replay controls',
      end: 'Every candle in this dataset has been revealed. To watch the same data again, start a new session; market replay only moves forward.',
      stepOne: 'Step one candle',
      pause: 'Pause',
      play: 'Play',
      speed: 'Playback speed',
      speedValue: (value: string) => `${value}×`,
      speedNote:
        'Playback speed only changes the wait between commands. The same sequence of commands produces the same candles, the same fills and the same results at any speed.',
      howMany: 'How many candles',
      stepMany: (count: string) => `Step ${count} candles`,
      limit: (max: string) => `At most ${max} candles`,
      analyse: 'Analyse this moment',
      performance: 'Session performance',
      list: 'Session list',
      analysisNote:
        'The analysis runs only when you ask: stepping forward produces no analysis by itself and starts no language model call.',
    },
  },
};

/** The English messages; Turkish (`./tr/replay.ts`) is typed against this. */
export type ReplayMessages = (typeof replay)['en'];
