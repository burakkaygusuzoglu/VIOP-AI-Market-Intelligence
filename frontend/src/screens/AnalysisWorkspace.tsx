import { useEffect, useRef, useState } from 'react';
import { CandlestickChart } from '../components/CandlestickChart';
import { EvidencePanel } from '../components/EvidencePanel';
import { FinalActionCard } from '../components/FinalActionCard';
import { Narrative, ScenarioPanel } from '../components/ScenarioPanel';
import { RiskSummaryCard } from '../components/RiskSummaryCard';
import { ServerText, ServerTranslations } from '../components/ServerText';
import { TechnicalPanel } from '../components/TechnicalPanel';
import { TimeframeLadder } from '../components/TimeframeLadder';
import { WhyPanel } from '../components/WhyPanel';
import { plannedChartLevels, type PlannedLevels } from '../domain/chartLevels';
import type { AnalysisReadModel } from '../domain/models';
import { formatTimestamp } from '../format/display';
import { useT } from '../i18n';
import './AnalysisWorkspace.css';

/**
 * The professional workspace (§23).
 *
 * Layout is centre-chart / right-intelligence / bottom-risk on a workstation,
 * and a single ordered column on anything narrower. The order when it stacks
 * is not the desktop order read top-to-bottom: **the final state and the risk
 * blocker come first**, because on a phone the thing a user must not scroll
 * past is the thing that could cost them money.
 *
 * Everything here is projection. No component in this tree computes a
 * financial value; the chart converts prices to pixel coordinates and nothing
 * else does arithmetic at all.
 */

export type ExperienceMode = 'BEGINNER' | 'PRO';
export type { PlannedLevels };

export interface AnalysisWorkspaceProps {
  readonly analysis: AnalysisReadModel;
  readonly planned?: PlannedLevels;
  readonly mode: ExperienceMode;
  readonly onBack: () => void;
}

