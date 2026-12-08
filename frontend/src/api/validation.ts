import { z } from 'zod';
import { getJson } from './client';

/**
 * Strategy-validation transport (research workstream, Part 2). Read-only.
 *
 * Every function here is a GET. A validation is computed once by the backend,
 * through the same backtest engines, and published as an immutable document;
 * this module reads that document back and validates it, and nothing in it
 * creates, recomputes or edits one. The browser never decides a status, a
 * sample label or a threshold - each arrives in the document with its reason.
 *
 * Literal types pin what must not drift silently: the document version, the
 * fact that every section was computed on creation, the regime source and the
 * Shadow comparison mode. A response claiming otherwise fails to parse and is
 * never rendered.
 */

const metric = z.object({
  status: z.enum(['AVAILABLE', 'UNAVAILABLE', 'PARTIAL_COVERAGE', 'NOT_IMPLEMENTED']),
  value: z.string().nullable(),
  basis: z.string().nullable(),
  sample_size: z.number().int(),
  reason: z.string().nullable(),
});
export type MetricDto = z.infer<typeof metric>;

const interval = z.object({
  method: z.string(),
  assumption: z.string(),
  lower: z.string().nullable(),
  upper: z.string().nullable(),
  reason: z.string().nullable(),
  caveats: z.array(z.string()),
});
export type IntervalDto = z.infer<typeof interval>;

const sufficiency = z.enum(['INSUFFICIENT_SAMPLE', 'LIMITED', 'ADEQUATE']);
export type Sufficiency = z.infer<typeof sufficiency>;

const segment = z.object({
  basis: z.string(),
  basis_reason: z.string(),
  trade_count: z.number().int(),
  wins: z.number().int(),
  losses: z.number().int(),
  breakevens: z.number().int(),
  sufficiency,
  total_result: metric,
  win_rate: metric,
  expectancy: metric,
  profit_factor: metric,
  drawdown: z.object({
    max_drawdown: metric,
    longest_underwater_trades: z.number().int(),
  }),
  streaks: z.object({ max_loss_streak: z.number().int(), max_win_streak: z.number().int() }),
  win_rate_interval: interval,
  expectancy_interval: interval,
  not_computed: z.array(z.tuple([z.string(), metric])),
});
export type SegmentDto = z.infer<typeof segment>;

const window = z.object({ start: z.string(), end: z.string() });

const regimeReport = z.object({
  slices: z.array(
    z.object({
      regime: z.string(),
      metrics: segment,
      trade_share: z.string().nullable(),
      result_share: z.string().nullable(),
      sufficient: z.boolean(),
    }),
  ),
  total_trades: z.number().int(),
  tagged_trades: z.number().int(),
  concentrated_in: z.string().nullable(),
  concentration_evaluated: z.boolean(),
});
export type RegimeReportDto = z.infer<typeof regimeReport>;

const distribution = z.object({
  p05: z.string(),
  p25: z.string(),
  p50: z.string(),
  p75: z.string(),
  p95: z.string(),
  adverse_extreme: z.string(),
  mean: z.string(),
});
export type DistributionDto = z.infer<typeof distribution>;

const tally = z.object({
  source: z.enum(['BACKTEST', 'SHADOW']),
  boundaries: z.number().int(),
  no_signal: z.number().int(),
  wait: z.number().int(),
  entry_proposals: z.number().int(),
  exit_requests: z.number().int(),
  unavailable: z.number().int(),
  long_proposals: z.number().int(),
  short_proposals: z.number().int(),
  regimes: z.array(z.tuple([z.string(), z.number().int()])),
  level_touches: z.array(z.tuple([z.string(), z.number().int()])),
  gaps: z.number().int(),
});
export type TallyDto = z.infer<typeof tally>;

const dimension = z.enum([
  'PERFORMANCE',
  'RISK',
  'GENERALIZATION',
  'ROBUSTNESS',
  'COST_SENSITIVITY',
  'REGIME_STABILITY',
  'SAMPLE_QUALITY',
]);
export type Dimension = z.infer<typeof dimension>;

