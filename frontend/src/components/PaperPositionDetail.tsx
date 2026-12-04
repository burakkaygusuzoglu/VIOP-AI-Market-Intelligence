import { SyntheticDemoBadge } from './ResearchDemo';
import { useEffect, useId, useRef, useState } from 'react';
import {
  ApiError,
  listPaperEvents,
  postPaperAction,
  postPaperObservations,
  type PaperAction,
  type PaperEventDto,
  type PaperPositionDto,
} from '../api/paper';
import { DIRECTION_LABEL, STATE_LABEL, mapPaperPosition } from '../domain/paper';
import { formatTimestamp, formatValue, MISSING_DISPLAY } from '../format/display';
import type { ExperienceMode } from '../screens/AnalysisWorkspace';
import './PaperTrading.css';

/**
 * One paper position (Phase 9).
 *
 * ## Beginner and Pro read one object
 *
 * Both render `mapPaperPosition(dto)`. Beginner shows the state, the money, the
 * stop, the targets and what happened; Pro adds the full event data, the
 * simulation rules, provenance and the risk engine's own reason. No number is
 * computed here - gross, fees, net and unrealized are the backend's strings.
 *
 * ## Nothing here trades
 *
 * The buttons ask the server to change a *simulation*: close at the next bar,
 * move the simulated stop, cancel a pending plan, apply uploaded bars. None of
 * them sends an order anywhere, and the copy never says one was sent.
 */

export interface PaperPositionDetailProps {
  readonly position: PaperPositionDto;
  readonly mode: ExperienceMode;
  readonly onUpdated: (position: PaperPositionDto) => void;
}

const ACTION_LABEL: Record<PaperAction, string> = {
  close: 'Close at the next bar',
  'stop/breakeven': 'Move the stop to breakeven',
  cancel: 'Cancel the plan',
};

