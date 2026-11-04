import {
  capabilitySchema,
  detailSchema,
  listSchema,
  type ValidationCapabilityDto,
  type ValidationDetailDto,
  type ValidationListDto,
} from '../api/validation';

/**
 * Strategy-validation payloads for frontend tests. Every amount is
 * TEST_FIXTURE data, shaped like a document the backend actually published
 * (17 development and 12 holdout trades over the disclosed fixture contract),
 * and every builder parses through the real schema so a stub that drifts from
 * the backend fails here first.
 */

export const VALIDATION_ID = 'VR-0123456789abcdef';

function metric(value: string | null, reason: string | null = null, sample = 12) {
  return {
    status: value === null ? 'UNAVAILABLE' : 'AVAILABLE',
    value,
    basis: 'REALIZED_GROSS',
    sample_size: sample,
    coverage: null,
    reason,
    numerator: null,
    denominator: null,
  };
}

function interval(reason: string) {
  return {
    method: 'normal-approximation',
    assumption: 'independent, identically distributed trades',
    lower: null,
    upper: null,
    reason,
    caveats: [],
  };
}

export function segment(
  trades: number,
  expectancy: string | null,
  sufficiency = 'INSUFFICIENT_SAMPLE',
) {
  return {
    basis: 'REALIZED_GROSS',
    basis_reason: 'fees were not modelled',
    trade_count: trades,
    wins: trades,
    losses: 0,
    breakevens: 0,
    sufficiency,
    total_result: metric(trades === 0 ? null : '360.00', 'no completed trades', trades),
    win_rate: metric(trades === 0 ? null : '100.0000', 'no completed trades', trades),
    expectancy: metric(expectancy, 'no completed trades', trades),
    profit_factor: metric(null, 'no losing trade', trades),
    drawdown: { max_drawdown: metric('0', null, trades), longest_underwater_trades: 0 },
    streaks: { max_loss_streak: 0, max_win_streak: trades },
    win_rate_interval: interval('fewer than 30 completed trades'),
    expectancy_interval: interval('fewer than 30 completed trades'),
    not_computed: [['sharpe', metric(null, 'no capital base or return series', 0)]],
  };
}

function regimeReport(tagged: number) {
  return {
    slices: [
      {
        regime: 'RANGE',
        metrics: segment(tagged, '30.0000'),
        trade_share: '100.0000',
        result_share: '100.0000',
        sufficient: false,
      },
    ],
    total_trades: tagged,
    tagged_trades: tagged,
    concentrated_in: null,
    concentration_evaluated: false,
  };
}

function dimension(name: string, status: string, reason: string, missing: string[] = []) {
  return {
    dimension: name,
    status,
    reasons: [reason],
    rule: `Rule text for ${name}.`,
    thresholds: [['minimum_trades', '30']],
    evidence: [['holdout_trades', '12']],
    missing,
  };
}

const window = (start: string, end: string) => ({ start, end });