const dimensionStatus = z.enum(['STRONG', 'ACCEPTABLE', 'WEAK', 'INSUFFICIENT_EVIDENCE']);
export type DimensionStatus = z.infer<typeof dimensionStatus>;

const pair = z.tuple([z.string(), z.string()]);

export const documentSchema = z.object({
  document_version: z.literal('validation-document/v1'),
  provenance: z.object({
    dataset_id: z.string(),
    dataset_provenance: z.string(),
    symbol: z.string(),
    driver: z.string(),
    data_start: z.string(),
    data_end: z.string(),
    strategy_id: z.string(),
    strategy_version: z.string(),
    strategy_parameters: z.record(z.string(), z.string()),
    simulation: z.record(z.string(), z.string()),
    risk: z.record(z.string(), z.string()),
    plan: z.object({
      development: window,
      validation: window.nullable(),
      holdout: window,
    }),
    run_fingerprints: z.record(z.string(), z.string()),
    run_ids: z.record(z.string(), z.string()),
    financial_metadata: z.record(z.string(), z.string()),
    evaluated_at: z.string(),
    runner_version: z.string(),
    rules_version: z.string(),
  }),
  in_sample: segment,
  out_of_sample: segment,
  validation: segment.nullable(),
  straddling: z.number().int(),
  walk_forward: z
    .object({
      windows: z.array(
        z.object({
          window: z.object({ index: z.number().int(), development: window, evaluation: window }),
          development: segment,
          evaluation: segment,
          excluded: z.number().int(),
        }),
      ),
      positive: z.number().int(),
      non_positive: z.number().int(),
      insufficient: z.number().int(),
      worst_window: z.number().int().nullable(),
      pooled_evaluation: segment,
    })
    .nullable(),
  shadow: z
    .object({
      available: z.boolean(),
      reasons: z.array(z.string()),
      comparison: z
        .object({
          backtest: tally,
          shadow: tally,
          proposal_rate: z.tuple([z.string().nullable(), z.string().nullable()]),
          long_share: z.tuple([z.string().nullable(), z.string().nullable()]),
          shadow_unavailable_rate: z.string().nullable(),
          realized_result: z.string(),
        })
        .nullable(),
    })
    .nullable(),
  regimes: regimeReport,
  development_regimes: regimeReport,
  decision_regimes: z.array(
    z.object({
      run_id: z.string(),
      decision_sequence: z.number().int(),
      position_id: z.string(),
      decided_at: z.string(),
      timeframe: z.string(),
      regime: z.string().nullable(),
      reason: z.string(),
      inputs_through: z.string().nullable(),
      candle_count: z.number().int(),
      rules: z.string(),
    }),
  ),
  regime_timeframe: z.string().nullable(),
  regime_unavailable: z.string().nullable(),
  monte_carlo: z
    .object({
      config: z.object({
        seed: z.number().int(),
        simulations: z.number().int(),
        method: z.enum(['RESHUFFLE', 'BOOTSTRAP']),
      }),
      trade_count: z.number().int(),
      sufficiency: z.string(),
      observed_max_drawdown: z.string().nullable(),
      observed_max_loss_streak: z.number().int().nullable(),
      observed_terminal: z.string().nullable(),
      max_drawdown: distribution.nullable(),
      max_loss_streak: distribution.nullable(),
      terminal: distribution.nullable(),
      terminal_invariant: z.boolean(),
      drawdown_at_or_below_observed: z.string().nullable(),
      reason: z.string().nullable(),
      statement: z.string(),
    })
    .nullable(),
  sample_rules: z.object({
    policy: z.string(),
    minimum_trades: z.number().int(),
    adequate_trades: z.number().int(),
    minimum_group_trades: z.number().int(),
  }),
  concentration: z.array(
    z.object({
      top: z.number().int(),
      winners_share: metric,
      total_without: metric,
      sign_changes: z.boolean().nullable(),
    }),
  ),
  costs: z
    .object({
      baseline: z.object({
        name: z.string(),
        assumptions: z.record(z.string(), z.string()),
        metrics: segment,
      }),
      scenarios: z.array(
        z.object({
          name: z.string(),
          assumptions: z.record(z.string(), z.string()),
          metrics: segment,
        }),
      ),
      expectancy_change: z.array(z.tuple([z.string(), metric])),
      survives: z.array(z.tuple([z.string(), z.boolean().nullable()])),
    })
    .nullable(),
  parameters: z
    .object({
      rows: z.array(
        z.object({
          row: z.object({
            parameter: z.string().nullable(),
            role: z.enum(['BASE', 'LOWER', 'UPPER']),
            value: z.string().nullable(),
            sample: z.object({ trade_count: z.number().int(), sealed_from: z.string() }),
          }),
          metrics: segment,
          sign_flip: z.boolean().nullable(),
          relative_change: z.string().nullable(),
        }),
      ),
      any_sign_flip: z.boolean().nullable(),
      largest_relative_change: z.string().nullable(),
    })
    .nullable(),
  scorecard: z.object({
    dimensions: z.array(
      z.object({
        dimension,
        status: dimensionStatus,
        reasons: z.array(z.string()),
        rule: z.string(),
        thresholds: z.array(pair),
        evidence: z.array(pair),
        missing: z.array(z.string()),
      }),
    ),
    statement: z.string(),
  }),
});
export type ValidationDocumentDto = z.infer<typeof documentSchema>;

