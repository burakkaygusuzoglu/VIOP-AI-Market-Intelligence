import { useCallback, useId, useMemo, useState } from 'react';
import type { AnalysisRequestPayload } from '../api/analysis';
import { fetchDemoSample } from '../api/demoSamples';
import { ScreenshotSlots } from '../components/ScreenshotSlots';
import { capability } from '../domain/capabilities';
import { parseLocalizedDecimal } from '../format/input';
import { useT } from '../i18n';
import './AnalyzeMarket.css';
import { FileField } from '../components/FileField';
import { useDeployment } from '../components/deploymentContext';

/**
 * The input screen (§27).
 *
 * The user must understand, **before** pressing Analyse, what will and will not
 * happen. So this screen states its own limitations up front rather than
 * letting the result explain them afterwards:
 *
 * * which timeframes are present and which are missing;
 * * that a typed instrument code is not verified contract metadata;
 * * that risk sizing needs verified metadata plus an entry and a stop, and
 *   will otherwise report itself unavailable;
 * * whether Vision and synthesis are configured at all.
 *
 * None of that is a warning bolted on at the end. A user who submits without
 * a 5M file should already know the entry timeframe will be missing.
 */

const TIMEFRAMES = [
  { code: '1D', role: 'REGIME' },
  { code: '1H', role: 'BIAS' },
  { code: '15M', role: 'SETUP' },
  { code: '5M', role: 'ENTRY' },
] as const;

type TimeframeCode = (typeof TIMEFRAMES)[number]['code'];

interface FileEntry {
  readonly name: string;
  readonly content: string;
  readonly rows: number;
}

/**
 * Read a chosen file as UTF-8 text.
 *
 * `FileReader` rather than the shorter `file.text()`. Two reasons, and the
 * second is the one that decided it: `text()` is a newer API with a longer
 * tail of unsupported environments, and it is **not implemented in jsdom**, so
 * every test of this screen would have had to stub the file object rather than
 * exercise the real read path. A read that only works in a browser is a read
 * nobody can test.
 */
function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.readAsText(file);
  });
}

export interface AnalyzeMarketProps {
  readonly onAnalyse: (payload: AnalysisRequestPayload) => void;
  readonly onCancel?: (() => void) | undefined;
  readonly busy: boolean;
  /** Already written in the active language by the caller. */
  readonly error: string | null;
}

type DecimalField = 'equity' | 'risk' | 'entry' | 'stop';

/**
 * A typed amount read in the active language (`12.450,75` in Turkish,
 * `12,450.75` in English) into the canonical string the API takes. Empty is
 * "not given"; text that is not unambiguously a number is `invalid`, and the
 * form refuses to submit rather than guessing.
 */
function readDecimal(text: string): { value: string | null; invalid: boolean } {
  if (text.trim() === '') return { value: null, invalid: false };
  const value = parseLocalizedDecimal(text);
  return { value, invalid: value === null };
}

