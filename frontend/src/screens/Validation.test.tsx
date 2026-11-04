import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getValidation } from '../api/validation';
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
  await screen.findByRole('heading', { name: 'Bu kurulumda doğrulama' });
  return view;
}

async function open() {
  await userEvent.click(await screen.findByRole('button', { name: /TEST_FIXTURE_FUT/ }));
  await screen.findByRole('tablist', { name: 'Doğrulama bölümleri' });
}

async function openTab(name: string) {
  await userEvent.click(screen.getByRole('tab', { name }));
}

describe('the screen says what this deployment cannot do', () => {
  it('explains that no validation can be computed without verified metadata', async () => {
    await show();

    expect(screen.getByText(/Yeni doğrulama hesaplanamaz/)).toBeVisible();
    expect(screen.getByText(/ARAŞTIRMA, İŞLEM İZNİ DEĞİL/)).toBeVisible();
  });

  it('is read-only: it never posts and offers nothing to run or tune', async () => {
    await show('PRO');
    await open();

    expect(requests.every((r) => r.method === 'GET')).toBe(true);
    for (const verb of [/Çalıştır/i, /Optimize/i, /Doğrulama başlat/i, /En iyi/i]) {
      expect(screen.queryByRole('button', { name: verb })).toBeNull();
    }
  });

  it('shows an honest empty state when nothing was published', async () => {
    await show('BEGINNER', { ...HAPPY, list: list(0) });

    expect(await screen.findByText(/Henüz yayımlanmış bir doğrulama yok/)).toBeVisible();
    expect(screen.queryByRole('list', { name: 'Araştırma karnesi' })).toBeNull();
  });

  it('names PRODUCT_METADATA_UNAVAILABLE only in Pro', async () => {
    await show('PRO');
    expect(screen.getByText(/refusal_code=PRODUCT_METADATA_UNAVAILABLE/)).toBeVisible();
  });
});

describe('the scorecard', () => {
  it('shows seven separate dimensions and no composite score', async () => {
    await show();
    await open();

    const card = screen.getByRole('list', { name: 'Araştırma karnesi' });
    expect(within(card).getAllByRole('heading', { level: 4 })).toHaveLength(7);
    expect(within(card).getByText('Zayıf')).toBeVisible();
    expect(within(card).getAllByText('Yetersiz kanıt')).toHaveLength(6);
    expect(document.body.textContent).not.toMatch(/Toplam puan:|Genel skor|\/ ?100/);
    expect(screen.getByText(/not a claim of profitability/)).toBeVisible();
  });

  it('explains each dimension to a beginner and hides the rule machinery', async () => {
    await show('BEGINNER');
    await open();

    expect(screen.getByText(/Ayarlar biraz değişince sonuç tersine dönüyor mu/)).toBeVisible();
    expect(screen.queryByText(/eksik: sufficient_development_sample/)).toBeNull();
    expect(screen.queryByText(/^Kural:/)).toBeNull();
  });

  it('gives a professional the rule, thresholds, evidence and what is missing', async () => {
    await show('PRO');
    await open();

    expect(screen.getByText('Kural: Rule text for ROBUSTNESS.')).toBeVisible();
    expect(screen.getByText(/eksik: sufficient_development_sample/)).toBeVisible();
    expect(screen.getAllByText(/eşikler: minimum_trades=30/).length).toBe(7);
    expect(screen.getByText(/koşular: DEV=BR-9a5777f9c74f9770c5675d15/)).toBeVisible();
  });

  it('refuses a response that is not the published document', async () => {
    await show('BEGINNER', {
      ...HAPPY,
      detail: { ...detailPayload(), computed: 'RECOMPUTED_ON_REQUEST' },
    });
    await userEvent.click(await screen.findByRole('button', { name: /TEST_FIXTURE_FUT/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/expected schema/);
    expect(screen.queryByRole('list', { name: 'Araştırma karnesi' })).toBeNull();
  });
});

describe('every section is honest about what it has', () => {
  it('labels the holdout sample and withholds an interval it cannot give', async () => {
    await show();
    await open();
    await openTab('Bölümler');

    expect(screen.getAllByText('Yetersiz örneklem').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/fewer than 30 completed trades/).length).toBe(2);
    expect(screen.getByText(/Holdout en son ve bir kez/)).toBeVisible();
  });

  it('says when walk-forward was not run', async () => {
    await show();
    await open();
    await openTab('Walk-forward');

    expect(screen.getByText(/walk-forward değerlendirmesi istenmedi/)).toBeVisible();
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
    await openTab('Rejimler');

    expect(screen.getByText(/Rejim kanıtı yok: REGIME_EVIDENCE_UNAVAILABLE/)).toBeVisible();
    expect(screen.getByText(/yalnızca o ana kadar kapanmış mumlarla/)).toBeVisible();
  });

  it('shows decision-time evidence to a professional', async () => {
    await show('PRO');
    await open();
    await openTab('Rejimler');

    const table = screen.getByRole('table', { name: /Karar anı kanıtı/ });
    expect(within(table).getByText('classified from 4 confirmed 1H candles')).toBeVisible();
  });

  it('marks a small-sample Monte Carlo as description, not evidence, with no best run', async () => {
    await show('PRO', { ...HAPPY, detail: detailPayload({ monte_carlo: MONTE_CARLO_SMALL }) });
    await open();
    await openTab('Monte Carlo');

    expect(screen.getByText(/kanıt değildir/)).toBeVisible();
    expect(screen.getByText(/assumes the trades are exchangeable/)).toBeVisible();
    expect(screen.getByText(/seed=42/)).toBeVisible();
    expect(screen.getByText(/toplam sonuç değişmez/)).toBeVisible();
    expect(document.body.textContent).not.toMatch(/best simulation/i);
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
    await openTab('Gölge karşılaştırması');

    expect(screen.getByText(/Karşılaştırma yapılamadı/)).toBeVisible();
    expect(screen.getByText('CONFIGURATION_MISMATCH: the rule parameters differ')).toBeVisible();
  });

  it('compares decisions with Shadow and calls a touch a touch', async () => {
    await show('BEGINNER', { ...HAPPY, detail: detailPayload({ shadow: SHADOW_COMPARED }) });
    await open();
    await openTab('Gölge karşılaştırması');

    expect(screen.getByText(/level touches, not fills/)).toBeVisible();
    expect(screen.getByText(/bu bir dolum/)).toBeVisible();
    expect(screen.getByText(/Seviye dokunuşu: OBSERVED:TARGET_LEVEL_TOUCHED/)).toBeVisible();
    // The only mention of profit is the statement that none is compared.
    const panel = screen.getByRole('tabpanel');
    expect(panel.textContent).not.toMatch(/P&L|PnL|Gerçekleşen|Net kâr|Toplam kâr/i);
    expect(panel.textContent?.match(/kâr/gi) ?? []).toHaveLength(1);
  });
});

describe('transport', () => {
  it('never turns a hostile identifier into a request', async () => {
    stubApi(HAPPY);

    await expect(getValidation('../../etc/passwd')).rejects.toThrow(/Geçersiz/);
    expect(requests).toHaveLength(0);
    await expect(getValidation(VALIDATION_ID)).resolves.toMatchObject({
      computed: 'PUBLISHED_ON_CREATION',
    });
  });
});
