import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getValidation } from '../api/validation';
import { setActiveLocale } from '../i18n/locale';
import { englishLeftovers, renderTr } from '../test/i18n';
import {
  capability,
  detailPayload,
  list,
  MONTE_CARLO_SMALL,
  SHADOW_COMPARED,
  VALIDATION_ID,
} from '../test/validationDto';
import { ValidationScreen } from './Validation';

/**
 * The research scorecard against a stubbed transport (Part 2).
 *
 * Most tests are about what the screen must *not* do: offer to run or tune a
 * validation, collapse seven dimensions into one score, show a profit where
 * the backend withheld one, or read a level touch as a fill.
 */

interface Routes {
  capability?: unknown;
  list?: unknown;
  detail?: unknown;
}

const requests: { path: string; method: string }[] = [];

function stubApi(routes: Routes) {
  requests.length = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    requests.push({ path, method: init?.method ?? 'GET' });
    const payload = path.endsWith('/validation/capability')
      ? routes.capability
      : path.includes('/validation/runs?')
        ? routes.list
        : path.includes('/validation/runs/')
          ? routes.detail
          : undefined;
    if (payload === undefined) {
      return new Response(JSON.stringify({ detail: 'not stubbed' }), { status: 404 });
    }
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const HAPPY: Routes = { capability: capability(false), list: list(1), detail: detailPayload() };

async function show(mode: 'BEGINNER' | 'PRO' = 'BEGINNER', routes: Routes = HAPPY) {
  stubApi(routes);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <ValidationScreen mode={mode} onBack={() => undefined} />
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { name: 'Validation in this deployment' });
  return view;
}

async function open() {
  await userEvent.click(await screen.findByRole('button', { name: /TEST_FIXTURE_FUT/ }));
  await screen.findByRole('tablist', { name: 'Validation sections' });
}

async function openTab(name: string) {
  await userEvent.click(screen.getByRole('tab', { name }));
}

describe('the screen says what this deployment cannot do', () => {
  it('explains that no validation can be computed without verified metadata', async () => {
    await show();

    expect(screen.getByText(/No new validation can be computed/)).toBeVisible();
    expect(screen.getByText(/research, not permission to trade/i)).toBeVisible();
  });

  it('is read-only: it never posts and offers nothing to run or tune', async () => {
    await show('PRO');
    await open();

    expect(requests.every((r) => r.method === 'GET')).toBe(true);
    for (const verb of [/\bRun\b/i, /Optimi[sz]e/i, /Start validation/i, /\bBest\b/i]) {
      expect(screen.queryByRole('button', { name: verb })).toBeNull();
    }
  });

  it('shows an honest empty state when nothing was published', async () => {
    await show('BEGINNER', { ...HAPPY, list: list(0) });

    expect(await screen.findByText(/No validation has been published yet/)).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Research scorecard' })).toBeNull();
  });

  it('names PRODUCT_METADATA_UNAVAILABLE only in Pro, as a readable fact', async () => {
    await show('PRO');
    const code = screen.getByText('PRODUCT_METADATA_UNAVAILABLE');
    expect(code).toBeVisible();
    expect(code.closest('dd')?.previousElementSibling).toHaveTextContent('Refusal code');
    // No key=value dump.
    expect(document.body.textContent).not.toMatch(/refusal_code=|max_runs=/);
  });

  it('keeps the refusal code out of the beginner view', async () => {
    await show('BEGINNER');
    expect(screen.queryByText('PRODUCT_METADATA_UNAVAILABLE')).toBeNull();
    expect(document.body.textContent).not.toMatch(/only through the API/);
  });

  it('lists published validations as a table with readable columns', async () => {
    await show('BEGINNER');
    const table = await screen.findByRole('table', { name: /Published validations/ });
    for (const column of ['Symbol', 'Strategy', 'Holdout trades', 'Published']) {
      expect(within(table).getByRole('columnheader', { name: column })).toBeInTheDocument();
    }
    expect(within(table).getByRole('cell', { name: '12' })).toBeInTheDocument();
  });
});