export function documentPayload(overrides: Record<string, unknown> = {}) {
  return {
    document_version: 'validation-document/v1',
    provenance: {
      dataset_id: 'RD-e01153f7da3bce30f3945b7980e8ea9f',
      dataset_provenance: 'USER_SUPPLIED_STORED_HISTORICAL_DATASET',
      symbol: 'TEST_FIXTURE_FUT',
      driver: '5M',
      data_start: '2026-03-02T11:30:00+00:00',
      data_end: '2026-03-07T04:50:00+00:00',
      strategy_id: 'ema-crossover-atr',
      strategy_version: '1.0.0',
      strategy_parameters: { fast_period: '9', slow_period: '20' },
      simulation: { slippage_mode: 'ZERO', fee_mode: 'NOT_MODELLED' },
      risk: { mode: 'FIXED', fixed_risk: '5000' },
      plan: {
        development: window('2026-03-02T11:30:00+00:00', '2026-03-04T19:20:00+00:00'),
        validation: null,
        holdout: window('2026-03-05T12:00:00+00:00', '2026-03-07T04:50:00+00:00'),
      },
      walk_forward: null,
      run_fingerprints: { DEV: 'BC-48100a2538eece27a1d8a5fdc8dddbc5' },
      run_ids: { DEV: 'BR-9a5777f9c74f9770c5675d15' },
      financial_metadata: {
        multiplier_status: 'TEST_FIXTURE',
        tick_size_status: 'TEST_FIXTURE',
      },
      evaluated_at: '2026-06-01T00:00:00+00:00',
      runner_version: 'backtest-runner/v1',
      rules_version: 'strategy-validation/v1',
    },
    in_sample: segment(17, '30.0000'),
    out_of_sample: segment(12, '30.0000'),
    validation: null,
    straddling: 1,
    walk_forward: null,
    shadow: null,
    regimes: regimeReport(12),
    development_regimes: regimeReport(17),
    decision_regimes: [
      {
        run_id: 'BR-9a5777f9c74f9770c5675d15',
        decision_sequence: 23,
        position_id: 'BP-3f8215ce699900ae04a99096',
        decided_at: '2026-03-02T13:20:00+00:00',
        timeframe: '1H',
        regime: 'UNCERTAIN',
        reason: 'classified from 4 confirmed 1H candles',
        inputs_through: '2026-03-02T13:00:00+00:00',
        candle_count: 4,
        dataset_id: 'RD-e01153f7da3bce30f3945b7980e8ea9f',
        rules: 'regime-at-decision/v1',
      },
    ],
    regime_timeframe: '1H',
    regime_unavailable: null,
    monte_carlo: null,
    sample_rules: {
      policy: 'RESEARCH_POLICY_DEFAULTS',
      minimum_trades: 30,
      adequate_trades: 100,
      minimum_group_trades: 20,
    },
    concentration: [
      {
        top: 1,
        winners_share: metric('5.8824'),
        total_without: metric('480.00'),
        sign_changes: false,
      },
    ],
    costs: null,
    parameters: null,
    scorecard: {
      dimensions: [
        dimension(
          'PERFORMANCE',
          'INSUFFICIENT_EVIDENCE',
          'the holdout sample is insufficient to read an expectancy',
          ['sufficient_holdout_sample'],
        ),
        dimension(
          'RISK',
          'INSUFFICIENT_EVIDENCE',
          'the holdout sample is insufficient to read risk',
        ),
        dimension('GENERALIZATION', 'WEAK', 'development expectancy 30 > 0 but holdout -2 is not'),
        dimension(
          'ROBUSTNESS',
          'INSUFFICIENT_EVIDENCE',
          'the development sample is insufficient (17 completed trades, INSUFFICIENT_SAMPLE)',
          ['sufficient_development_sample'],
        ),
        dimension('COST_SENSITIVITY', 'INSUFFICIENT_EVIDENCE', 'no cost scenario was stated', [
          'cost_scenarios',
        ]),
        dimension(
          'REGIME_STABILITY',
          'INSUFFICIENT_EVIDENCE',
          '0 regime(s) with a sufficient sample',
        ),
        dimension('SAMPLE_QUALITY', 'INSUFFICIENT_EVIDENCE', '12 completed holdout trades'),
      ],
      rules: {
        wf_minimum_windows: 3,
        wf_strong_share: '0.75',
        wf_acceptable_share: '0.5',
        recovery_strong: '3',
        recovery_acceptable: '1',
        parameter_tolerance: '0.5',
        concentration_top: 5,
      },
      statement:
        'A status describes research evidence about a historical simulation. It is not a forecast, not a claim of profitability, and not a permission to trade.',
    },
    ...overrides,
  };
}

