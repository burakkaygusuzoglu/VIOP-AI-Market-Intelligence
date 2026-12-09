import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { deploymentQueryKey, fetchDeployment } from '../api/deployment';
import { DeploymentContext, useDeployment, type DeploymentState } from './deploymentContext';
import { useT } from '../i18n';
import { ServerText } from './ServerText';
import './ResearchDemo.css';

/**
 * WP1 - the Research Demo disclosure.
 *
 * The isolated Research Demo runs the real engines on synthetic candles and
 * TEST_FIXTURE contract metadata. These components make that impossible to
 * miss:
 *
 * - `ResearchDemoBanner`: on every screen, above everything else, with no
 *   control that hides it.
 * - `SyntheticDemoBadge`: beside every risk, paper, performance, backtest and
 *   validation result.
 *
 * In the normal application both render nothing. If the mode cannot be
 * confirmed, the banner says so instead of assuming the normal application.
 */

export function DeploymentProvider({ children }: { children: ReactNode }) {
  const query = useQuery({
    queryKey: deploymentQueryKey,
    queryFn: fetchDeployment,
    staleTime: Infinity,
  });
  const state: DeploymentState = query.isPending
    ? { kind: 'loading' }
    : query.isError
      ? { kind: 'unknown' }
      : query.data.mode === 'RESEARCH_DEMO'
        ? { kind: 'demo', info: query.data }
        : { kind: 'normal', info: query.data };
  return <DeploymentContext.Provider value={state}>{children}</DeploymentContext.Provider>;
}

export function ResearchDemoBanner() {
  const state = useDeployment();
  const t = useT().shell.demo;
  if (state.kind === 'unknown') {
    return (
      <div className="research-demo-banner research-demo-banner--unknown" role="note">
        <strong>{t.unknownTitle}</strong> {t.unknownBody}
      </div>
    );
  }
  if (state.kind !== 'demo') return null;
  return (
    <section
      className="research-demo-banner"
      role="region"
      aria-label={t.region}
      data-testid="research-demo-banner"
    >
      <p className="research-demo-banner__title">
        <span className="research-demo-banner__tag">{t.tag}</span> — {t.title}
      </p>
      <details className="research-demo-banner__details">
        <summary>{t.details}</summary>
        <DemoDisclosureText
          disclosure={state.info.disclosure}
          limitations={state.info.limitations}
        />
        <p>
          {t.instruments(state.info.synthetic_symbols.join(', '))} ·{' '}
          {t.trustPolicy(state.info.trust_policy)}
        </p>
      </details>
    </section>
  );
}

export function SyntheticDemoBadge() {
  const state = useDeployment();
  const t = useT().shell.demo;
  // A result must never look like a normal, verified one just because the
  // deployment answer failed or was malformed: mark it as unconfirmed instead.
  if (state.kind === 'unknown') {
    return (
      <span
        className="synthetic-demo-badge synthetic-demo-badge--unknown"
        title={t.unconfirmedTitle}
      >
        {t.unconfirmed}
      </span>
    );
  }
  if (state.kind !== 'demo') return null;
  return (
    <span className="synthetic-demo-badge" title={t.badgeTitle}>
      {t.badge}
    </span>
  );
}

/** The compact, always-visible disclosure inside the sticky navigation. */
export function ResearchDemoNavTag() {
  const state = useDeployment();
  const t = useT().shell.demo;
  if (state.kind === 'unknown') {
    return (
      <span
        className="research-demo-navtag synthetic-demo-badge--unknown"
        data-testid="research-demo-navtag"
      >
        {t.unconfirmed}
      </span>
    );
  }
  if (state.kind !== 'demo') return null;
  return (
    <span className="research-demo-navtag" data-testid="research-demo-navtag">
      {t.navTag}
    </span>
  );
}

function DemoDisclosureText({
  disclosure,
  limitations,
}: {
  disclosure: string | null;
  limitations: readonly string[];
}) {
  return (
    <>
      {disclosure ? <ServerText as="p" text={disclosure} /> : null}
      <ul>
        {limitations.map((item) => (
          <ServerText as="li" key={item} text={item} />
        ))}
      </ul>
    </>
  );
}