describe('the scorecard', () => {
  it('shows seven separate dimensions and no composite score', async () => {
    await show();
    await open();

    const card = screen.getByRole('list', { name: 'Research scorecard' });
    expect(within(card).getAllByRole('heading', { level: 4 })).toHaveLength(7);
    expect(within(card).getByText('Weak')).toBeVisible();
    expect(within(card).getAllByText('Insufficient evidence')).toHaveLength(6);
    expect(document.body.textContent).not.toMatch(
      /Toplam puan:|Genel skor|Total score:|Overall score:|Composite score:|\/ ?100/,
    );
    // The scorecard's own statement, not only the banner's.
    expect(
      within(card.parentElement as HTMLElement).getByText(/A status describes research evidence/),
    ).toBeVisible();
  });

  it('explains each dimension to a beginner and hides the rule machinery', async () => {
    await show('BEGINNER');
    await open();

    expect(screen.getByText(/Does the result reverse when settings change slightly/)).toBeVisible();
    expect(screen.queryByText('sufficient_development_sample')).toBeNull();
    expect(screen.queryByText('Rule')).toBeNull();
    // Insufficient evidence is explained as a legitimate outcome.
    expect(screen.getByText(/legitimate research outcome/)).toBeVisible();
  });

  it('gives a professional the rule, thresholds, evidence and what is missing', async () => {
    await show('PRO');
    await open();

    expect(screen.getByText('Rule text for ROBUSTNESS.')).toBeVisible();
    expect(screen.getByText('sufficient_development_sample')).toBeVisible();
    expect(screen.getAllByText('minimum_trades = 30').length).toBe(7);
    expect(screen.getByText(/DEV: BR-9a5777f9c74f9770c5675d15/)).toBeVisible();
  });

  it('refuses a response that is not the published document', async () => {
    await show('BEGINNER', {
      ...HAPPY,
      detail: { ...detailPayload(), computed: 'RECOMPUTED_ON_REQUEST' },
    });
    await userEvent.click(await screen.findByRole('button', { name: /TEST_FIXTURE_FUT/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/expected schema/);
    expect(screen.queryByRole('list', { name: 'Research scorecard' })).toBeNull();
  });
});

describe('every section is honest about what it has', () => {
  it('labels the holdout sample and withholds an interval it cannot give', async () => {
    await show();
    await open();
    await openTab('Partitions');

    expect(screen.getAllByText('Insufficient sample').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/fewer than 30 completed trades/).length).toBe(2);
    expect(screen.getByText(/The holdout is evaluated last and once/)).toBeVisible();
  });

  it('says when walk-forward was not run', async () => {
    await show();
    await open();
    await openTab('Walk-forward');

    expect(screen.getByText(/No walk-forward evaluation was requested/)).toBeVisible();
  });

  it('states why a regime is unknown instead of guessing one', async () => {
    await show('BEGINNER', {
      ...HAPPY,
      detail: detailPayload({
        regime_timeframe: null,
        regime_unavailable:
          'REGIME_EVIDENCE_UNAVAILABLE: the dataset holds no 1D candles, the timeframe the analysis reads its regime from',
        decision_regimes: [],
      }),
    });
    await open();
    await openTab('Regimes');

    expect(screen.getByText(/No regime evidence/)).toBeVisible();
    expect(screen.getByText(/REGIME_EVIDENCE_UNAVAILABLE/)).toBeVisible();
    expect(screen.getByText(/using only candles closed by then/)).toBeVisible();
  });

  it('shows decision-time evidence to a professional', async () => {
    await show('PRO');
    await open();
    await openTab('Regimes');

    const table = screen.getByRole('table', { name: /Decision-time evidence/ });
    expect(within(table).getByText('classified from 4 confirmed 1H candles')).toBeVisible();
  });

  it('marks a small-sample Monte Carlo as description, not evidence, with no best run', async () => {
    await show('PRO', { ...HAPPY, detail: detailPayload({ monte_carlo: MONTE_CARLO_SMALL }) });
    await open();
    await openTab('Monte Carlo');

    expect(screen.getByText(/it is not evidence/)).toBeVisible();
    expect(screen.getByText(/assumes the trades are exchangeable/)).toBeVisible();
    expect(screen.getByText('Seed').nextElementSibling).toHaveTextContent('42');
    expect(screen.getByText(/does not change the total result/)).toBeVisible();
    // The caption denies a "best simulation"; no row may present one.
    const rows = screen.getAllByRole('rowheader').map((cell) => cell.textContent ?? '');
    expect(rows.some((name) => /best/i.test(name))).toBe(false);
    expect(
      screen.getByText(/no “best simulation” is shown|no "best simulation" is shown/),
    ).toBeVisible();
  });

  it('explains an incompatible Shadow run instead of comparing it', async () => {
    await show('BEGINNER', {
      ...HAPPY,
      detail: detailPayload({
        shadow: {
          available: false,
          reasons: ['CONFIGURATION_MISMATCH: the rule parameters differ'],
          comparison: null,
        },
      }),
    });
    await open();
    await openTab('Shadow comparison');

    expect(screen.getByText(/The comparison could not be made/)).toBeVisible();
    expect(screen.getByText('CONFIGURATION_MISMATCH: the rule parameters differ')).toBeVisible();
  });

  it('compares decisions with Shadow and calls a touch a touch', async () => {
    await show('BEGINNER', { ...HAPPY, detail: detailPayload({ shadow: SHADOW_COMPARED }) });
    await open();
    await openTab('Shadow comparison');

    expect(screen.getByText(/level touches, not fills/)).toBeVisible();
    expect(screen.getByText(/that is not an executed/)).toBeVisible();
    expect(screen.getByText(/Level touch: OBSERVED:TARGET_LEVEL_TOUCHED/)).toBeVisible();
    // The only mention of profit is the statement that none is compared.
    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).not.toMatch(
      /P&L|PnL|Realized (gross|net|P)|Net profit|Total profit/i,
    );
    expect(panel.textContent?.match(/profit/gi) ?? []).toHaveLength(1);
  });
});

