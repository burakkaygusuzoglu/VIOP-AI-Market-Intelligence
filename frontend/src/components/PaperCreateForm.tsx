import { useId, useRef, useState } from 'react';
import {
  ApiError,
  createPaperPosition,
  newIdempotencyKey,
  type CreatePaperPositionPayload,
  type PaperPositionDto,
} from '../api/paper';
import { parseLocalizedDecimal } from '../format/input';
import { DateEcho } from './DateEcho';
import { useLocale, useT } from '../i18n';
import { PaperErrorNotice } from './PaperErrorNotice';
import './PaperTrading.css';

/**
 * The plan for a simulated trade.
 *
 * Every field is an intention: symbol, direction, units, levels, the account the
 * risk engine should size against, and the simulation choices. There is no
 * field for a fill, a P&L or an approval - the server runs the risk engine and
 * refuses a plan it does not permit.
 *
 * ## One plan, one idempotency key
 *
 * A key is generated when the plan is first submitted and reused if the same
 * submission is retried, so a double click or a flaky network cannot record two
 * positions. Editing the plan after a response starts a new key.
 *
 * ## Numbers are read in the reader's language, sent canonically
 *
 * A Turkish reader types `12.450,75`; the server takes `12450.75`. Every
 * decimal field is read with `parseLocalizedDecimal` before the payload is
 * built, and a value that is not unambiguously a number stops the submission
 * here, with a message naming the field, instead of reaching the server as
 * text. The payload's shape and every value in it are what they were before.
 */

export interface PaperCreateFormProps {
  readonly onCreated: (position: PaperPositionDto) => void;
}

interface TargetRow {
  readonly price: string;
  readonly quantity: string;
}

const EMPTY_TARGET: TargetRow = { price: '', quantity: '' };

const WHOLE = /^\d+$/;

