/**
 * TEST FIXTURES ONLY.
 *
 * Nothing in `src/` outside `src/test/` and `*.test.tsx` may import this file,
 * and an architecture test enforces that. These values exist so populated
 * dashboard states can be exercised; they must never reach a production render
 * path, because a UI showing invented analysis is a fake product runtime (§3).
 *
 * Every value is fixture data. No instrument here is real.
 */

import type {
  AnalysisReadModel,
  EvidenceItem,
  Finding,
  NumericFact,
  TimeframeReading,
} from '../domain/models';

export const FIXTURE_SYMBOL = 'TEST_FIXTURE_FUT';

export const calculatedRsi: NumericFact = {
  id: 'FACT-RSI-BIAS',
  label: 'RSI (trend)',
  // Deliberately the messy float-derived value Phase 7 documents, so display
  // formatting is tested against the real shape of backend data.
  raw: '24.658334322196957',
  unit: 'indicator',
  source: 'CALCULATED',
};

export const visionRsi: NumericFact = {
  id: 'VIS-RSI-1',
  label: 'RSI (from screenshot)',
  raw: '99',
  unit: 'indicator',
  source: 'VISION_READ',
};

export const allowedContracts: NumericFact = {
  id: 'FACT-ALLOWED_CONTRACTS',
  label: 'Allowed contracts',
  raw: '4',
  unit: 'contracts',
  source: 'CALCULATED',
};

/**
 * What Phase 3 sizing returns when the account cannot fund the position.
 *
 * A blocked risk state must not display a positive permitted-contract count.
 * The blocked fixture reused `allowedContracts` and rendered "RİSK İZİN
 * VERMİYOR" directly above "Allowed contracts: 4" - a flat contradiction
 * on screen, and a fixture that no real backend response could produce.
 */
export const noContracts: NumericFact = {
  id: 'FACT-ALLOWED_CONTRACTS',
  label: 'Allowed contracts',
  raw: '0',
  unit: 'contracts',
  source: 'CALCULATED',
};

export const riskAmount: NumericFact = {
  id: 'FACT-RISK_AMOUNT',
  label: 'Risk amount',
  raw: '1000.005',
  unit: 'currency',
  source: 'CALCULATED',
};

export const unverifiedTick: NumericFact = {
  id: 'FACT-TICK',
  label: 'Tick size',
  raw: '0.25',
  unit: 'price',
  source: 'UNVERIFIED',
};

export const blockingFinding: Finding = {
  id: 'SUIT-1',
  code: 'RISK_NOT_PERMITTED',
  severity: 'BLOCKING',
  detail: 'Sizing permits zero contracts.',
};

export const pendingFinding: Finding = {
  id: 'SUIT-2',
  code: 'NO_CONFIRMATION',
  severity: 'PENDING',
  detail: '5M confirmation has not arrived yet.',
};

export const ladder: readonly TimeframeReading[] = [
  {
    role: 'REGIME',
    timeframe: '1D',
    direction: 'BULLISH',
    confirmation: 'POINT_IN_TIME',
    summary: 'Bullish regime',
  },
  {
    role: 'BIAS',
    timeframe: '1H',
    direction: 'BULLISH',
    confirmation: 'CONFIRMED',
    summary: 'Bullish bias',
  },
  {
    role: 'SETUP',
    timeframe: '15M',
    direction: 'BULLISH',
    confirmation: 'CONFIRMED',
    summary: 'Setup valid',
  },
  {
    role: 'ENTRY',
    timeframe: '5M',
    direction: 'NEUTRAL',
    confirmation: 'FORMING',
    summary: 'Waiting for confirmation',
  },
];

export const evidence: readonly EvidenceItem[] = [
  {
    id: 'EV-BULL-8F2A1C9D0B',
    direction: 'BULLISH',
    strength: 'STRONG',
    category: 'TREND',
    reason: 'EMA alignment up',
    timeframe: '1H',
    confirmation: 'CONFIRMED',
    source: 'CALCULATED',
  },
  {
    id: 'EV-BEAR-4E7B22A105',
    direction: 'BEARISH',
    strength: 'WEAK',
    category: 'VOLUME',
    reason: 'Volume weakening',
    timeframe: '15M',
    confirmation: 'FORMING',
    source: 'CALCULATED',
  },
];

/** A clean setup awaiting its entry confirmation: the archetypal WAIT. */
export function waitingAnalysis(): AnalysisReadModel {
  return {
    context: {
      symbol: FIXTURE_SYMBOL,
      analysisAsOf: '2026-03-02T12:00:00+00:00',
      contextDigest: '7acfbbdd12e6ae1355aa',
    },
    finalAction: 'WAIT',
    systemStatus: null,
    allowedActions: ['WAIT', 'NO_TRADE'],
    setupQuality: { score: 72, outOf: 100, label: 'HEURISTIC SETUP QUALITY', isHeuristic: true },
    risk: {
      outcome: 'ALLOWED',
      detail: 'Up to four contracts are permitted.',
      facts: [allowedContracts, riskAmount],
      findings: [pendingFinding],
    },
    timeframes: ladder,
    evidence,
    findings: [pendingFinding],
    missing: ['15M volume data was not supplied'],
    facts: [calculatedRsi, visionRsi],
    dataQuality: 'PARTIAL',
  };
}

/** Risk refuses the position: the archetypal NO_TRADE. */
export function blockedAnalysis(): AnalysisReadModel {
  return {
    ...waitingAnalysis(),
    finalAction: 'NO_TRADE',
    allowedActions: ['NO_TRADE'],
    risk: {
      outcome: 'NOT_PERMITTED',
      detail: 'The account cannot fund this position.',
      facts: [noContracts],
      findings: [blockingFinding],
    },
    findings: [blockingFinding],
  };
}

/** Synthesis failed. There is no action at all. */
export function providerFailureAnalysis(): AnalysisReadModel {
  return {
    ...waitingAnalysis(),
    finalAction: null,
    systemStatus: 'PROVIDER_FAILURE',
    allowedActions: ['WAIT', 'NO_TRADE'],
  };
}