describe('transport', () => {
  it('never turns a hostile identifier into a request', async () => {
    stubApi(HAPPY);

    await expect(getValidation('../../etc/passwd')).rejects.toThrow(/Invalid/);
    expect(requests).toHaveLength(0);
    await expect(getValidation(VALIDATION_ID)).resolves.toMatchObject({
      computed: 'PUBLISHED_ON_CREATION',
    });
  });
});

describe('in Turkish', () => {
  afterEach(() => setActiveLocale('en'));

  it('reads an INSUFFICIENT_EVIDENCE validation as a legitimate outcome, with no English leftovers', async () => {
    stubApi({ ...HAPPY, detail: detailPayload({ monte_carlo: MONTE_CARLO_SMALL }) });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = renderTr(
      <QueryClientProvider client={client}>
        <ValidationScreen mode="BEGINNER" />
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: 'Bu kurulumda doğrulama' });
    expect(screen.getByText(/Yeni doğrulama hesaplanamaz/)).toBeVisible();
    expect(await screen.findByRole('table', { name: /Yayımlanmış doğrulamalar/ })).toBeVisible();
    expect(englishLeftovers(container)).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: /TEST_FIXTURE_FUT/ }));
    const card = await screen.findByRole('list', { name: 'Araştırma değerlendirme tablosu' });
    expect(within(card).getAllByText('Yetersiz Kanıt')).toHaveLength(6);
    expect(within(card).getByText('Zayıf')).toBeVisible();
    expect(screen.getByText(/geçerli bir araştırma sonucudur/)).toBeVisible();
    expect(englishLeftovers(container)).toEqual([]);

    for (const tab of ['Dönemler', 'Piyasa rejimleri', 'Monte Carlo', 'Sağlamlık']) {
      await userEvent.click(screen.getByRole('tab', { name: tab }));
      expect(englishLeftovers(container), tab).toEqual([]);
    }
    await userEvent.click(screen.getByRole('tab', { name: 'Monte Carlo' }));
    expect(screen.getByText(/kanıt değildir/)).toBeVisible();
  });
});
