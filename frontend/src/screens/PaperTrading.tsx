import { SyntheticDemoBadge } from '../components/ResearchDemo';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getPaperPosition, listPaperPositions, type PaperPositionDto } from '../api/paper';
import { PaperCreateForm } from '../components/PaperCreateForm';
import { PaperErrorNotice } from '../components/PaperErrorNotice';
import { PaperPositionDetail } from '../components/PaperPositionDetail';
import { capabilitiesFor } from '../domain/capabilities';
import { useDeployment } from '../components/deploymentContext';
import {
  directionLabel,
  isTerminal,
  mapPaperSummary,
  neverEntered,
  stateLabel,
  type PaperSummary,
} from '../domain/paper';
import { formatTimestamp, formatValue } from '../format/display';
import { useT } from '../i18n';
import type { ExperienceMode } from './AnalysisWorkspace';
import '../components/PaperTrading.css';

/**
 * The paper-trading surface. Simulation only.
 *
 * ## It says what it is, first
 *
 * The first thing on the screen is that nothing here is a real order. The
 * second, when it applies, is that this installation cannot open new positions
 * - no verified contract information is configured, so the server refuses every
 * plan. The plan form is then not offered at all: the screen says why and what
 * to do instead, rather than presenting a form whose every submission fails.
 * The server stays the authority either way; nothing here weakens its checks.
 *
 * ## A late answer cannot overwrite a newer view
 *
 * Every read is keyed by position id. A slow response for one position lands in
 * that position's cache entry and is never rendered as another one's detail.
 */

export interface PaperTradingProps {
  readonly mode: ExperienceMode;
}

const LIST_KEY = ['paper', 'positions'] as const;

export function PaperTrading({ mode }: PaperTradingProps) {
  const t = useT();
  const p = t.paper;
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const deployment = useDeployment();
  const capability = capabilitiesFor(deployment.kind === 'demo').find(
    (item) => item.id === 'paper-trading',
  );
  // An unconfirmed deployment may be either kind; the server decides, so the
  // form stays available there. Only a confirmed normal installation, whose
  // registry entry says every plan is refused, withholds it.
  const refused = deployment.kind === 'normal' && capability?.state !== 'AVAILABLE_NOW';
  const canCreate = !refused && deployment.kind !== 'loading';

  const list = useQuery({
    queryKey: LIST_KEY,
    queryFn: ({ signal }) => listPaperPositions(0, signal),
  });

  const detail = useQuery({
    queryKey: ['paper', 'position', selected],
    queryFn: ({ signal }) => getPaperPosition(selected ?? '', signal),
    enabled: selected !== null,
  });

  const remember = (position: PaperPositionDto) => {
    queryClient.setQueryData(['paper', 'position', position.id], position);
    void queryClient.invalidateQueries({ queryKey: LIST_KEY });
  };

  const items = list.data?.items.map(mapPaperSummary) ?? [];
  const shown =
    selected !== null && detail.data && detail.data.id === selected ? detail.data : null;

  const quantityText = (item: PaperSummary): string => {
    if (neverEntered(item.state)) return p.list.notEntered(item.quantity);
    if (isTerminal(item.state)) return p.list.allClosed(item.quantity);
    return p.list.openOf(item.remaining, item.quantity);
  };

  const columns = p.list;

  return (
    <div className="paper-screen">
      <h2 className="paper-screen__title">
        {p.title} <SyntheticDemoBadge />
      </h2>
      <section className="paper-screen__banner" role="note" aria-label={p.banner.region}>
        <p className="paper-screen__banner-title">{p.banner.title}</p>
        <p>{p.banner.body}</p>
      </section>

      {refused && (
        <section className="paper-screen__notice" role="note" aria-labelledby="paper-refused">
          <h3 className="paper-screen__notice-title" id="paper-refused">
            {p.unavailable.title}
          </h3>
          <p>{p.unavailable.body}</p>
          <p>{p.unavailable.next}</p>
        </section>
      )}

      <section className="paper-screen__list" aria-labelledby="paper-list-heading">
        <div className="paper-screen__row">
          <h3 className="paper-screen__heading" id="paper-list-heading">
            {columns.heading}
          </h3>
          {canCreate && (
            <button
              type="button"
              aria-expanded={creating}
              onClick={() => setCreating((value) => !value)}
            >
              {creating ? columns.closePlan : columns.newPlan}
            </button>
          )}
        </div>

        {list.error && (
          <PaperErrorNotice error={list.error} local={p.errors} className="paper-detail__error" />
        )}
        {list.isPending && <p>{columns.loading}</p>}
        {!list.isPending && !list.error && items.length === 0 && (
          <div className="paper-screen__empty">
            <p>{columns.empty}</p>
            {canCreate && <p>{columns.emptyNext}</p>}
          </div>
        )}

        {items.length > 0 && (
          <>
            <p className="paper-table-hint">{columns.scrollHint}</p>
            <div
              className="paper-table-scroll"
              role="region"
              aria-labelledby="paper-positions-caption"
              tabIndex={0}
            >
              <table className="paper-table paper-table--stacked">
                <caption id="paper-positions-caption">
                  {columns.caption(list.data?.total ?? 0)}
                </caption>
                <thead>
                  <tr>
                    <th scope="col">{columns.symbol}</th>
                    <th scope="col">{columns.direction}</th>
                    <th scope="col">{columns.status}</th>
                    <th scope="col">{columns.contracts}</th>
                    <th scope="col">{columns.realizedGross}</th>
                    <th scope="col">{columns.updated}</th>
                    <th scope="col">
                      <span className="visually-hidden">{columns.actions}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => {
                    const gross = formatValue(item.realizedGross, 'currency');
                    return (
                      <tr key={item.id} aria-current={item.id === selected ? 'true' : undefined}>
                        <th scope="row" data-i18n-exempt>
                          {item.symbol}
                        </th>
                        <td data-label={columns.direction}>{directionLabel(item.direction, p)}</td>
                        <td data-label={columns.status}>{stateLabel(item.state, p)}</td>
                        <td data-label={columns.contracts}>{quantityText(item)}</td>
                        <td
                          data-label={columns.realizedGross}
                          title={
                            gross !== item.realizedGross
                              ? t.common.exactValue(item.realizedGross)
                              : undefined
                          }
                        >
                          {gross}
                        </td>
                        <td data-label={columns.updated}>{formatTimestamp(item.updatedAt)}</td>
                        <td>
                          <button
                            type="button"
                            onClick={() => setSelected(item.id)}
                            aria-label={columns.viewLabel(item.symbol)}
                          >
                            {columns.view}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {creating && canCreate && (
        <section className="paper-screen__create" aria-labelledby="paper-create-heading">
          <h3 className="paper-screen__heading" id="paper-create-heading">
            {p.create.heading}
          </h3>
          <PaperCreateForm
            onCreated={(position) => {
              remember(position);
              setCreating(false);
              setSelected(position.id);
            }}
          />
        </section>
      )}

      {selected !== null && detail.isPending && !shown && <p>{t.common.loading}</p>}
      {detail.error && (
        <PaperErrorNotice error={detail.error} local={p.errors} className="paper-detail__error" />
      )}
      {shown && <PaperPositionDetail position={shown} mode={mode} onUpdated={remember} />}
    </div>
  );
}