export function AnalyzeMarket({ onAnalyse, onCancel, busy, error }: AnalyzeMarketProps) {
  const t = useT();
  const f = t.analysis.form;
  const symbolId = useId();
  const symbolHintId = useId();
  const equityId = useId();
  const currencyId = useId();
  const currencyHintId = useId();
  const riskId = useId();
  const riskHintId = useId();
  const entryId = useId();
  const stopId = useId();
  const errorIdBase = useId();

  const [symbol, setSymbol] = useState('');
  const [files, setFiles] = useState<Partial<Record<TimeframeCode, FileEntry>>>({});
  const [equity, setEquity] = useState('');
  const [currency, setCurrency] = useState('');
  const [fixedRisk, setFixedRisk] = useState('');
  const [entry, setEntry] = useState('');
  const [stop, setStop] = useState('');
  const [readError, setReadError] = useState<TimeframeCode | null>(null);
  const [touched, setTouched] = useState<Partial<Record<DecimalField, boolean>>>({});
  const [attempted, setAttempted] = useState(false);
  const deployment = useDeployment();
  const [sample, setSample] = useState<
    | { readonly state: 'idle' | 'loading' | 'failed' }
    | { readonly state: 'loaded'; readonly symbol: string }
  >({ state: 'idle' });

  // Research Demo only: fill the form with the demo's own bundled CSVs. It
  // only fills fields - the user still reviews and presses Analyse, so no
  // analysis, position or research run is ever started automatically.
  const loadSample = useCallback(async (sampleSymbol: string) => {
    setSample({ state: 'loading' });
    try {
      const loaded = await Promise.all(
        (['1D', '1H'] as const).map(
          async (code) => [code, await fetchDemoSample(sampleSymbol, code)] as const,
        ),
      );
      setFiles(Object.fromEntries(loaded));
      setSymbol(sampleSymbol);
      setEquity('100000');
      setFixedRisk('1000');
      setEntry('');
      setStop('');
      setReadError(null);
      setSample({ state: 'loaded', symbol: sampleSymbol });
    } catch {
      setSample({ state: 'failed' });
    }
  }, []);

  const vision = capability('screenshot-analysis');
  const synthesis = capability('synthesis');

  const decimals = {
    equity: readDecimal(equity),
    risk: readDecimal(fixedRisk),
    entry: readDecimal(entry),
    stop: readDecimal(stop),
  };
  const anyInvalid = Object.values(decimals).some((item) => item.invalid);

  const supplied = TIMEFRAMES.filter((item) => files[item.code]);
  const missing = TIMEFRAMES.filter((item) => !files[item.code]);
  const ready = symbol.trim().length > 0 && supplied.length > 0;
  const canSubmit = ready && !busy;

  const readFile = useCallback(async (code: TimeframeCode, file: File) => {
    setReadError(null);
    try {
      const content = await readAsText(file);
      // Counted for the summary only. The backend parses and validates; a row
      // count here is not a claim that the file is usable.
      const rows = Math.max(content.trim().split('\n').length - 1, 0);
      setFiles((current) => ({ ...current, [code]: { name: file.name, content, rows } }));
    } catch {
      setReadError(code);
    }
  }, []);

  const clear = useCallback((code: TimeframeCode) => {
    // Rebuilt without the key rather than `delete`d: a dynamic delete is both
    // a lint error here and a deoptimisation, and filtering states the intent.
    setFiles((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => key !== code)),
    );
  }, []);

  // The request is built from canonical decimals, so its shape and values are
  // the same whichever language the numbers were typed in.
  const payload = useMemo((): AnalysisRequestPayload => {
    const equityValue = decimals.equity.value;
    const riskValue = decimals.risk.value;
    const entryValue = decimals.entry.value;
    const stopValue = decimals.stop.value;
    return {
      symbol: symbol.trim(),
      datasets: supplied.map((item) => {
        const file = files[item.code];
        return {
          timeframe: item.code,
          content: file?.content ?? '',
          source_name: file?.name ?? item.code,
        };
      }),
      ...(equityValue
        ? {
            account: {
              equity: equityValue,
              used_margin: '0',
              ...(currency.trim() ? { currency: currency.trim().toUpperCase() } : {}),
            },
          }
        : {}),
      ...(riskValue ? { risk: { mode: 'FIXED', fixed_risk: riskValue } } : {}),
      ...(entryValue ? { entry_price: entryValue } : {}),
      ...(stopValue ? { stop_price: stopValue } : {}),
    };
  }, [
    symbol,
    supplied,
    files,
    currency,
    decimals.equity.value,
    decimals.risk.value,
    decimals.entry.value,
    decimals.stop.value,
  ]);

  const showInvalid = (field: DecimalField) =>
    decimals[field].invalid && (touched[field] === true || attempted);

  const decimalInput = (
    field: DecimalField,
    id: string,
    label: string,
    value: string,
    set: (next: string) => void,
    hintId?: string,
  ) => {
    const errorId = `${errorIdBase}-${field}`;
    const invalid = showInvalid(field);
    const describedBy = [hintId, invalid ? errorId : undefined].filter(Boolean).join(' ');
    return (
      <>
        <input
          id={id}
          value={value}
          onChange={(event) => set(event.target.value)}
          onBlur={() => setTouched((current) => ({ ...current, [field]: true }))}
          inputMode="decimal"
          autoComplete="off"
          aria-invalid={invalid || undefined}
          {...(describedBy ? { 'aria-describedby': describedBy } : {})}
        />
        {invalid && (
          <p className="analyze__field-error" id={errorId}>
            {f.invalidNumber(label)}
          </p>
        )}
      </>
    );
  };

  const riskInputs = decimals.entry.value && decimals.stop.value && decimals.equity.value;

  return (
    <section className="analyze" aria-labelledby="analyze-heading">
      <h2 className="analyze__heading" id="analyze-heading">
        {f.title}
      </h2>
      <p className="analyze__intro">{f.intro}</p>

      {deployment.kind === 'demo' && (
        <section className="analyze__sample" aria-labelledby={`${symbolId}-sample`}>
          <h3 id={`${symbolId}-sample`}>{f.sample.title}</h3>
          <p>{f.sample.body}</p>
          <div className="analyze__sample-actions">
            {['SYNTH-IDX', 'SYNTH-FX'].map((item) => (
              <button
                key={item}
                type="button"
                disabled={sample.state === 'loading' || busy}
                onClick={() => void loadSample(item)}
              >
                {f.sample.load(item)}
              </button>
            ))}
          </div>
          <p className="analyze__sample-status" role="status">
            {sample.state === 'loading'
              ? f.sample.loading
              : sample.state === 'loaded'
                ? f.sample.loaded(sample.symbol)
                : sample.state === 'failed'
                  ? f.sample.failed
                  : ''}
          </p>
        </section>
      )}

      <form
        className="analyze__form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setAttempted(true);
          if (canSubmit && !anyInvalid) onAnalyse(payload);
        }}
      >
        <fieldset className="analyze__section">
          <legend>{f.instrumentLegend}</legend>
          <label htmlFor={symbolId}>{f.symbolLabel}</label>
          <input
            id={symbolId}
            value={symbol}
            onChange={(event) => setSymbol(event.target.value)}
            maxLength={64}
            autoComplete="off"
            aria-describedby={symbolHintId}
            required
          />
          {/* §10: typing a code does not make it verified metadata. Said here,
              before submission, not discovered in the risk panel afterwards. */}
          <p className="analyze__note" id={symbolHintId}>
            {f.symbolHint}
          </p>
        </fieldset>

        <fieldset className="analyze__section">
          <legend>{f.dataLegend}</legend>
          <p className="analyze__note">
            {f.dataHintBefore} <code>open_time,open,high,low,close,volume</code>. {f.dataHintAfter}
          </p>
          <ul className="analyze__timeframes">
            {TIMEFRAMES.map((item) => {
              const file = files[item.code];
              const role = t.analysis.roles[item.role];
              return (
                <li key={item.code} className="analyze__timeframe">
                  <div className="analyze__timeframe-label">
                    <strong>{item.code}</strong>
                    <span>{role}</span>
                  </div>
                  <FileField
                    accept=".csv,text/csv"
                    aria-label={f.fileAria(item.code, role)}
                    onChange={(event) => {
                      const chosen = event.target.files?.[0];
                      if (chosen) void readFile(item.code, chosen);
                    }}
                  />
                  {file ? (
                    <span className="analyze__file">
                      {/* Rendered as text. A filename is user-controlled and
                          never interpolated into markup (§36). */}
                      <span className="analyze__file-name" data-i18n-exempt>
                        {file.name}
                      </span>
                      <span className="analyze__file-rows">{f.rows(file.rows)}</span>
                      <button type="button" onClick={() => clear(item.code)}>
                        {f.remove}
                      </button>
                    </span>
                  ) : (
                    <span className="analyze__file analyze__file--empty">{f.noFile}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </fieldset>

        <fieldset className="analyze__section">
          <legend>{f.accountLegend}</legend>
          <p className="analyze__note">{f.accountHint}</p>
          <div className="analyze__grid">
            <div>
              <label htmlFor={equityId}>{f.equityLabel}</label>
              {decimalInput('equity', equityId, f.equityLabel, equity, setEquity)}
            </div>
            <div>
              <label htmlFor={currencyId}>{f.currencyLabel}</label>
              <input
                id={currencyId}
                value={currency}
                onChange={(event) => setCurrency(event.target.value)}
                maxLength={3}
                placeholder="TRY"
                autoComplete="off"
                aria-describedby={currencyHintId}
              />
              <p className="analyze__hint" id={currencyHintId}>
                {f.currencyHint}
              </p>
            </div>
            <div>
              <label htmlFor={riskId}>{f.riskLabel}</label>
              {decimalInput('risk', riskId, f.riskLabel, fixedRisk, setFixedRisk, riskHintId)}
              <p className="analyze__hint" id={riskHintId}>
                {f.riskHint}
              </p>
            </div>
            <div>
              <label htmlFor={entryId}>{f.entryLabel}</label>
              {decimalInput('entry', entryId, f.entryLabel, entry, setEntry)}
            </div>
            <div>
              <label htmlFor={stopId}>{f.stopLabel}</label>
              {decimalInput('stop', stopId, f.stopLabel, stop, setStop)}
            </div>
          </div>
        </fieldset>

        <fieldset className="analyze__section">
          <legend>{f.screenshotsLegend}</legend>
          <ScreenshotSlots expectedSymbol={symbol.trim()} />
        </fieldset>

        <section className="analyze__summary" aria-labelledby="analyze-summary-heading">
          <h3 id="analyze-summary-heading">{f.summaryHeading}</h3>
          <ul className="analyze__summary-list">
            <li>
              <strong>{f.supplied}</strong>{' '}
              {supplied.length > 0 ? supplied.map((item) => item.code).join(', ') : f.none}
            </li>
            <li>
              <strong>{f.missing}</strong>{' '}
              {missing.length > 0 ? missing.map((item) => item.code).join(', ') : f.none}
            </li>
            <li>
              <strong>{f.riskCalc}</strong>{' '}
              {anyInvalid ? f.riskInvalid : riskInputs ? f.riskReady : f.riskIncomplete}
            </li>
            {/* The last thing read before pressing ANALYSE. Naming Vision's
                availability here without naming its scope would let a user
                reasonably conclude an uploaded chart takes part in the result
                they are about to request. It does not. */}
            <li>
              <strong>{f.screenshotItem}</strong>{' '}
              {vision?.state === 'AVAILABLE_NOW' ? f.screenshotAvailable : f.screenshotSetup}{' '}
              <em className="analyze__scope">{f.screenshotScope}</em>
            </li>
            <li>
              <strong>{f.synthesisItem}</strong>{' '}
              {synthesis?.state === 'AVAILABLE_NOW' ? f.synthesisOn : f.synthesisOff}
            </li>
          </ul>
        </section>

        {readError && <p className="analyze__error">{f.readError(readError)}</p>}
        {error && (
          <p className="analyze__error" role="alert">
            {error}
          </p>
        )}

        {/* Progress is announced, not only drawn (§12).
            The button's label changing is a visual cue only: a screen reader
            user who has moved past the button hears nothing at all. A polite
            live region states the same fact without interrupting, and the
            workspace heading takes focus when the result arrives, so both ends
            of the wait are spoken. */}
        <p className="visually-hidden" role="status" aria-live="polite">
          {busy ? f.busyAnnounce : ''}
        </p>
        <div className="analyze__actions">
          <button type="submit" className="analyze__submit" disabled={!canSubmit}>
            {busy ? f.busy : f.submit}
          </button>
          {busy && onCancel && (
            <button type="button" onClick={onCancel}>
              {t.common.cancel}
            </button>
          )}
          {!ready && !busy && <p className="analyze__hint">{f.submitHint}</p>}
        </div>
      </form>
    </section>
  );
}