export function PaperCreateForm({ onCreated }: PaperCreateFormProps) {
  const t = useT();
  const { locale } = useLocale();
  const c = t.paper.create;
  const ids = {
    symbol: useId(),
    quantity: useId(),
    entry: useId(),
    stop: useId(),
    timeframe: useId(),
    decision: useId(),
    equity: useId(),
    risk: useId(),
    sameBar: useId(),
    slippage: useId(),
    fee: useId(),
    note: useId(),
    status: useId(),
    hint: useId(),
  };

  const [symbol, setSymbol] = useState('');
  const [direction, setDirection] = useState<'LONG' | 'SHORT'>('LONG');
  const [quantity, setQuantity] = useState('');
  const [entry, setEntry] = useState('');
  const [stop, setStop] = useState('');
  const [targets, setTargets] = useState<readonly TargetRow[]>([EMPTY_TARGET]);
  const [timeframe, setTimeframe] = useState<CreatePaperPositionPayload['timeframe']>('1H');
  const [decision, setDecision] = useState('');
  const [equity, setEquity] = useState('');
  const [fixedRisk, setFixedRisk] = useState('');
  const [sameBar, setSameBar] = useState<'STOP_FIRST' | 'HALT'>('STOP_FIRST');
  const [slippage, setSlippage] = useState('');
  const [fee, setFee] = useState('');
  const [note, setNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [problems, setProblems] = useState<readonly string[]>([]);
  const key = useRef<string | null>(null);

  const edited = () => {
    // A changed plan is a different request; it must not reuse the old key.
    key.current = null;
    setError(null);
    setProblems([]);
  };

  const setTarget = (index: number, field: keyof TargetRow, value: string) => {
    edited();
    setTargets((rows) => rows.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  };

  /** Read every typed number; collect what cannot be read instead of sending it. */
  const read = () => {
    const found: string[] = [];
    const decimal = (text: string, label: string, required: boolean): string | null => {
      if (text.trim() === '') {
        if (required) found.push(c.required(label));
        return null;
      }
      const value = parseLocalizedDecimal(text);
      if (value === null) found.push(c.notDecimal(label));
      return value;
    };
    const whole = (text: string, label: string): number | null => {
      const trimmed = text.trim();
      if (trimmed === '') {
        found.push(c.required(label));
        return null;
      }
      if (!WHOLE.test(trimmed)) {
        found.push(c.notWhole(label));
        return null;
      }
      return Number.parseInt(trimmed, 10);
    };

    const units = whole(quantity, c.quantity);
    const entryValue = decimal(entry, c.entry, true);
    const stopValue = decimal(stop, c.stop, true);
    const targetValues = targets
      .map((row, index) => ({ row, index }))
      .filter(({ row }) => row.price.trim() !== '')
      .map(({ row, index }) => ({
        price: decimal(row.price, c.targetPrice(index + 1), true),
        quantity: whole(row.quantity, c.targetQuantity(index + 1)),
      }));
    const equityValue = decimal(equity, c.equity, true);
    const riskValue = decimal(fixedRisk, c.risk, true);
    const slippageValue = decimal(slippage, c.slippage, false);
    const feeValue = decimal(fee, c.fee, false);

    if (
      found.length > 0 ||
      units === null ||
      entryValue === null ||
      stopValue === null ||
      equityValue === null ||
      riskValue === null
    ) {
      return { problems: found, payload: null };
    }
    const payload: CreatePaperPositionPayload = {
      symbol: symbol.trim(),
      direction,
      quantity: units,
      intended_entry: entryValue,
      stop: stopValue,
      targets: targetValues.map((target) => ({
        price: target.price ?? '',
        quantity: target.quantity ?? 0,
      })),
      timeframe,
      // The input is labelled UTC; this appends the offset rather than converting.
      decision_time: decision ? `${decision}:00Z` : '',
      account: { equity: equityValue, used_margin: '0' },
      risk: { mode: 'FIXED', fixed_risk: riskValue },
      simulation: {
        same_bar: sameBar,
        slippage_mode: slippageValue !== null ? 'FIXED_POINTS' : 'ZERO',
        ...(slippageValue !== null ? { slippage_points: slippageValue } : {}),
        fee_mode: feeValue !== null ? 'USER_DEFINED_PER_UNIT' : 'NOT_MODELLED',
        ...(feeValue !== null ? { fee_per_unit: feeValue } : {}),
      },
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    return { problems: found, payload };
  };

  const submit = async () => {
    if (busy) return;
    const { problems: found, payload } = read();
    setProblems(found);
    if (payload === null) return;

    key.current ??= newIdempotencyKey();
    setBusy(true);
    setError(null);
    try {
      const created = await createPaperPosition(payload, key.current);
      key.current = null;
      onCreated(created);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause
          : new ApiError(
              cause instanceof Error ? cause.message : 'request failed',
              null,
              null,
              'http',
            ),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="paper-form"
      aria-describedby={ids.status}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="paper-form__intro">{c.intro}</p>
      <p id={ids.hint} className="paper-form__hint">
        {c.numberHint}
      </p>

      <fieldset className="paper-form__group">
        <legend>{c.instrument}</legend>
        <label htmlFor={ids.symbol}>{c.symbol}</label>
        <input
          id={ids.symbol}
          value={symbol}
          maxLength={64}
          autoComplete="off"
          onChange={(e) => {
            edited();
            setSymbol(e.target.value);
          }}
        />
        <div className="paper-form__radios" role="radiogroup" aria-label={c.direction}>
          {(['LONG', 'SHORT'] as const).map((value) => (
            <label key={value} className="paper-form__radio">
              <input
                type="radio"
                name="paper-direction"
                value={value}
                checked={direction === value}
                onChange={() => {
                  edited();
                  setDirection(value);
                }}
              />
              {t.paper.direction[value]}
            </label>
          ))}
        </div>
        <label htmlFor={ids.quantity}>{c.quantity}</label>
        <input
          id={ids.quantity}
          inputMode="numeric"
          value={quantity}
          onChange={(e) => {
            edited();
            setQuantity(e.target.value);
          }}
        />
      </fieldset>

      <fieldset className="paper-form__group">
        <legend>{c.levels}</legend>
        <label htmlFor={ids.entry}>{c.entry}</label>
        <input
          id={ids.entry}
          inputMode="decimal"
          aria-describedby={ids.hint}
          value={entry}
          onChange={(e) => {
            edited();
            setEntry(e.target.value);
          }}
        />
        <label htmlFor={ids.stop}>{c.stop}</label>
        <input
          id={ids.stop}
          inputMode="decimal"
          aria-describedby={ids.hint}
          value={stop}
          onChange={(e) => {
            edited();
            setStop(e.target.value);
          }}
        />
        {targets.map((row, index) => (
          <div key={index} className="paper-form__target">
            <label>
              {c.targetPrice(index + 1)}
              <input
                inputMode="decimal"
                aria-describedby={ids.hint}
                value={row.price}
                onChange={(e) => setTarget(index, 'price', e.target.value)}
              />
            </label>
            <label>
              {c.targetQuantity(index + 1)}
              <input
                inputMode="numeric"
                value={row.quantity}
                onChange={(e) => setTarget(index, 'quantity', e.target.value)}
              />
            </label>
          </div>
        ))}
        {targets.length < 5 && (
          <button
            type="button"
            onClick={() => {
              edited();
              setTargets((rows) => [...rows, EMPTY_TARGET]);
            }}
          >
            {c.addTarget}
          </button>
        )}
      </fieldset>

      <fieldset className="paper-form__group">
        <legend>{c.timeAccount}</legend>
        <label htmlFor={ids.timeframe}>{c.timeframe}</label>
        <select
          id={ids.timeframe}
          value={timeframe}
          onChange={(e) => {
            edited();
            setTimeframe(e.target.value as CreatePaperPositionPayload['timeframe']);
          }}
        >
          {(['5M', '15M', '1H', '1D'] as const).map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
        <label htmlFor={ids.decision}>{c.decision}</label>
        <input
          id={ids.decision}
          type="datetime-local"
          lang={locale}
          aria-describedby={`${ids.decision}-echo`}
          value={decision}
          onChange={(e) => {
            edited();
            setDecision(e.target.value);
          }}
        />
        <DateEcho id={`${ids.decision}-echo`} value={decision} kind="datetime" />
        <label htmlFor={ids.equity}>{c.equity}</label>
        <input
          id={ids.equity}
          inputMode="decimal"
          aria-describedby={ids.hint}
          value={equity}
          onChange={(e) => {
            edited();
            setEquity(e.target.value);
          }}
        />
        <label htmlFor={ids.risk}>{c.risk}</label>
        <input
          id={ids.risk}
          inputMode="decimal"
          aria-describedby={ids.hint}
          value={fixedRisk}
          onChange={(e) => {
            edited();
            setFixedRisk(e.target.value);
          }}
        />
      </fieldset>

      <fieldset className="paper-form__group">
        <legend>{c.rules}</legend>
        <label htmlFor={ids.sameBar}>{c.sameBar}</label>
        <select
          id={ids.sameBar}
          value={sameBar}
          onChange={(e) => {
            edited();
            setSameBar(e.target.value as 'STOP_FIRST' | 'HALT');
          }}
        >
          <option value="STOP_FIRST">{c.stopFirst}</option>
          <option value="HALT">{c.halt}</option>
        </select>
        <label htmlFor={ids.slippage}>{c.slippage}</label>
        <input
          id={ids.slippage}
          inputMode="decimal"
          aria-describedby={ids.hint}
          value={slippage}
          onChange={(e) => {
            edited();
            setSlippage(e.target.value);
          }}
        />
        <label htmlFor={ids.fee}>{c.fee}</label>
        <input
          id={ids.fee}
          inputMode="decimal"
          aria-describedby={ids.hint}
          value={fee}
          onChange={(e) => {
            edited();
            setFee(e.target.value);
          }}
        />
        <label htmlFor={ids.note}>{c.note}</label>
        <input
          id={ids.note}
          maxLength={280}
          value={note}
          onChange={(e) => {
            edited();
            setNote(e.target.value);
          }}
        />
      </fieldset>

      <p id={ids.status} className="visually-hidden" role="status" aria-live="polite">
        {busy ? c.sendingStatus : ''}
      </p>
      {problems.length > 0 && (
        <div className="paper-form__error" role="alert">
          <p>{c.invalidIntro}</p>
          <ul>
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}
      {error !== null && (
        <PaperErrorNotice error={error} local={t.paper.errors} className="paper-form__error" />
      )}
      <button type="submit" className="paper-form__submit" disabled={busy}>
        {busy ? c.sending : c.submit}
      </button>
    </form>
  );
}
