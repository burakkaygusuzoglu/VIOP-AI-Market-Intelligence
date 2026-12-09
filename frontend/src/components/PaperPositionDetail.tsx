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
import {
  directionLabel,
  isTerminal,
  mapPaperPosition,
  neverEntered,
  stateLabel,
  type PaperMessages,
} from '../domain/paper';
import { formatDecimal, formatTimestamp, formatValue, MISSING_DISPLAY } from '../format/display';
import { useT } from '../i18n';
import { PaperErrorNotice } from './PaperErrorNotice';
import { ServerText } from './ServerText';
import type { ExperienceMode } from '../screens/AnalysisWorkspace';
import './PaperTrading.css';
import { FileField } from './FileField';

/**
 * One paper position.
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

function actionLabels(m: PaperMessages): Record<PaperAction, string> {
  return {
    close: m.detail.closeAction,
    'stop/breakeven': m.detail.breakevenAction,
    cancel: m.detail.cancelAction,
  };
}

/** A code from a known table in words, or the code itself when it is new. */
function named(table: Readonly<Record<string, string>>, code: string): string {
  return table[code] ?? code;
}

export function PaperPositionDetail({ position: dto, mode, onUpdated }: PaperPositionDetailProps) {
  const t = useT();
  const m = t.paper;
  const l = m.detail;
  const ACTION_LABEL = actionLabels(m);
  const position = mapPaperPosition(dto, m);
  const isPro = mode === 'PRO';
  const headingId = useId();
  const fileId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);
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
      setStatus(l.actionDone(label, stateLabel(mapPaperPosition(updated, m).state, m)));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause : new Error(l.actionFailed(label)));
    } finally {
      setBusy(null);
    }
  };

  const upload = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      void run(l.barsApplied, () => postPaperObservations(dto.id, content, file.name));
    };
    reader.onerror = () => setError(new Error(l.fileUnreadable));
    reader.readAsText(file);
  };

  const loadBars = async () => {
    try {
      const page = await listPaperEvents(dto.id, 0);
      setBars(page.items.filter((item) => item.type === 'OBSERVATION_APPLIED'));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause : new Error(l.eventsFailed));
    }
  };

  const price = (raw: string | null) => formatValue(raw, 'price');
  // Money is shown with the generic money precision, so 0, 0.0 and 0.00 read
  // the same; the exact server string is one hover away.
  const money = (raw: string | null) => {
    const shown = formatValue(raw, 'currency');
    return raw !== null && shown !== raw ? (
      <span title={t.common.exactValue(raw)}>{shown}</span>
    ) : (
      shown
    );
  };
  const unitWord = (() => {
    const unit = dto.provenance.unit;
    if (unit === 'contract') return dto.quantity === 1 ? l.contractOne : l.contractMany;
    return unit || l.unitsFallback;
  })();
  const targetStatus = (filled: boolean, fillPrice: string | null): string => {
    if (filled) return l.targetFilled(price(fillPrice));
    if (neverEntered(position.state)) return l.targetNotApplicable;
    if (isTerminal(position.state)) return l.targetNotReached;
    if (position.state === 'AMBIGUOUS_HALTED') return l.targetHalted;
    return l.targetPending;
  };

  return (
    <section className="paper-detail" aria-labelledby={headingId}>
      <header className="paper-detail__header">
        <h3 className="paper-detail__heading" id={headingId} ref={heading} tabIndex={-1}>
          <span data-i18n-exempt>{dto.symbol}</span> · {directionLabel(dto.direction, m)}{' '}
          <SyntheticDemoBadge />
        </h3>
        <p className={`paper-state paper-state--${position.state}`}>
          <span className="paper-state__tag">{l.tag}</span> {stateLabel(position.state, m)}
        </p>
      </header>

      {position.state === 'AMBIGUOUS_HALTED' && (
        <p className="paper-detail__warning" role="alert">
          {l.halted}
        </p>
      )}
      {position.state === 'REJECTED' && (
        <p className="paper-detail__warning" role="alert">
          {l.rejected}
        </p>
      )}

      <dl className="paper-detail__grid">
        <div>
          <dt>{l.quantity}</dt>
          <dd>{l.quantityValue(dto.quantity, dto.remaining, unitWord)}</dd>
        </div>
        <div>
          <dt>{l.plannedEntry}</dt>
          <dd>{price(dto.intended_entry)}</dd>
        </div>
        <div>
          <dt>{l.entryFill}</dt>
          <dd>{price(dto.entry_fill_price)}</dd>
        </div>
        <div>
          <dt>{l.stops}</dt>
          <dd>
            {price(dto.initial_stop)} / {price(dto.stop)}
          </dd>
        </div>
        <div>
          <dt>{l.lastMark}</dt>
          <dd>{price(dto.last_mark)}</dd>
        </div>
        <div>
          <dt>{l.realizedGross}</dt>
          <dd>{money(dto.realized_gross)}</dd>
        </div>
        <div>
          <dt>{l.fees}</dt>
          <dd>{dto.fees_total === null ? l.feesNotModelled : money(dto.fees_total)}</dd>
        </div>
        <div>
          <dt>{l.realizedNet}</dt>
          <dd>{dto.realized_net === null ? l.netWithoutFees : money(dto.realized_net)}</dd>
        </div>
        <div>
          <dt>{l.unrealizedGross}</dt>
          <dd>
            {dto.unrealized_gross !== null
              ? money(dto.unrealized_gross)
              : isTerminal(position.state)
                ? l.unrealizedNone
                : MISSING_DISPLAY}
          </dd>
        </div>
      </dl>

      <div className="paper-table-scroll">
        <table className="paper-table">
          <caption>{l.targets}</caption>
          <thead>
            <tr>
              <th scope="col">{l.targetIndex}</th>
              <th scope="col">{l.targetPrice}</th>
              <th scope="col">{l.targetQuantity}</th>
              <th scope="col">{l.targetStatus}</th>
            </tr>
          </thead>
          <tbody>
            {dto.targets.map((target) => (
              <tr key={target.index}>
                <th scope="row">{target.index}</th>
                <td>{price(target.price)}</td>
                <td>{formatDecimal(String(target.quantity))}</td>
                <td>{targetStatus(target.filled, target.fill_price)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="paper-detail__actions">
        {position.actions.canObserve && (
          <>
            <label htmlFor={fileId} className="paper-detail__upload">
              {l.upload}
            </label>
            <FileField
              id={fileId}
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
      {dto.close_pending && <p className="paper-detail__note">{l.closePending}</p>}

      <p className="visually-hidden" role="status" aria-live="polite">
        {busy ? `${busy}…` : status}
      </p>
      {error instanceof ApiError && (
        <PaperErrorNotice error={error} local={m.errors} className="paper-detail__error" />
      )}
      {error instanceof Error && !(error instanceof ApiError) && (
        <p className="paper-detail__error" role="alert">
          {error.message}
        </p>
      )}

      <section className="paper-detail__why" aria-label={l.why}>
        <h4 className="paper-detail__subheading">{l.why}</h4>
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
                {event.important && <span className="paper-events__marker">{l.important}</span>}
                {event.title}
                {event.marketTime && (
                  <span className="paper-events__time"> · {formatTimestamp(event.marketTime)}</span>
                )}
              </p>
              {event.detail && <p className="paper-events__detail">{event.detail}</p>}
              {event.reason && (
                <ServerText as="p" className="paper-events__detail" text={event.reason} />
              )}
              {isPro && (
                <dl className="paper-events__data" data-i18n-exempt>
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
        <section className="paper-detail__pro" aria-label={l.proRegion}>
          <h4 className="paper-detail__subheading">{l.proHeading}</h4>
          <dl className="paper-detail__grid paper-detail__grid--pro">
            <div>
              <dt>{l.rulesVersion}</dt>
              <dd>
                <code>{dto.simulation.rules_version}</code>
              </dd>
            </div>
            <div>
              <dt>{l.entryModel}</dt>
              <dd>
                {named(m.model, dto.simulation.entry_model)}{' '}
                <code>{dto.simulation.entry_model}</code>
              </dd>
            </div>
            <div>
              <dt>{l.stopModel}</dt>
              <dd>
                {named(m.model, dto.simulation.stop_fill_model)}{' '}
                <code>{dto.simulation.stop_fill_model}</code>
              </dd>
            </div>
            <div>
              <dt>{l.targetModel}</dt>
              <dd>
                {named(m.model, dto.simulation.target_fill_model)}{' '}
                <code>{dto.simulation.target_fill_model}</code>
              </dd>
            </div>
            <div>
              <dt>{l.sameBarPolicy}</dt>
              <dd>
                {named(m.model, dto.simulation.same_bar)} <code>{dto.simulation.same_bar}</code>
              </dd>
            </div>
            <div>
              <dt>{l.slippage}</dt>
              <dd>
                {named(m.model, dto.simulation.slippage_mode)}
                {dto.simulation.slippage_points
                  ? ` (${formatDecimal(dto.simulation.slippage_points)})`
                  : ''}
              </dd>
            </div>
            <div>
              <dt>{l.fee}</dt>
              <dd>
                {dto.simulation.fee_per_unit
                  ? l.feeUserDefined(formatDecimal(dto.simulation.fee_per_unit))
                  : named(m.model, dto.simulation.fee_mode)}
              </dd>
            </div>
            <div>
              <dt>{l.sourceOfFills}</dt>
              <dd>
                {l.sourceOfFillsValue}{' '}
                <code>
                  {dto.provenance.fills} · {dto.provenance.market_data}
                </code>
              </dd>
            </div>
            <div>
              <dt>{l.pointValue}</dt>
              <dd>
                {formatDecimal(dto.provenance.point_value)} (
                {named(m.verification, dto.provenance.point_value_status)})
              </dd>
            </div>
            <div>
              <dt>{l.assetClass}</dt>
              <dd>
                <code>
                  {dto.provenance.asset_class} ({dto.provenance.asset_class_status})
                </code>
              </dd>
            </div>
            <div>
              <dt>{l.riskCheck}</dt>
              <dd>
                {named(m.riskOutcome, dto.risk.outcome)} — <ServerText text={dto.risk.reason} />
              </dd>
            </div>
            <div>
              <dt>{l.origin}</dt>
              <dd>{named(m.origin, dto.origin)}</dd>
            </div>
          </dl>
          <button type="button" onClick={() => void loadBars()}>
            {l.showBars(dto.bars_applied)}
          </button>
          {bars && (
            <div className="paper-table-scroll">
              <table className="paper-table">
                <caption>{l.barsCaption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{l.sequence}</th>
                    <th scope="col">{l.openTime}</th>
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
                      <td>{formatDecimal(item.data.open)}</td>
                      <td>{formatDecimal(item.data.high)}</td>
                      <td>{formatDecimal(item.data.low)}</td>
                      <td>{formatDecimal(item.data.close)}</td>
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
