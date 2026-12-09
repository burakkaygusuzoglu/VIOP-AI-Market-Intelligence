/**
 * Market Analysis: the input form, the analysis workspace and every panel it
 * is built from (final state, risk, scenarios, evidence, indicators, the
 * timeframe ladder, reasoning, the chart, screenshots).
 *
 * Machine codes the server sends (roles, directions, states, categories,
 * outcomes) are translated here. Sentences the server writes are not: they go
 * through `<ServerText>`.
 */
export const analysis = {
  en: {
    roles: { REGIME: 'Regime', BIAS: 'Bias', SETUP: 'Setup', ENTRY: 'Entry' },
    direction: {
      BULLISH: 'Bullish',
      BEARISH: 'Bearish',
      NEUTRAL: 'Neutral',
      UNAVAILABLE: 'No data',
    },
    confirmation: {
      CONFIRMED: 'Confirmed',
      FORMING: 'Forming',
      PENDING: 'Pending',
      POINT_IN_TIME: 'Point in time',
      UNKNOWN: 'Unknown',
    },
    strength: { WEAK: 'weak', MODERATE: 'moderate', STRONG: 'strong' },
    evidenceCategory: {
      TREND: 'Trend',
      STRUCTURE: 'Structure',
      REGIME: 'Regime',
      MOMENTUM: 'Momentum',
      INTRADAY: 'Intraday',
      LEVEL: 'Level',
      BREAKOUT: 'Breakout',
      RETEST: 'Retest',
      VOLUME: 'Volume',
      DIVERGENCE: 'Divergence',
      BASIS: 'Basis',
      OPEN_INTEREST: 'Open interest',
    },
    provenance: {
      label: {
        CALCULATED: 'Calculated',
        STRUCTURED_DATA: 'Market data',
        USER_CONFIRMED: 'User confirmed',
        VISION_READ: 'Read from image',
        AI_INFERENCE: 'AI inference',
        UNVERIFIED: 'Unverified',
        MISSING: 'Missing',
      },
      description: {
        CALCULATED: 'Calculated by the deterministic engine. Authoritative value.',
        STRUCTURED_DATA: 'Taken from verified market data. Authoritative value.',
        USER_CONFIRMED:
          'Confirmed by the user. Stronger than a raw reading, weaker than market data.',
        VISION_READ: 'Read from a screenshot by a model. Not authoritative.',
        AI_INFERENCE: 'A model inference from an image. The weakest source; not authoritative.',
        UNVERIFIED: 'Unverified. Cannot be used as authoritative in a calculation.',
        MISSING: 'This information is not available. It does not mean neutral or zero.',
      },
      notAuthoritative: 'not authoritative',
    },

    form: {
      title: 'Market Analysis',
      intro:
        'Upload your own historical price data and get a step-by-step analysis. Every number is calculated from the files you provide; nothing is downloaded on your behalf.',
      sample: {
        title: 'Try it with the bundled synthetic sample',
        body: 'Fills in the form with this demo’s own SYNTH-* candles (1D and 1H), an account balance and a risk amount. Nothing is analysed until you press Analyse, and nothing is saved. Synthetic data: not market evidence.',
        load: (symbol: string) => `Load ${symbol} sample`,
        loading: 'Loading the sample…',
        loaded: (symbol: string) => `${symbol} sample loaded. Review the form, then press Analyse.`,
        failed: 'The bundled sample could not be loaded. You can still upload your own files.',
      },
      instrumentLegend: '1. Instrument',
      symbolLabel: 'Contract / symbol',
      symbolHint:
        'The code you type is a name only; it is not verified contract metadata. Contract details such as the multiplier, tick size and margin are used only when they come from a verified source; otherwise the calculations that need them are skipped.',
      dataLegend: '2. Price data',
      dataHintBefore: 'Add one CSV file per timeframe, with the columns',
      dataHintAfter:
        'At least one file is needed. A timeframe you leave out is reported as missing, never treated as neutral.',
      fileAria: (code: string, role: string) => `${code} (${role}) CSV file`,
      rows: (count: number) => `about ${count} rows`,
      remove: 'Remove',
      noFile: 'No file selected',
      readError: (code: string) => `The ${code} file could not be read. Please choose it again.`,
      accountLegend: '3. Account and risk (optional)',
      accountHint:
        'Fill in all of balance, risk, entry and stop to see a position size. Leave them empty to analyse the market only.',
      equityLabel: 'Account balance',
      currencyLabel: 'Currency',
      currencyHint: 'Shown next to amounts exactly as typed; never guessed.',
      riskLabel: 'Risk per trade',
      riskHint: 'The most you are prepared to lose on this trade, in the account currency.',
      entryLabel: 'Planned entry',
      stopLabel: 'Stop',
      invalidNumber: (field: string) =>
        `${field}: enter a number, for example 12,450.75 (comma for thousands, point for decimals).`,
      screenshotsLegend: '4. Chart screenshots (optional)',
      summaryHeading: 'Before you submit',
      supplied: 'Timeframes supplied:',
      missing: 'Missing timeframes:',
      none: 'none',
      riskCalc: 'Risk calculation:',
      riskReady: 'inputs complete; verified contract information is still required',
      riskIncomplete: 'needs balance, entry and stop',
      riskInvalid: 'fix the highlighted numbers first',
      screenshotItem: 'Screenshot analysis:',
      screenshotAvailable: 'Optional AI insights — available',
      screenshotSetup: 'Optional AI insights — setup required',
      screenshotScope: '— a separate tool; it is not part of this analysis or the AI synthesis.',
      synthesisItem: 'AI synthesis:',
      synthesisOn: 'optional, set up',
      synthesisOff: 'optional, setup required. The deterministic analysis is produced either way.',
      submit: 'ANALYSE',
      busy: 'Analysing…',
      busyAnnounce: 'Analysing, please wait.',
      submitHint: 'Enter a symbol and add at least one CSV file to start.',
    },

    workspace: {
      asOf: (time: string) => `Analysis data as of: ${time}`,
      ephemeral:
        'This analysis is temporary; it is not saved and is lost if the page is refreshed.',
      newAnalysis: 'New analysis',
      summary: 'Summary',
      chart: 'Price chart',
      chartTimeframe: 'Chart timeframe',
      panel: 'Analysis panel',
      missing: 'Missing information',
      dataQuality: 'Data quality notes',
      moreIssues: (count: number) => `${count} more notes not listed.`,
      audit: 'Audit',
      analysisId: 'Analysis id',
      contextDigest: 'Context digest',
      generatedAt: 'Generated at',
      contractVerified: 'Contract verified',
    },

    dataQuality: {
      EMPTY_SERIES: 'No candles',
      NAIVE_TIMESTAMP: 'Time without a time zone',
      NON_FINITE_VALUE: 'Invalid number',
      NEGATIVE_PRICE: 'Negative price',
      ZERO_PRICE: 'Zero price',
      INVALID_OHLC_RELATIONSHIP: 'Inconsistent open/high/low/close',
      NEGATIVE_VOLUME: 'Negative volume',
      FORMING_CANDLE: 'Candle still forming',
      SYMBOL_MISMATCH: 'Different symbol',
      TIMEFRAME_MISMATCH: 'Different timeframe',
      DUPLICATE_CANDLE: 'Duplicate candle',
      CONFLICTING_DUPLICATE: 'Conflicting duplicate candle',
      OUT_OF_ORDER: 'Candles out of order',
      IRREGULAR_INTERVAL: 'Irregular spacing',
      MALFORMED_ROW: 'Unreadable row',
      MISSING_CANDLES: 'Missing candles',
      ZERO_VOLUME: 'Zero volume',
      EXTREME_MOVE: 'Extreme price move',
      INSUFFICIENT_HISTORY: 'Short history',
      TIMEZONE_NORMALIZED: 'Times converted to UTC',
    },

    dashboard: {
      asOf: (time: string) => `Analysis data: ${time}`,
      digest: 'Context digest (audit):',
      missing: 'Missing information',
      measured: 'Measured values',
    },

    unavailable: {
      defaultDetail:
        'No analysis has been produced yet, so there is nothing to show. This is not an opinion about the market. Start a Market Analysis with your own CSV files to get one.',
      heading: 'What works today',
      intro:
        'This list shows what you can actually use in this environment, so nothing is offered that cannot run.',
      states: {
        AVAILABLE_NOW: 'Available',
        ENDPOINT_NOT_WIRED: 'Built, not connected here',
        REQUIRES_CONFIGURATION: 'Optional, setup required',
        APPLICATION_ONLY: 'Internal only',
        DEFERRED: 'Planned',
        NOT_IMPLEMENTED: 'Not available yet',
      },
      names: {
        health: 'System status',
        'screenshot-analysis': 'Optional AI screenshot reading',
        'screenshot-correction': 'Correcting screenshot readings',
        'deterministic-analysis': 'Market analysis',
        'market-data': 'Price data upload',
        synthesis: 'Optional AI summary',
        'persisted-analysis': 'Saved analyses',
        'historical-analysis': 'Analysis history',
        'live-analysis': 'Live market analysis',
        'simulated-live-stream': 'Live simulation (replayed history)',
        'paper-trading': 'Paper trading (simulation)',
        'paper-performance': 'Performance and journal',
        'market-replay': 'Market replay',
        'source-status': 'Data sources',
      },
      details: {
        health: 'Shows whether the server and the database are reachable.',
        'screenshot-analysis':
          'Reads values off a chart image when set up. Without setup you can still upload; the result says it is not set up, which is not a market signal.',
        'screenshot-correction':
          'Confirm, correct or reject a value read from an image. The original reading is always kept.',
        'deterministic-analysis':
          'Analyses the price data you upload. The result is temporary and is not saved.',
        'market-data': 'You upload CSV files. The system never downloads market data by itself.',
        synthesis:
          'Adds an AI-written summary when set up. Without it the full deterministic analysis is still shown.',
        'persisted-analysis': 'Analyses cannot be saved yet.',
        'historical-analysis': 'Needs saved analyses first.',
        'live-analysis': 'No live market data source is connected.',
        'simulated-live-stream':
          'Plays stored history back as if it were live. Prices are not current.',
        'paper-trading':
          'Simulated positions only; real orders are never sent. Needs verified contract information.',
        'paper-performance':
          'Results of recorded paper positions. Values that cannot be calculated are shown with their reason, never as zero.',
        'market-replay': 'Step candle by candle through history you uploaded.',
        'source-status': 'Which data sources are connected and what has been verified.',
      },
    },

    finalAction: {
      kickerSystem: 'System status',
      kickerFinal: 'Final state',
      headline: { LONG: 'LONG', SHORT: 'SHORT', WAIT: 'WAIT', NO_TRADE: 'NO TRADE' },
      meaning: {
        LONG: 'Conditions support a trade on the long side.',
        SHORT: 'Conditions support a trade on the short side.',
        WAIT: 'A setup may be forming, but a confirmation is still pending. It has not been rejected.',
        NO_TRADE: 'A deterministic blocker makes a trade unsuitable. Waiting does not resolve it.',
      },
      statusHeadline: {
        NOT_CONFIGURED: 'OPTIONAL AI SUMMARY — SETUP REQUIRED',
        PROVIDER_FAILURE: 'SYNTHESIS SERVICE DID NOT RESPOND',
        INVALID_OUTPUT: 'SYNTHESIS RESULT NOT ACCEPTED',
        CONTEXT_TOO_LARGE: 'ANALYSIS CONTEXT TOO LARGE',
        CONTEXT_UNAVAILABLE: 'SYNTHESIS CONTEXT COULD NOT BE BUILT',
        ANALYSIS_UNAVAILABLE: 'NO ANALYSIS PRODUCED YET',
      },
      statusMeaning: {
        NOT_CONFIGURED:
          'The deterministic analysis is complete and shown on this page; an AI-written summary can be added once it is set up. This is a system status, not a market opinion.',
        PROVIDER_FAILURE: 'This is a system status. It says nothing about the market.',
        INVALID_OUTPUT: 'The model did not return a valid result; no trade decision was accepted.',
        CONTEXT_TOO_LARGE: 'The request exceeded the safe limit. This is a system status.',
        CONTEXT_UNAVAILABLE:
          'The context required for synthesis could not be assembled. The deterministic analysis is unaffected and shown on this page; this is a system status, not a market opinion.',
        ANALYSIS_UNAVAILABLE:
          'There is no deterministic analysis to show. This is not a market opinion.',
      },
      permitted: 'Permitted states:',
    },

    risk: {
      heading: 'Risk',
      outcome: {
        ALLOWED: 'Position size calculated',
        NOT_PERMITTED: 'RISK DOES NOT PERMIT',
        UNDETERMINED: 'Risk could not be determined',
        INVALID: 'Risk inputs are invalid',
      },
      meaning: {
        ALLOWED: 'The account and risk policy permit a position.',
        NOT_PERMITTED:
          'No position can be opened under these conditions. Waiting does not change this; it is a hard block.',
        UNDETERMINED:
          'Position sizing could not reach a result. This does not mean it is permitted - only that it is unknown.',
        INVALID: 'The inputs supplied for the risk calculation are inconsistent.',
      },
      whyUnavailable: 'Why it could not be calculated',
      testFixture:
        'Contract information is a test fixture: invented for the Research Demo, not an exchange specification. The figures below are computed from it and describe no real contract.',
      unverified:
        'Contract information is not verified, so calculations that depend on the multiplier are not performed.',
      assetClass: 'Asset class:',
      assetClassLabel: { FUTURES: 'Futures contract' },
      notVerified: '(not verified)',
      warnings: 'Suitability notes:',
      findings: {
        CONFLICTING_TIMEFRAMES: 'Timeframes conflict',
        CHAOTIC_REGIME: 'Chaotic market regime',
        HIGH_VOLATILITY: 'High volatility',
        MIDDLE_OF_RANGE: 'Price in the middle of the range',
        EXTENDED_MOVE: 'Move already extended',
        NO_CONFIRMATION: 'No confirmation',
        UNCLEAR_STRUCTURE: 'Unclear market structure',
        INSUFFICIENT_DATA: 'Not enough data',
        BAD_DATA: 'Data quality problem',
        POOR_RISK_REWARD: 'Poor risk/reward',
        RISK_NOT_PERMITTED: 'Risk does not permit',
        RISK_UNDETERMINED: 'Risk undetermined',
      },
    },

    fact: { exact: 'exact:' },

    quality: {
      heading: 'Setup quality',
      kind: 'heuristic score',
      caveatBefore: 'This is',
      caveatStrong: 'not a probability',
      caveatAfter:
        ". It does not express a chance of winning; it is a weighted assessment of the setup's measurable characteristics.",
      engineLabel: 'Engine label:',
      missing: (dash: string) =>
        `No score could be produced (${dash}). This does not mean the setup is poor.`,
    },

    scenarios: {
      heading: 'Scenarios',
      note: 'The three scenarios are independent; they are not shares of each other and their total has no meaning.',
      case: { BULL: 'Bullish scenario', BEAR: 'Bearish scenario', NEUTRAL: 'Neutral scenario' },
      state: {
        UNAVAILABLE: 'Could not be assessed',
        INACTIVE: 'Not active',
        FORMING: 'Forming',
        WAITING_FOR_CONFIRMATION: 'Waiting for confirmation',
        CONFIRMED: 'Confirmed',
        INVALIDATED: 'Invalidated',
      },
      scoreKind: 'heuristic score · not a probability',
      noScore: 'No directional quality score is produced for this scenario.',
      supporting: (count: number) => `Supporting (${count})`,
      opposing: (count: number) => `Opposing (${count})`,
      pending: 'Pending conditions',
      invalidations: 'Invalidated if',
      components: 'Score components',
      devils: "Devil's advocate",
      devilsAbsent:
        'AI synthesis did not run for this analysis, so there is no model-written counter-argument. The deterministic opposing evidence is listed in the scenarios above.',
      contradictions: (count: number) => `Contradictions (${count})`,
      contradictionType: {
        HIGHER_TIMEFRAME_CONFLICT: 'Higher timeframes disagree',
        SETUP_AGAINST_BIAS: 'Setup against the bias',
        LOWER_TIMEFRAME_REVERSAL: 'Lower-timeframe reversal',
        INTRA_TIMEFRAME_CONFLICT: 'Conflict within one timeframe',
        EVIDENCE_CONFLICT: 'Evidence on both sides',
      },
    },

    evidence: {
      heading: 'Evidence',
      note: 'Supporting and opposing evidence are listed separately; they do not cancel out and are never reduced to a single score.',
      empty: 'No evidence recorded on this side.',
    },

    technical: {
      heading: 'Technical indicators',
      timeframe: 'Indicator timeframe',
      note: 'Every value is calculated by the analysis engine; this screen only displays it.',
      proHint: 'The Pro view shows every indicator and its exact value.',
    },

    ladder: {
      heading: 'Timeframes',
      empty: 'No timeframe readings.',
      caption: 'Roles are read separately and never averaged. Disagreement is never hidden.',
      role: 'Role',
      timeframe: 'Timeframe',
      direction: 'Direction',
      status: 'Status',
    },

    why: {
      heading: 'Reasoning',
      note: "Every explanation is read from the result's own calculation breakdown; it does not change the result and produces no new value.",
      topic: {
        BULLISH_EVIDENCE: 'Why bullish?',
        BEARISH_EVIDENCE: 'Why bearish?',
        SETUP_QUALITY: 'Why this setup quality?',
        ENTRY_QUALITY: 'Why this entry quality?',
        SCENARIO_STATE: 'Why is the scenario in this state?',
        PENDING_CONFIRMATION: 'Why is it pending?',
        CONTRADICTION: 'Why is there a contradiction?',
        SUPPORT_ZONE: 'Why support?',
        RESISTANCE_ZONE: 'Why resistance?',
        POSITION_SIZE: 'Why this position size?',
        RISK_FINDING: 'Why a risk warning?',
        NO_TRADE_BLOCK: 'Why no trade?',
        SCORE_CHANGE: 'Why did the score change?',
      },
    },

    chart: {
      empty: 'There are no candles to draw for this timeframe.',
      title: (symbol: string, timeframe: string) => `${symbol} ${timeframe} candlestick chart`,
      description: (count: number, low: string, high: string) =>
        `${count} candles. Lowest ${low}, highest ${high}.`,
      zones: (count: number) => `${count} support/resistance zone(s).`,
      candles: (count: number) => `${count} candles`,
      range: (low: string, high: string) => `range ${low}–${high}`,
      window: (analysed: number, drawn: number, omitted: number) =>
        `${analysed} candles analysed; the latest ${drawn} are drawn (${omitted} candles are not drawn and not summarised)`,
      support: 'support',
      resistance: 'resistance',
      interact: (symbol: string, timeframe: string) =>
        `${symbol} ${timeframe} chart. Use the left and right arrow keys to move between candles, Home and End to jump to the first and last, and Escape to clear. Plus and minus zoom, Page Up and Page Down move the view, and 0 shows every candle.`,
      hint: 'Point at a candle, or select the chart and use the arrow keys, to see its values.',
      readout: {
        label: 'Selected candle',
        open: 'Open',
        high: 'High',
        low: 'Low',
        close: 'Close',
        volume: 'Volume',
        forming: 'still forming',
      },
      volumePane: 'Volume',
      controls: 'Chart view',
      zoomIn: 'Zoom in',
      zoomOut: 'Zoom out',
      panEarlier: 'Earlier candles',
      panLater: 'Later candles',
      reset: 'Show all',
      showing: (from: number, to: number, total: number) =>
        `Showing candles ${from}–${to} of ${total}`,
      indicators: 'Indicators',
      dragHint: 'Drag the chart to move through time.',
      levels: {
        entry: 'Your planned entry',
        stop: 'Your stop',
        target: 'Target',
        note: 'The lines are the entry and stop you entered. The analysis does not propose prices.',
      },
      markers: {
        entry: 'Entry fill',
        exit: 'Exit fill',
        legend: 'Fills of recorded positions',
      },
      rsiGuides: 'Guides at 30 and 70',
    },

    screenshots: {
      heading: 'Chart screenshots (optional)',
      setupTitle: 'Optional AI insights — setup required.',
      availableTitle: 'Optional AI insights.',
      setupBody:
        'AI screenshot reading is not set up here yet. You can still upload a chart; it will be marked as not set up, which says nothing about the market.',
      scopeStrong: 'These readings do not affect the analysis.',
      scopeBody:
        'The analysis is computed only from the OHLCV data you upload. No value read here enters the evidence, the risk or the synthesis.',
      moreShow: 'How cropping and zoom work',
      moreHide: 'Hide cropping and zoom details',
      cropNote:
        'If you crop, the cropped image is uploaded as a separate file; your original file is not changed and not sent. Below each image, the file that was read is named with the dimensions the server reported. Zoom is preview only and does not change the uploaded data. No value read from an image replaces calculated data.',
      slotAria: (code: string, role: string) => `${code} (${role}) screenshot`,
      previewAlt: (code: string) => `${code} preview`,
      remove: 'Remove',
      reanalyseFull: 'Re-analyse the full image',
      analyseCropped: 'Analyse the cropped image',
      analysedLabel: 'Analysed:',
      analysedCropped: (name: string, size: string) =>
        `cropped image (${name}, ${size}). The original file is unchanged and shown above.`,
      analysedOriginal: (size: string) => `the original image you uploaded (${size}).`,
      analysing: 'Analysing…',
      systemStatus: (message: string) => `System status: ${message}`,
      cropFailed: 'The image could not be cropped.',
      quality: (score: string) => `quality ${score}`,
      detected: (timeframe: string, agreement: string) =>
        `Detected timeframe: ${timeframe} · ${agreement}`,
      agreement: {
        AGREES: 'Matches the expected timeframe',
        MISMATCH: 'MISMATCH',
        UNDETECTED: 'Timeframe could not be read',
        UNSUPPORTED_TIMEFRAME: 'Unsupported timeframe',
      },
      unreadable: 'Unreadable fields:',
      noConfidence: 'no confidence reported',
      legibility: (value: string) => `legibility ${value}`,
      modelStatement: '(model statement)',
      legibilityTitle: "The model's legibility statement; not a market probability.",
      confirm: 'Confirm',
      correct: 'Correct',
      reject: 'Reject',
      correctValue: 'Correct value',
      submit: 'Submit',
      original: 'Original observation',
      origin: 'Observation source',
      yourValue: 'Your value',
      effectiveValue: 'Effective value',
      effectiveSource: 'Effective source',
      userRank: '— user confirmation: ranks above a screen reading, not above verified market data',
      noteLabel: 'Note',
      overridden: 'Your value was overridden by a more authoritative source.',
    },

    crop: {
      zoom: (value: string) => `Zoom (${value}×)`,
      zoomHint: 'display only; does not change the file',
      region: 'Crop region',
      regionHint: 'changes the analysed image: a new image is produced',
      left: 'Left %',
      top: 'Top %',
      width: 'Width %',
      height: 'Height %',
      reset: 'Back to full image',
      previewAlt: (slot: string) => `${slot} preview`,
    },
  },
};

/** The English messages; Turkish (`./tr/analysis.ts`) is typed against this. */
export type AnalysisMessages = (typeof analysis)['en'];