export function AnalysisWorkspace({ analysis, planned, mode, onBack }: AnalysisWorkspaceProps) {
  const t = useT();
  const w = t.analysis.workspace;
  const qualityLabels: Readonly<Record<string, string>> = t.analysis.dataQuality;
  const withIssues = analysis.timeframes.filter(
    (item) => (item.issues?.length ?? 0) > 0 || (item.omittedIssueCount ?? 0) > 0,
  );
  const isPro = mode === 'PRO';
  const chart = analysis.chart ?? [];
  const [timeframe, setTimeframe] = useState(() => chart[0]?.timeframe ?? '');
  const series = chart.find((item) => item.timeframe === timeframe) ?? chart[0] ?? null;

  /* Focus lands on the result, not on nothing (§12).
   *
   * Measured in a real browser: after submitting the form, `document.activeElement`
   * was `<body>`. The submit button had been unmounted with the form it lived in,
   * so the browser reset focus to the document - and the next Tab restarted from
   * the top of the page, with no announcement that an analysis had arrived.
   *
   * Focusing the heading moves the reading position to the new content and names
   * it. `tabIndex={-1}` makes it programmatically focusable without adding a stop
   * to the tab order, and the effect re-runs per analysis so a second run
   * announces itself too. */
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [analysis]);

  return (
    /* Server sentences in this response carry their own Turkish renderings;
       every <ServerText> below looks them up here first. */
    <ServerTranslations table={analysis.serverTranslations}>
      <div className="workspace">
        <header className="workspace__header">
          <div>
            <h2 className="workspace__symbol" ref={heading} tabIndex={-1} data-i18n-exempt>
              {analysis.context.symbol}
            </h2>
            <p className="workspace__as-of">
              {w.asOf(formatTimestamp(analysis.context.analysisAsOf))}
            </p>
          </div>
          <div className="workspace__header-actions">
            {/* An ephemeral analysis cannot survive a refresh, so the page never
              implies it can: there is no shareable URL for this result and the
              caveat is stated rather than left to be discovered (§35). */}
            <p className="workspace__ephemeral">{w.ephemeral}</p>
            <button type="button" onClick={onBack}>
              {w.newAnalysis}
            </button>
          </div>
        </header>

        {/* Safety first, in both layouts. */}
        <div className="workspace__primary">
          <FinalActionCard
            action={analysis.finalAction}
            systemStatus={analysis.systemStatus}
            allowedActions={analysis.allowedActions}
            {...(analysis.synthesis && analysis.synthesis.status !== 'SUCCESS'
              ? { detail: analysis.synthesis.detail }
              : {})}
          />
          <RiskSummaryCard risk={analysis.risk} showRaw={isPro} />
        </div>

        {analysis.synthesis?.status === 'SUCCESS' && analysis.synthesis.summary.length > 0 && (
          <section className="workspace__summary" aria-labelledby="summary-heading">
            <h3 className="workspace__heading" id="summary-heading">
              {w.summary}
            </h3>
            <Narrative segments={analysis.synthesis.summary} />
          </section>
        )}

        <div className="workspace__main">
          <section className="workspace__chart" aria-labelledby="chart-heading">
            <div className="workspace__chart-header">
              <h3 className="workspace__heading" id="chart-heading">
                {w.chart}
              </h3>
              {chart.length > 1 && (
                <div className="workspace__timeframes" role="group" aria-label={w.chartTimeframe}>
                  {chart.map((item) => (
                    <button
                      key={item.timeframe}
                      type="button"
                      className="workspace__timeframe"
                      aria-pressed={item.timeframe === series?.timeframe}
                      onClick={() => setTimeframe(item.timeframe)}
                    >
                      {item.timeframe}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <CandlestickChart
              series={series}
              symbol={analysis.context.symbol}
              levels={plannedChartLevels(planned, analysis.risk.outcome, t.analysis.chart.levels)}
              levelsNote={t.analysis.chart.levels.note}
            />
          </section>

          <aside className="workspace__intelligence" aria-label={w.panel}>
            <TimeframeLadder readings={analysis.timeframes} />

            {/* The headline-facts block that used to sit here showed one RSI
              per timeframe. The technical panel below now shows that and every
              other Phase 1 reading, per timeframe, so keeping both printed the
              same number twice in Pro mode. */}
            {analysis.missing.length > 0 && (
              <section className="workspace__missing" aria-labelledby="missing-heading">
                <h3 className="workspace__heading" id="missing-heading">
                  {w.missing}
                </h3>
                {/* Shown in both modes. Missing information is why an answer is
                  incomplete, not an advanced detail (§15). */}
                <ul className="workspace__missing-list">
                  {analysis.missing.map((item) => (
                    <ServerText key={item} as="li" text={item} />
                  ))}
                </ul>
              </section>
            )}

            {/* Why a timeframe is degraded or unusable, per timeframe. The
              code is named in words; the server's own sentence follows. */}
            {withIssues.length > 0 && (
              <section className="workspace__missing" aria-labelledby="quality-notes-heading">
                <h3 className="workspace__heading" id="quality-notes-heading">
                  {w.dataQuality}
                </h3>
                <ul className="workspace__missing-list">
                  {withIssues.flatMap((item) => [
                    ...(item.issues ?? []).map((issue, index) => (
                      <li key={`${item.timeframe}-${issue.code}-${index}`}>
                        <strong>{item.timeframe}</strong>{' '}
                        {qualityLabels[issue.code] ?? <code>{issue.code}</code>}
                        {isPro && qualityLabels[issue.code] && (
                          <>
                            {' '}
                            <code>{issue.code}</code>
                          </>
                        )}
                        {' — '}
                        <ServerText text={issue.message} />
                      </li>
                    )),
                    ...((item.omittedIssueCount ?? 0) > 0
                      ? [
                          <li key={`${item.timeframe}-more`}>
                            <strong>{item.timeframe}</strong>{' '}
                            {w.moreIssues(item.omittedIssueCount ?? 0)}
                          </li>,
                        ]
                      : []),
                  ])}
                </ul>
              </section>
            )}
          </aside>
        </div>

        {/* §10: the readings Phase 1 already produced, per timeframe. */}
        <TechnicalPanel panels={analysis.technical ?? []} showRaw={isPro} />

        <ScenarioPanel
          scenarios={analysis.scenarios ?? []}
          contradictions={analysis.contradictions ?? []}
          synthesis={analysis.synthesis}
          showRaw={isPro}
        />

        <EvidencePanel evidence={analysis.evidence} showRaw={isPro} />

        {/* Shown in both modes: a conclusion without its reason is a
          conclusion a user cannot disagree with (§6). */}
        <WhyPanel explanations={analysis.why ?? []} showRaw={isPro} />

        {isPro && (
          <section className="workspace__audit" aria-labelledby="audit-heading">
            <h3 className="workspace__heading" id="audit-heading">
              {w.audit}
            </h3>
            <dl className="detail-grid">
              <dt>{w.analysisId}</dt>
              <dd>
                <code>{analysis.context.analysisId}</code>
              </dd>
              <dt>{w.contextDigest}</dt>
              <dd>
                <code>{analysis.context.contextDigest}</code>
              </dd>
              <dt>{w.generatedAt}</dt>
              <dd>{formatTimestamp(analysis.context.generatedAt ?? null)}</dd>
              <dt>{w.contractVerified}</dt>
              <dd>{analysis.context.contractVerified ? t.common.yes : t.common.no}</dd>
            </dl>
          </section>
        )}
      </div>
    </ServerTranslations>
  );
}