export const SHADOW_COMPARED = {
  available: true,
  reasons: [],
  comparison: {
    backtest: tally('BACKTEST', 101, 2, []),
    shadow: tally('SHADOW', 2, 2, [['OBSERVED:TARGET_LEVEL_TOUCHED', 1]]),
    proposal_rate: ['1.9802', '100.0000'],
    long_share: ['50.0000', '100.0000'],
    shadow_unavailable_rate: '0.0000',
    realized_result:
      'Shadow records level touches, not fills: no order existed, no position was held and the intrabar path is unknown. A realized result cannot be compared.',
  },
};

function tally(source: string, boundaries: number, proposals: number, touches: [string, number][]) {
  return {
    source,
    boundaries,
    no_signal: boundaries - proposals,
    wait: 0,
    entry_proposals: proposals,
    exit_requests: 0,
    unavailable: 0,
    long_proposals: proposals,
    short_proposals: 0,
    regimes: [],
    level_touches: touches,
    gaps: 0,
  };
}

export const MONTE_CARLO_SMALL = {
  config: { seed: 42, simulations: 500, method: 'RESHUFFLE' },
  trade_count: 12,
  sufficiency: 'INSUFFICIENT_SAMPLE',
  observed_max_drawdown: '0',
  observed_max_loss_streak: 0,
  observed_terminal: '360.00',
  max_drawdown: {
    p05: '0',
    p25: '0',
    p50: '0',
    p75: '0',
    p95: '0',
    adverse_extreme: '0',
    mean: '0',
  },
  max_loss_streak: {
    p05: '0',
    p25: '0',
    p50: '0',
    p75: '0',
    p95: '0',
    adverse_extreme: '0',
    mean: '0',
  },
  terminal: null,
  terminal_invariant: true,
  drawdown_at_or_below_observed: '1.0000',
  reason: null,
  statement:
    'Sequence-risk diagnostic built only from these completed trades. It assumes the trades are exchangeable, which real markets often violate.',
};

export function detail(overrides: Record<string, unknown> = {}): ValidationDetailDto {
  return detailSchema.parse(detailPayload(overrides));
}

export function detailPayload(overrides: Record<string, unknown> = {}) {
  return {
    summary: {
      validation_id: VALIDATION_ID,
      key: 'fixture-validation-0001',
      dataset_id: 'RD-e01153f7da3bce30f3945b7980e8ea9f',
      symbol: 'TEST_FIXTURE_FUT',
      strategy_id: 'ema-crossover-atr',
      strategy_version: '1.0.0',
      holdout_trades: 12,
      created_at: '2026-06-01T00:00:00+00:00',
    },
    document: documentPayload(overrides),
    computed: 'PUBLISHED_ON_CREATION',
  };
}

export function list(count: number): ValidationListDto {
  return listSchema.parse({
    items: count === 0 ? [] : [detailPayload().summary],
    total: count,
    offset: 0,
    limit: 20,
  });
}

export function capability(available: boolean): ValidationCapabilityDto {
  return capabilitySchema.parse({
    available,
    refusal_code: available ? null : 'PRODUCT_METADATA_UNAVAILABLE',
    reason: available
      ? 'Verified contract metadata is composed.'
      : 'No verified contract metadata.',
    regime_source: 'ANALYSIS_ORCHESTRATOR_AT_DECISION',
    default_regime_timeframe: '1D',
    shadow_comparison: 'PERSISTED_JOURNAL_IF_COMPATIBLE',
    max_runs: 64,
    max_parameters: 4,
    max_cost_scenarios: 4,
    max_walk_forward_windows: 60,
    monte_carlo_simulations: [100, 10000],
    sample_policy: {
      policy: 'RESEARCH_POLICY_DEFAULTS',
      minimum_trades: 30,
      adequate_trades: 100,
      minimum_group_trades: 20,
      statement: 'Research-policy thresholds of this workstream.',
    },
    scorecard_statement: 'A status describes research evidence about a historical simulation.',
    monte_carlo_statement: 'Sequence-risk diagnostic.',
  });
}
