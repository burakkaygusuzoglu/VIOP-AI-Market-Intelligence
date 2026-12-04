import { SyntheticDemoBadge } from '../components/ResearchDemo';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  ApiError,
  getPaperPosition,
  listPaperPositions,
  type PaperPositionDto,
} from '../api/paper';
import { PaperCreateForm } from '../components/PaperCreateForm';
import { PaperPositionDetail } from '../components/PaperPositionDetail';
import { capabilitiesFor } from '../domain/capabilities';
import { useDeployment } from '../components/deploymentContext';
import { DIRECTION_LABEL, STATE_LABEL, mapPaperSummary } from '../domain/paper';
import { formatTimestamp, formatValue } from '../format/display';
import type { ExperienceMode } from './AnalysisWorkspace';
import '../components/PaperTrading.css';

/**
 * The paper-trading surface (Phase 9). Simulation only.
 *
 * ## It says what it is, first
 *
 * The first thing on the screen is that nothing here is a real order. The
 * second, when it applies, is that this deployment cannot open new positions -
 * no verified contract metadata is configured, so the server refuses every
 * plan. The form is still shown, because the server is the authority and its
 * refusal explains itself; the screen never pretends the refusal will not come.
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
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const researchDemo = useDeployment().kind === 'demo';
  const paper = capabilitiesFor(researchDemo).find((item) => item.id === 'paper-trading');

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

  const listError =
    list.error instanceof ApiError
      ? list.error.message
      : list.error
        ? 'The list could not be loaded.'
        : null;
  const items = list.data?.items.map(mapPaperSummary) ?? [];
  const shown =
    selected !== null && detail.data && detail.data.id === selected ? detail.data : null;

  return (
    <div className="paper-screen">
      <section className="paper-screen__banner" role="note" aria-label="Simulation notice">
        <p className="paper-screen__banner-title">PAPER TRADING — SIMULATION</p>
        <p>
          No real order is created, transmitted or sent to a broker here. Fills are simulated only
          from closed historical bars you upload, using explicitly stated rules.
        </p>
      </section>

      {paper && paper.state !== 'AVAILABLE_NOW' && (
        <p className="paper-screen__notice" role="note">
          {paper.detail}
        </p>
      )}

      <section className="paper-screen__list" aria-labelledby="paper-list-heading">
        <div className="paper-screen__row">
          <h2 className="paper-screen__heading" id="paper-list-heading">
            Paper positions <SyntheticDemoBadge />
          </h2>
          <button type="button" onClick={() => setCreating((value) => !value)}>
            {creating ? 'Close plan' : 'New simulation plan'}
          </button>
        </div>

        {listError && (
          <p className="paper-detail__error" role="alert">
            {listError}
          </p>
        )}
        {list.isPending && <p>Loading…</p>}
        {!list.isPending && !listError && items.length === 0 && (
          <p className="paper-screen__empty">No paper positions yet.</p>
        )}

        {items.length > 0 && (
          <div className="paper-table-scroll">
            <table className="paper-table">
              <caption>
                {list.data?.total ?? 0} positions (newest first, at most 20 per page)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Symbol</th>
                  <th scope="col">Direction</th>
                  <th scope="col">Status</th>
                  <th scope="col">Remaining</th>
                  <th scope="col">Realized gross</th>
                  <th scope="col">Updated</th>
                  <th scope="col">
                    <span className="visually-hidden">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} aria-current={item.id === selected ? 'true' : undefined}>
                    <th scope="row">{item.symbol}</th>
                    <td>{DIRECTION_LABEL[item.direction] ?? item.direction}</td>
                    <td>{STATE_LABEL[item.state]}</td>
                    <td>
                      {item.remaining} / {item.quantity}
                    </td>
                    <td>{formatValue(item.realizedGross, 'price')}</td>
                    <td>{formatTimestamp(item.updatedAt)}</td>
                    <td>
                      <button
                        type="button"
                        onClick={() => setSelected(item.id)}
                        aria-label={`Open ${item.symbol} position`}
                      >
                        Open
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {creating && (
        <section className="paper-screen__create" aria-labelledby="paper-create-heading">
          <h2 className="paper-screen__heading" id="paper-create-heading">
            New simulation plan
          </h2>
          <PaperCreateForm
            onCreated={(position) => {
              remember(position);
              setCreating(false);
              setSelected(position.id);
            }}
          />
        </section>
      )}

      {selected !== null && detail.isPending && !shown && <p>Loading position…</p>}
      {detail.error && (
        <p className="paper-detail__error" role="alert">
          {detail.error instanceof ApiError
            ? detail.error.message
            : 'The position could not be loaded.'}
        </p>
      )}
      {shown && <PaperPositionDetail position={shown} mode={mode} onUpdated={remember} />}
    </div>
  );
}
