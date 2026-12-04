import { z } from 'zod';
import { getJson } from './client';

/**
 * WP1. Which deployment this interface is talking to.
 *
 * The backend fixes the mode when the application is built; nothing the
 * browser sends can change it. `RESEARCH_DEMO` means every price, contract
 * specification and result is synthetic.
 */
export const deploymentResponseSchema = z.object({
  mode: z.enum(['NORMAL', 'RESEARCH_DEMO']),
  synthetic_data: z.boolean(),
  trust_policy: z.string(),
  synthetic_symbols: z.array(z.string()),
  disclosure: z.string().nullable(),
  limitations: z.array(z.string()),
  /** What this process actually composed. Absent -> treated as not available. */
  runtime: z
    .object({
      live_simulation: z.boolean(),
      shadow_mode: z.boolean(),
      vision: z.boolean(),
      synthesis: z.boolean(),
    })
    .optional(),
});

export type RuntimeCapabilities = NonNullable<DeploymentResponse['runtime']>;

export type DeploymentResponse = z.infer<typeof deploymentResponseSchema>;

export function fetchDeployment(): Promise<DeploymentResponse> {
  return getJson('/deployment', deploymentResponseSchema);
}

export const deploymentQueryKey = ['system', 'deployment'] as const;
