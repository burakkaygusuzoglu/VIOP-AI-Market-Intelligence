import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisRequestPayload } from '../api/analysis';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { LocaleProvider } from '../i18n';
import { setActiveLocale } from '../i18n/locale';
import { englishLeftovers, renderTr } from '../test/i18n';
import { AnalyzeMarket } from './AnalyzeMarket';

/**
 * The analyze screen's progress announcement (§12).
 *
 * Measured in a real browser before this existed: pressing Analyse changed the
 * submit button's label to "Analiz ediliyor..." and nothing else. That is a
 * visual cue only - a screen-reader user who had moved past the button heard
 * nothing at all for the whole wait, and nothing when it ended.
 *
 * The fix is a polite live region here for the start, and focus moving to the
 * result heading for the finish (see AnalysisWorkspace.test.tsx), so both ends
 * of the wait are spoken.
 */

function show(busy: boolean) {
  return render(
    <AnalyzeMarket onAnalyse={() => {}} onCancel={() => {}} busy={busy} error={null} />,
  );
}

describe('progress is announced, not only drawn', () => {
  it('says nothing while the form is idle', () => {
    show(false);

    expect(screen.getByRole('status')).toHaveTextContent('');
  });

  it('announces politely once analysis starts', () => {
    show(true);

    const status = screen.getByRole('status');

    expect(status).toHaveTextContent(/analysing/i);
    expect(status).toHaveAttribute('aria-live', 'polite');
  });

  it('does not interrupt with an assertive announcement', () => {
    show(true);

    expect(screen.getByRole('status')).not.toHaveAttribute('aria-live', 'assertive');
  });

  it('keeps the announcement out of the visual layout', () => {
    show(true);

    expect(screen.getByRole('status')).toHaveClass('visually-hidden');
  });

  it('still labels the button for sighted users', () => {
    show(true);

    expect(screen.getByRole('button', { name: /analysing/i })).toBeDisabled();
  });
});

// ----------------------------------------------------------------------
// Language: Turkish copy, and numbers read in the language they were typed
// ----------------------------------------------------------------------

describe('the form in Turkish', () => {
  afterEach(() => setActiveLocale('en'));

  it('renders every label in Turkish with no English left over', () => {
    const { container } = renderTr(
      <AnalyzeMarket onAnalyse={() => {}} onCancel={() => {}} busy={false} error={null} />,
    );

    expect(screen.getByRole('heading', { name: 'Piyasa Analizi' })).toBeInTheDocument();
    expect(screen.getByLabelText('Sözleşme / sembol')).toBeInTheDocument();
    expect(screen.getByLabelText('1H (Yön eğilimi) CSV dosyası')).toBeInTheDocument();
    expect(screen.getByLabelText('Planlanan giriş')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ANALİZ ET' })).toBeDisabled();
    expect(englishLeftovers(container)).toEqual([]);
  });

  it('announces progress in Turkish', () => {
    renderTr(<AnalyzeMarket onAnalyse={() => {}} onCancel={() => {}} busy error={null} />);

    expect(screen.getByRole('status')).toHaveTextContent('Analiz ediliyor, lütfen bekleyin.');
    expect(screen.getByRole('button', { name: 'İptal' })).toBeInTheDocument();
  });
});

describe('decimal inputs', () => {
  afterEach(() => setActiveLocale('en'));

  const csv = () =>
    new File(
      ['open_time,open,high,low,close,volume\n2026-03-02T10:00:00Z,1,2,0.5,1.5,10\n'],
      '1H.csv',
      {
        type: 'text/csv',
      },
    );

  async function fill(
    user: ReturnType<typeof userEvent.setup>,
    labels: {
      symbol: string;
      file: string;
      equity: string;
      risk: string;
      entry: string;
      stop: string;
    },
    values: { equity: string; risk: string; entry: string; stop: string },
  ) {
    await user.type(screen.getByLabelText(labels.symbol), 'SYNTH-IDX');
    await user.upload(screen.getByLabelText(labels.file), csv());
    await waitFor(() => expect(screen.getByText('1H.csv')).toBeInTheDocument());
    await user.type(screen.getByLabelText(labels.equity), values.equity);
    await user.type(screen.getByLabelText(labels.risk), values.risk);
    await user.type(screen.getByLabelText(labels.entry), values.entry);
    await user.type(screen.getByLabelText(labels.stop), values.stop);
  }

  it('sends canonical decimals for Turkish-formatted numbers', async () => {
    const user = userEvent.setup();
    const onAnalyse = vi.fn();
    renderTr(<AnalyzeMarket onAnalyse={onAnalyse} busy={false} error={null} />);

    await fill(
      user,
      {
        symbol: 'Sözleşme / sembol',
        file: '1H (Yön eğilimi) CSV dosyası',
        equity: 'Hesap bakiyesi',
        risk: 'İşlem başına risk',
        entry: 'Planlanan giriş',
        stop: 'Zarar durdur (stop)',
      },
      { equity: '1.000.000', risk: '1.000,5', entry: '1077,5', stop: '1067,25' },
    );
    await user.click(screen.getByRole('button', { name: 'ANALİZ ET' }));

    expect(onAnalyse).toHaveBeenCalledTimes(1);
    const payload = onAnalyse.mock.calls[0]?.[0] as AnalysisRequestPayload;
    expect(payload.account?.equity).toBe('1000000');
    expect(payload.risk).toEqual({ mode: 'FIXED', fixed_risk: '1000.5' });
    expect(payload.entry_price).toBe('1077.5');
    expect(payload.stop_price).toBe('1067.25');
  });

  it('sends the same canonical values for English-formatted numbers', async () => {
    const user = userEvent.setup();
    const onAnalyse = vi.fn();
    render(<AnalyzeMarket onAnalyse={onAnalyse} busy={false} error={null} />);

    await fill(
      user,
      {
        symbol: 'Contract / symbol',
        file: '1H (Bias) CSV file',
        equity: 'Account balance',
        risk: 'Risk per trade',
        entry: 'Planned entry',
        stop: 'Stop',
      },
      { equity: '100,000', risk: '1,000.5', entry: '1077.5', stop: '1067.25' },
    );
    await user.click(screen.getByRole('button', { name: 'ANALYSE' }));

    const payload = onAnalyse.mock.calls[0]?.[0] as AnalysisRequestPayload;
    expect(payload.account?.equity).toBe('100000');
    expect(payload.risk).toEqual({ mode: 'FIXED', fixed_risk: '1000.5' });
    expect(payload.entry_price).toBe('1077.5');
    expect(payload.stop_price).toBe('1067.25');
  });

  it('refuses an ambiguous number with a localized message instead of guessing', async () => {
    const user = userEvent.setup();
    const onAnalyse = vi.fn();
    renderTr(<AnalyzeMarket onAnalyse={onAnalyse} busy={false} error={null} />);

    await fill(
      user,
      {
        symbol: 'Sözleşme / sembol',
        file: '1H (Yön eğilimi) CSV dosyası',
        equity: 'Hesap bakiyesi',
        risk: 'İşlem başına risk',
        entry: 'Planlanan giriş',
        stop: 'Zarar durdur (stop)',
      },
      // `1.500` is fifteen hundred to a Turkish reader and 1.5 when pasted.
      { equity: '100000', risk: '1000', entry: '1.500', stop: '1490' },
    );
    await user.click(screen.getByRole('button', { name: 'ANALİZ ET' }));

    expect(onAnalyse).not.toHaveBeenCalled();
    const entry = screen.getByLabelText('Planlanan giriş');
    expect(entry).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/^Planlanan giriş: bir sayı girin/)).toBeInTheDocument();
  });
});