export function PaperPositionDetail({ position: dto, mode, onUpdated }: PaperPositionDetailProps) {
  const position = mapPaperPosition(dto);
  const isPro = mode === 'PRO';
  const headingId = useId();
  const fileId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [bars, setBars] = useState<readonly PaperEventDto[] | null>(null);

  // A different position moves the reading position to its heading (§49).
  useEffect(() => {
    heading.current?.focus();
    setBars(null);
    setError(null);
  }, [dto.id]);

  const run = async (label: string, work: () => Promise<PaperPositionDto>) => {
    if (busy) return;
    setBusy(label);
    setError(null);
    try {
      const updated = await work();
      onUpdated(updated);
      setStatus(`${label}: ${STATE_LABEL[mapPaperPosition(updated).state]}.`);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : `${label} could not be completed.`);
    } finally {
      setBusy(null);
    }
  };

  const upload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      void run('Bars applied', () => postPaperObservations(dto.id, content, file.name));
    };
    reader.onerror = () => setError('The file could not be read.');
    reader.readAsText(file);
  };

  const loadBars = async () => {
    try {
      const page = await listPaperEvents(dto.id, 0);
      setBars(page.items.filter((item) => item.type === 'OBSERVATION_APPLIED'));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'The events could not be loaded.');
    }
  };

  const price = (raw: string | null) => formatValue(raw, 'price');

  return (
    <section className="paper-detail" aria-labelledby={headingId}>
      <header className="paper-detail__header">
        <h3 className="paper-detail__heading" id={headingId} ref={heading} tabIndex={-1}>
          {dto.symbol} · {DIRECTION_LABEL[dto.direction] ?? dto.direction} <SyntheticDemoBadge />
        </h3>
        <p className={`paper-state paper-state--${position.state}`}>
          <span className="paper-state__tag">SIMULATION</span> {STATE_LABEL[position.state]}
        </p>
      </header>

      {position.state === 'AMBIGUOUS_HALTED' && (
        <p className="paper-detail__warning" role="alert">
          A bar touched both the stop and a target; OHLC data does not say which came first. The
          position was halted and no fill was simulated. Only a manual close is possible.
        </p>
      )}
      {position.state === 'REJECTED' && (
        <p className="paper-detail__warning" role="alert">
          The entry bar invalidated the plan; the position was never opened.
        </p>
      )}

      <dl className="paper-detail__grid">
        <div>
          <dt>Quantity / remaining</dt>
          <dd>
            {dto.quantity} / {dto.remaining} {dto.provenance.unit || 'units'}
          </dd>
        </div>
        <div>
          <dt>Planned entry</dt>
          <dd>{price(dto.intended_entry)}</dd>
        </div>
        <div>
          <dt>Simulated entry fill</dt>
          <dd>{price(dto.entry_fill_price)}</dd>
        </div>
        <div>
          <dt>Stop (initial / current)</dt>
          <dd>
            {price(dto.initial_stop)} / {price(dto.stop)}
          </dd>
        </div>
        <div>
          <dt>Last mark price</dt>
          <dd>{price(dto.last_mark)}</dd>
        </div>
        <div>
          <dt>Realized gross P&amp;L</dt>
          <dd>{price(dto.realized_gross)}</dd>
        </div>
        <div>
          <dt>Fees</dt>
          <dd>{dto.fees_total === null ? 'Not modelled' : price(dto.fees_total)}</dd>
        </div>
        <div>
          <dt>Realized net P&amp;L</dt>
          <dd>
            {dto.realized_net === null
              ? 'None, because fees are not modelled'
              : price(dto.realized_net)}
          </dd>
        </div>
        <div>
          <dt>Unrealized gross P&amp;L</dt>
          <dd>{dto.unrealized_gross === null ? MISSING_DISPLAY : price(dto.unrealized_gross)}</dd>
        </div>
      </dl>

      <div className="paper-table-scroll">
        <table className="paper-table">
          <caption>Targets</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Price</th>
              <th scope="col">Quantity</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {dto.targets.map((target) => (
              <tr key={target.index}>
                <th scope="row">{target.index}</th>
                <td>{price(target.price)}</td>
                <td>{target.quantity}</td>
                <td>{target.filled ? `Filled (${price(target.fill_price)})` : 'Pending'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="paper-detail__actions">
        {position.actions.canObserve && (
          <>
            <label htmlFor={fileId} className="paper-detail__upload">
              Upload closed historical bars (CSV)
            </label>
            <input
              id={fileId}
              type="file"
              accept=".csv,text/csv"
              disabled={busy !== null}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) upload(file);
                event.target.value = '';
              }}
            />
          </>
        )}
        {position.actions.canClose && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run(ACTION_LABEL.close, () => postPaperAction(dto.id, 'close'))}
          >
            {ACTION_LABEL.close}
          </button>
        )}
        {position.actions.canMoveStop && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void run(ACTION_LABEL['stop/breakeven'], () =>
                postPaperAction(dto.id, 'stop/breakeven'),
              )
            }
          >
            {ACTION_LABEL['stop/breakeven']}
          </button>
        )}
        {position.actions.canCancel && (
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void run(ACTION_LABEL.cancel, () => postPaperAction(dto.id, 'cancel'))}
          >
            {ACTION_LABEL.cancel}
          </button>
        )}
      </div>
      {dto.close_pending && (
        <p className="paper-detail__note">
          Close requested: the remaining units will be simulated at the next bar&apos;s open.
        </p>
      )}

      <p className="visually-hidden" role="status" aria-live="polite">
        {busy ? `${busy}…` : status}
      </p>
      {error && (
        <p className="paper-detail__error" role="alert">
          {error}
        </p>
      )}

      <section className="paper-detail__why" aria-label="What happened and why">
        <h4 className="paper-detail__subheading">What happened and why</h4>
        <ol className="paper-events">
          {position.events.map((event) => (
            <li
              key={event.sequence}
              className={
                event.important
                  ? 'paper-events__item paper-events__item--important'
                  : 'paper-events__item'
              }
            >
              <p className="paper-events__title">
                {event.important && <span className="paper-events__marker">Important: </span>}
                {event.title}
                {event.marketTime && (
                  <span className="paper-events__time"> · {formatTimestamp(event.marketTime)}</span>
                )}
              </p>
              <p className="paper-events__detail">{event.detail}</p>
              {isPro && (
                <dl className="paper-events__data">
                  {Object.entries(event.data).map(([name, value]) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>{value === '' ? MISSING_DISPLAY : value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          ))}
        </ol>
      </section>

      {isPro && (
        <section className="paper-detail__pro" aria-label="Simulation details">
          <h4 className="paper-detail__subheading">Simulation rules and source</h4>
          <dl className="paper-detail__grid">
            <div>
              <dt>Rules version</dt>
              <dd>{dto.simulation.rules_version}</dd>
            </div>
            <div>
              <dt>Entry model</dt>
              <dd>{dto.simulation.entry_model}</dd>
            </div>
            <div>
              <dt>Stop fill model</dt>
              <dd>{dto.simulation.stop_fill_model}</dd>
            </div>
            <div>
              <dt>Target fill model</dt>
              <dd>{dto.simulation.target_fill_model}</dd>
            </div>
            <div>
              <dt>Same-bar policy</dt>
              <dd>{dto.simulation.same_bar}</dd>
            </div>
            <div>
              <dt>Slippage</dt>
              <dd>
                {dto.simulation.slippage_mode}
                {dto.simulation.slippage_points ? ` (${dto.simulation.slippage_points})` : ''}
              </dd>
            </div>
            <div>
              <dt>Fee</dt>
              <dd>
                {dto.simulation.fee_mode}
                {dto.simulation.fee_per_unit
                  ? ` (${dto.simulation.fee_per_unit}, user-defined)`
                  : ''}
              </dd>
            </div>
            <div>
              <dt>Source of fills</dt>
              <dd>
                {dto.provenance.fills} · {dto.provenance.market_data}
              </dd>
            </div>
            <div>
              <dt>Point value</dt>
              <dd>
                {dto.provenance.point_value} ({dto.provenance.point_value_status})
              </dd>
            </div>
            <div>
              <dt>Asset class</dt>
              <dd>
                {dto.provenance.asset_class} ({dto.provenance.asset_class_status})
              </dd>
            </div>
            <div>
              <dt>Risk Engine</dt>
              <dd>
                {dto.risk.outcome} — {dto.risk.reason}
              </dd>
            </div>
            <div>
              <dt>Origin</dt>
              <dd>{dto.origin}</dd>
            </div>
          </dl>
          <button type="button" onClick={() => void loadBars()}>
            Show applied bars ({dto.bars_applied})
          </button>
          {bars && (
            <div className="paper-table-scroll">
              <table className="paper-table">
                <caption>Applied bars (first page)</caption>
                <thead>
                  <tr>
                    <th scope="col">Sequence</th>
                    <th scope="col">Open time</th>
                    <th scope="col">O</th>
                    <th scope="col">H</th>
                    <th scope="col">L</th>
                    <th scope="col">C</th>
                  </tr>
                </thead>
                <tbody>
                  {bars.map((item) => (
                    <tr key={item.sequence}>
                      <th scope="row">{item.sequence}</th>
                      <td>{formatTimestamp(item.market_time)}</td>
                      <td>{item.data.open}</td>
                      <td>{item.data.high}</td>
                      <td>{item.data.low}</td>
                      <td>{item.data.close}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </section>
  );
}
