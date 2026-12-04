import { createContext, useContext } from 'react';
import type { DeploymentResponse } from '../api/deployment';

/** WP1. What the composition root says this deployment is. */
export type DeploymentState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'normal'; readonly info?: DeploymentResponse }
  | { readonly kind: 'demo'; readonly info: DeploymentResponse }
  | { readonly kind: 'unknown' };

/**
 * Outside a provider (a screen rendered on its own in a unit test) the state
 * is `normal`. The application shell always provides the real answer.
 */
export const DeploymentContext = createContext<DeploymentState>({ kind: 'normal' });

export function useDeployment(): DeploymentState {
  return useContext(DeploymentContext);
}

/** The runtime flags, when the deployment answer carried them. */
export function runtimeOf(state: DeploymentState) {
  return state.kind === 'demo' || state.kind === 'normal' ? state.info?.runtime : undefined;
}