const summary = z.object({
  validation_id: z.string(),
  key: z.string(),
  dataset_id: z.string(),
  symbol: z.string(),
  strategy_id: z.string(),
  strategy_version: z.string(),
  holdout_trades: z.number().int(),
  created_at: z.string(),
});
export type ValidationSummaryDto = z.infer<typeof summary>;

export const detailSchema = z.object({
  summary,
  document: documentSchema,
  computed: z.literal('PUBLISHED_ON_CREATION'),
});
export type ValidationDetailDto = z.infer<typeof detailSchema>;

export const listSchema = z.object({
  items: z.array(summary),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
});
export type ValidationListDto = z.infer<typeof listSchema>;

export const capabilitySchema = z.object({
  available: z.boolean(),
  refusal_code: z.string().nullable(),
  reason: z.string(),
  regime_source: z.literal('ANALYSIS_ORCHESTRATOR_AT_DECISION'),
  default_regime_timeframe: z.string(),
  shadow_comparison: z.literal('PERSISTED_JOURNAL_IF_COMPATIBLE'),
  max_runs: z.number().int(),
  max_parameters: z.number().int(),
  max_cost_scenarios: z.number().int(),
  max_walk_forward_windows: z.number().int(),
  monte_carlo_simulations: z.tuple([z.number().int(), z.number().int()]),
  sample_policy: z.object({
    policy: z.string(),
    minimum_trades: z.number().int(),
    adequate_trades: z.number().int(),
    minimum_group_trades: z.number().int(),
    statement: z.string(),
  }),
  scorecard_statement: z.string(),
  monte_carlo_statement: z.string(),
});
export type ValidationCapabilityDto = z.infer<typeof capabilitySchema>;

/** Matches the backend path pattern, so a hostile value never becomes a URL. */
export const VALIDATION_ID_PATTERN = /^VR-[0-9a-f]{16}$/;

export const VALIDATION_PAGE_SIZE = 20;

function withSignal(signal?: AbortSignal): RequestInit | undefined {
  return signal ? { signal } : undefined;
}

export function getValidationCapability(signal?: AbortSignal): Promise<ValidationCapabilityDto> {
  return getJson('/validation/capability', capabilitySchema, withSignal(signal));
}

export function listValidations(offset: number, signal?: AbortSignal): Promise<ValidationListDto> {
  return getJson(
    `/validation/runs?offset=${offset}&limit=${VALIDATION_PAGE_SIZE}`,
    listSchema,
    withSignal(signal),
  );
}

export function getValidation(id: string, signal?: AbortSignal): Promise<ValidationDetailDto> {
  if (!VALIDATION_ID_PATTERN.test(id)) {
    return Promise.reject(new Error('Invalid validation identifier.'));
  }
  return getJson(`/validation/runs/${id}`, detailSchema, withSignal(signal));
}