describe('the same operation in either language', () => {
  afterEach(() => setActiveLocale('en'));

  const csv = () =>
    new File(
      ['open_time,open,high,low,close,volume\n2026-03-02T10:00:00Z,1,2,0.5,1.5,10\n'],
      '1H.csv',
      { type: 'text/csv' },
    );

  async function fillEnglish(user: ReturnType<typeof userEvent.setup>) {
    await user.type(screen.getByLabelText('Contract / symbol'), 'SYNTH-IDX');
    await user.upload(screen.getByLabelText('1H (Bias) CSV file'), csv());
    await waitFor(() => expect(screen.getByText('1H.csv')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Account balance'), '100000');
    await user.type(screen.getByLabelText('Risk per trade'), '1000');
  }

  it('keeps typed values when the language changes mid-edit, and submits the identical payload', async () => {
    const user = userEvent.setup();
    const english = vi.fn();
    const first = render(
      <LocaleProvider initial="en">
        <LanguageSwitcher />
        <AnalyzeMarket onAnalyse={english} busy={false} error={null} />
      </LocaleProvider>,
    );
    await fillEnglish(user);
    await user.type(screen.getByLabelText('Planned entry'), '1077.5');
    await user.type(screen.getByLabelText('Stop'), '1067.25');
    await user.click(screen.getByRole('button', { name: 'ANALYSE' }));
    const reference = english.mock.calls[0]?.[0] as AnalysisRequestPayload;
    first.unmount();

    const switched = vi.fn();
    render(
      <LocaleProvider initial="en">
        <LanguageSwitcher />
        <AnalyzeMarket onAnalyse={switched} busy={false} error={null} />
      </LocaleProvider>,
    );
    await fillEnglish(user);
    await user.type(screen.getByLabelText('Planned entry'), '1077.5');
    // Switch to Turkish in the middle of the form.
    await user.click(screen.getByRole('radio', { name: 'Türkçe' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'ANALİZ ET' })).toBeInTheDocument(),
    );
    // Everything typed so far is still there, unchanged.
    expect(screen.getByLabelText('Sözleşme / sembol')).toHaveValue('SYNTH-IDX');
    expect(screen.getByLabelText('Hesap bakiyesi')).toHaveValue('100000');
    expect(screen.getByLabelText('Planlanan giriş')).toHaveValue('1077.5');
    expect(screen.getByText('1H.csv')).toBeInTheDocument();
    // The rest is typed the Turkish way.
    await user.type(screen.getByLabelText('Zarar durdur (stop)'), '1067,25');
    await user.click(screen.getByRole('button', { name: 'ANALİZ ET' }));

    const payload = switched.mock.calls[0]?.[0] as AnalysisRequestPayload;
    expect(payload).toEqual(reference);
    expect(JSON.stringify(payload)).toBe(JSON.stringify(reference));
  });
});
