import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  calendarSchema,
  capabilitiesSchema,
  metadataSchema,
  reviewPageSchema,
} from '../api/sources';
import type { DeploymentResponse } from '../api/deployment';
import { DeploymentContext } from '../components/deploymentContext';
import { setActiveLocale } from '../i18n/locale';
import { englishLeftovers, renderTr } from '../test/i18n';
import { SourcesScreen } from './Sources';

const DEMO_INFO: DeploymentResponse = {
  mode: 'RESEARCH_DEMO',
  synthetic_data: true,
  trust_policy: 'RESEARCH_DEMO',
  synthetic_symbols: ['SYNTH-IDX'],
  disclosure: null,
  limitations: [],
};

/**
 * The source-verification workspace against a stubbed transport (Part 2B).
 *
 * Every payload below is parsed by the real schema first, so a stub that drifts
 * from the backend fails here rather than passing while the product breaks.
 * Most tests are about what the screen must *not* do: offer an approval,
 * call a missing source available, or show a value where none is known.
 */

const CATEGORIES = [
  'MARKET_DATA',
  'CONTRACT_METADATA',
  'OPEN_INTEREST',
  'NEWS',
  'MARKET_BREADTH',
  'SESSION_CALENDAR',
] as const;

const CAPABILITIES = capabilitiesSchema.parse({
  deployment: {
    market_data_provider: 'none',
    real_provider_connected: false,
    simulated_market_data: false,
    calendar_source_composed: false,
    verification_writes: 'LOCAL_OPERATOR_COMMAND_ONLY',
    reviewer_identity: 'OPERATOR_ASSERTION_NOT_AUTHENTICATED',
    financial_use_enabled: false,
  },
  categories: CATEGORIES.map((category) => ({
    category,
    status: 'NOT_CONFIGURED',
    reason: `no provider is configured for ${category}`,
    configured: false,
    licensed: false,
    connected: false,
    available: false,
    fresh: false,
    verified: false,
    adapter_in_build: false,
  })),
  journal: { submissions: 0, approved: 0, rejected: 0, refused: 0, records: 0 },
  server_time: '2026-09-27T10:00:00+00:00',
});

const MARGINS = [
  { name: 'initial_margin', state: 'NOT_REVIEWABLE', value: null, source: null, verified_at: null },
  {
    name: 'maintenance_margin',
    state: 'NOT_REVIEWABLE',
    value: null,
    source: null,
    verified_at: null,
  },
];

const FIELDS_UNKNOWN = [
  { name: 'multiplier', state: 'UNAVAILABLE', value: null, source: null, verified_at: null },
  { name: 'tick_size', state: 'UNAVAILABLE', value: null, source: null, verified_at: null },
  { name: 'tick_value', state: 'NOT_REVIEWABLE', value: null, source: null, verified_at: null },
  { name: 'expiry_date', state: 'UNAVAILABLE', value: null, source: null, verified_at: null },
  ...MARGINS,
];

const CHECKS = {
  source_claims_value: true,
  operator_examined_evidence: true,
  source_authority_assessed: true,
  applicable_to_contract: true,
  applicable_at_market_time: true,
  known_by_requested_time: true,
  current: true,
  financial_use_enabled: false,
};

const RECORD = {
  record_id: 'R1',
  authority: 'EXCHANGE_OFFICIAL',
  reference: 'TEST_FIXTURE_DOC#spec',
  effective_from: '2026-01-01T00:00:00+00:00',
  effective_until: null,
  verified_at: '2026-09-01T13:00:00+00:00',
  known_at: '2026-09-01T14:00:00+00:00',
  corrects: null,
  reviewed_by: 'test-reviewer',
  multiplier: '10',
  tick_size: '0.25',
  expiry_date: null,
};

const USABLE = metadataSchema.parse({
  symbol: 'TEST_FIXTURE_FUT',
  applies_at: '2026-09-27T10:00:00+00:00',
  known_by: '2026-09-27T10:00:00+00:00',
  retrospective: false,
  verdict: 'USABLE',
  reason: 'governed by record R1 (EXCHANGE_OFFICIAL)',
  governing_record: 'R1',
  fields: [
    {
      name: 'multiplier',
      state: 'VERIFIED',
      value: '10',
      source: 'TEST_FIXTURE_DOC#spec',
      verified_at: '2026-09-01T13:00:00+00:00',
    },
    {
      name: 'tick_size',
      state: 'VERIFIED',
      value: '0.25',
      source: 'TEST_FIXTURE_DOC#spec',
      verified_at: '2026-09-01T13:00:00+00:00',
    },
    FIELDS_UNKNOWN[2],
    { name: 'expiry_date', state: 'MISSING', value: null, source: null, verified_at: null },
    ...MARGINS,
  ],
  checks: CHECKS,
  conflicts: [],
  superseded: [],
  records: [RECORD],
  financial_use_enabled: false,
  server_time: '2026-09-27T10:00:00+00:00',
});

const CONFLICTING = metadataSchema.parse({
  ...USABLE,
  verdict: 'CONFLICTING',
  reason: 'records R1 and R2 disagree on multiplier for the same period',
  governing_record: null,
  fields: FIELDS_UNKNOWN,
  checks: { ...CHECKS, current: false },
  conflicts: [
    {
      fact: 'multiplier',
      chosen_record: 'R1',
      chosen_value: '10',
      other_record: 'R2',
      other_value: '100',
      resolution: 'UNRESOLVED: refused, no value chosen',
    },
  ],
  records: [RECORD, { ...RECORD, record_id: 'R2', multiplier: '100' }],
});

const CALENDAR = calendarSchema.parse({
  symbol: 'TEST_FIXTURE_FUT',
  at: '2026-09-27T10:00:00+00:00',
  status: 'UNAVAILABLE',
  reason: 'no verified trading-session calendar is configured',
  source: null,
  source_verified_at: null,
  calendar_source_composed: false,
  server_time: '2026-09-27T10:00:00+00:00',
});

const REVIEWS = reviewPageSchema.parse({
  items: [
    {
      sequence: 1,
      submission_id: 'S1',
      symbol: 'TEST_FIXTURE_FUT',
      fact: 'MULTIPLIER',
      claimed_value: '10',
      reference: 'https://example.test/looks-official.pdf',
      authority: 'SECONDARY',
      effective_from: '2026-01-01T00:00:00+00:00',
      effective_until: null,
      submitted_by: 'op',
      submitted_at: '2026-09-01T12:00:00+00:00',
      origin: 'MANUAL_ENTRY',
      corrects: null,
      recorded_at: '2026-09-01T12:00:01+00:00',
      decision: {
        reviewer: 'Borsa Istanbul Official',
        reviewer_identity: 'OPERATOR_ASSERTION_NOT_AUTHENTICATED',
        decided_at: '2026-09-01T13:00:00+00:00',
        outcome: 'APPROVED',
        document_checked: true,
        note: '',
        result: 'REFUSED',
        refusal_code: 'NOT_AN_AUTHORITATIVE_SOURCE',
        recorded_at: '2026-09-01T13:00:01+00:00',
      },
    },
  ],
  total: 1,
  next_after: null,
  server_time: '2026-09-27T10:00:00+00:00',
});

interface Routes {
  capabilities?: unknown;
  metadata?: unknown;
  calendar?: unknown;
  reviews?: unknown;
}

const requests: { path: string; method: string }[] = [];

function stubApi(routes: Routes) {
  requests.length = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    requests.push({ path, method: init?.method ?? 'GET' });
    const payload = path.includes('/capabilities')
      ? routes.capabilities
      : path.includes('/metadata/')
        ? routes.metadata
        : path.includes('/calendar/')
          ? routes.calendar
          : path.includes('/reviews')
            ? routes.reviews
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

const HAPPY: Routes = {
  capabilities: CAPABILITIES,
  metadata: USABLE,
  calendar: CALENDAR,
  reviews: REVIEWS,
};

afterEach(() => {
  vi.unstubAllGlobals();
  setActiveLocale('en');
});

async function show(mode: 'BEGINNER' | 'PRO' = 'BEGINNER', routes: Routes = HAPPY) {
  stubApi(routes);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <SourcesScreen mode={mode} onBack={() => undefined} />
    </QueryClientProvider>,
  );
  await screen.findByRole('heading', { name: 'This deployment' });
  return view;
}

async function openTab(name: string) {
  await userEvent.click(screen.getByRole('tab', { name }));
}

async function query(symbol: string) {
  await userEvent.type(screen.getByLabelText('Contract symbol'), symbol);
  await userEvent.click(screen.getByRole('button', { name: 'Look up' }));
}

describe('the workspace says what is not here', () => {
  it('states that no real provider is connected and financial use is off', async () => {
    await show();

    expect(screen.getByText(/No real exchange data provider is connected/)).toBeVisible();
    expect(screen.getByText('Not connected')).toBeVisible();
    // Financial use of verified records is off: stated in product language.
    expect(
      screen.getByText('Verified records used in calculations').nextElementSibling,
    ).toHaveTextContent('No');
    expect(screen.getByText('None — features that price positions are refused')).toBeVisible();
    expect(document.body.textContent).not.toMatch(/market_data_provider=|verification_writes=/);
  });

  it('presents the demo accurately: test-fixture information, never verified', async () => {
    stubApi(HAPPY);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <DeploymentContext.Provider value={{ kind: 'demo', info: DEMO_INFO }}>
          <SourcesScreen mode="BEGINNER" onBack={() => undefined} />
        </DeploymentContext.Provider>
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: 'This deployment' });

    expect(screen.getByText('Verified contract records').nextElementSibling).toHaveTextContent('0');
    expect(
      screen.getByText('Test fixture for SYNTH-* only, never labelled verified'),
    ).toBeVisible();
    expect(screen.getByText(/invented test-fixture contract information/)).toBeVisible();
    expect(document.body.textContent).not.toMatch(/DISABLED/);
  });

  it('keeps raw codes and operator commands in technical details in Pro', async () => {
    await show('PRO');
    expect(screen.getByText('LOCAL_OPERATOR_COMMAND_ONLY').closest('details')).not.toBeNull();
    await openTab('Sources');
    expect(screen.getAllByText('No provider is configured for Session calendar.')).toHaveLength(1);
    expect(
      screen.getByText(/no provider is configured for SESSION_CALENDAR/).closest('details'),
    ).not.toBeNull();
    await openTab('Review history');
    await screen.findByText(/reviewer \(asserted\)/);
    expect(screen.getByText(/python -m app\.operator/).closest('details')).not.toBeNull();
    expect(
      screen.getByText(
        /Verification is recorded by a local operator command, not from this screen/,
      ),
    ).toBeInTheDocument();
  });

  it('lists every external category as not configured, never available', async () => {
    await show();

    const list = screen.getByRole('heading', { name: /Sources currently unavailable/ })
      .parentElement as HTMLElement;
    expect(within(list).getAllByText('Not configured')).toHaveLength(6);
    expect(document.body.textContent).not.toMatch(/\bAvailable\b/);
  });

  it('explains price data versus contract facts to a beginner', async () => {
    await show('BEGINNER');

    expect(screen.getByText(/Price data and contract metadata are different things/)).toBeVisible();
    expect(screen.getByText(/Without a session calendar there is no session claim/)).toBeVisible();
    expect(screen.getByText(/No live exchange price is shown,/)).toBeVisible();
  });

  it('refuses a response that claims a real provider is connected', async () => {
    stubApi({
      ...HAPPY,
      capabilities: {
        ...CAPABILITIES,
        deployment: { ...CAPABILITIES.deployment, real_provider_connected: true },
      },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <SourcesScreen mode="BEGINNER" onBack={() => undefined} />
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(/expected schema/);
    expect(screen.queryByText('Not connected')).not.toBeInTheDocument();
  });
});

describe('nothing on this screen can approve or write', () => {
  it('offers no verify, approve or publish control in any tab or mode', async () => {
    for (const mode of ['BEGINNER', 'PRO'] as const) {
      const view = await show(mode);
      for (const tab of ['Overview', 'Sources', 'Contract metadata', 'Session calendar']) {
        await openTab(tab);
        for (const button of screen.getAllByRole('button')) {
          expect(button.textContent).not.toMatch(
            /onayla|doğrula|verify|approve|yayımla|publish|confirm|submit/i,
          );
        }
      }
      view.unmount();
    }
  });

  it('makes only GET requests, even after querying', async () => {
    await show('PRO');
    await openTab('Contract metadata');
    await query('TEST_FIXTURE_FUT');
    await screen.findByText('A verified record applies');

    expect(requests.length).toBeGreaterThan(1);
    expect(new Set(requests.map((r) => r.method))).toEqual(new Set(['GET']));
  });

  it('explains the operator process where a person would look for a button', async () => {
    await show('BEGINNER');
    await openTab('Review history');

    expect(await screen.findByText(/no approval can be given from the browser/)).toBeVisible();
    expect(
      screen.getByText(/Information uploaded by CSV is never treated as verified/),
    ).toBeVisible();
  });
});

describe('contract facts', () => {
  it('shows the same verdict in both modes and the evidence only in Pro', async () => {
    const beginner = await show('BEGINNER');
    await openTab('Contract metadata');
    await query('TEST_FIXTURE_FUT');
    expect(await screen.findByText('A verified record applies')).toBeVisible();
    expect(screen.queryByText(/TEST_FIXTURE_DOC#spec/)).not.toBeInTheDocument();
    beginner.unmount();

    await show('PRO');
    await openTab('Contract metadata');
    await query('TEST_FIXTURE_FUT');
    expect(await screen.findByText('A verified record applies')).toBeVisible();
    expect(screen.getAllByText(/TEST_FIXTURE_DOC#spec/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Usable in financial calculations/).textContent).toMatch(/No/);
  });

  it('never shows a value for an unknown field and never says financially approved', async () => {
    await show('PRO', { ...HAPPY, metadata: CONFLICTING });
    await openTab('Contract metadata');
    await query('TEST_FIXTURE_FUT');

    expect(await screen.findByText(/Sources conflict/)).toBeVisible();
    const table = screen.getAllByRole('table')[0] as HTMLElement;
    expect(within(table).getAllByText('Unknown').length).toBe(3);
    expect(within(table).queryByText('100')).not.toBeInTheDocument();
    expect(screen.getByRole('note', { name: 'Source conflicts' })).toHaveTextContent('R2 = 100');
    expect(document.body.textContent).not.toMatch(/financially approved|finansal olarak onay/i);
  });

  it('refuses a hostile symbol before any request is made', async () => {
    await show();
    await openTab('Contract metadata');
    const before = requests.length;
    await query('../../etc/passwd');

    expect(screen.getByRole('alert')).toHaveTextContent(/only letters, digits/);
    expect(requests.length).toBe(before);
  });
});

describe('calendar and review history', () => {
  it('says a session is unknown without a verified calendar', async () => {
    await show();
    await openTab('Session calendar');
    await query('TEST_FIXTURE_FUT');

    expect(await screen.findByText(/Unknown — no verified calendar/)).toBeVisible();
    expect(screen.getByText(/never guesses them/)).toBeVisible();
  });

  it('shows a reviewer name as an assertion and the refusal code', async () => {
    await show('PRO');
    await openTab('Review history');

    expect(await screen.findByText(/reviewer \(asserted\): Borsa Istanbul Official/)).toBeVisible();
    expect(screen.getByText('NOT_AN_AUTHORITATIVE_SOURCE')).toBeVisible();
    expect(screen.getByText(/Secondary source \(not authoritative\)/)).toBeVisible();
    expect(screen.getByText(/OPERATOR_ASSERTION_NOT_AUTHENTICATED/)).toBeVisible();
  });
});

describe('keyboard', () => {
  it('moves selection and focus across the tabs with arrows, Home and End', async () => {
    await show();
    const first = screen.getByRole('tab', { name: 'Overview' });
    first.focus();

    await userEvent.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Sources' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Sources' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Review history' })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(first).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Review history' })).toHaveFocus();

    const tabbable = screen.getAllByRole('tab').filter((tab) => tab.tabIndex === 0);
    expect(tabbable).toHaveLength(1);
  });

  it('announces state politely', async () => {
    await show();

    expect(screen.getByRole('status')).toHaveTextContent(/No real data provider is connected/);
  });
});

describe('ordering', () => {
  it('never lets an older, slower answer replace the newer query on screen', async () => {
    const slowOld = { ...USABLE, symbol: 'OLD_SLOW' };
    const fastNew = { ...CONFLICTING, symbol: 'NEW_FAST' };
    let releaseOld: () => void = () => undefined;
    const oldGate = new Promise<void>((resolve) => {
      releaseOld = resolve;
    });
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const path = String(input);
      let payload: unknown = CAPABILITIES;
      if (path.includes('/metadata/OLD_SLOW')) {
        await oldGate;
        payload = slowOld;
      } else if (path.includes('/metadata/NEW_FAST')) {
        payload = fastNew;
      }
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <SourcesScreen mode="BEGINNER" onBack={() => undefined} />
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: 'This deployment' });
    await openTab('Contract metadata');

    await query('OLD_SLOW');
    const input = screen.getByLabelText('Contract symbol');
    await userEvent.clear(input);
    await query('NEW_FAST');
    expect(await screen.findByRole('heading', { name: 'NEW_FAST' })).toBeVisible();
    releaseOld();
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.getByRole('heading', { name: 'NEW_FAST' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'OLD_SLOW' })).not.toBeInTheDocument();
    expect(screen.getByText(/Sources conflict/)).toBeVisible();
  });
});

describe('Turkish', () => {
  async function showTr(mode: 'BEGINNER' | 'PRO') {
    stubApi(HAPPY);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = renderTr(
      <QueryClientProvider client={client}>
        <DeploymentContext.Provider value={{ kind: 'demo', info: DEMO_INFO }}>
          <SourcesScreen mode={mode} onBack={() => undefined} />
        </DeploymentContext.Provider>
      </QueryClientProvider>,
    );
    await screen.findByRole('heading', { name: 'Bu kurulum' });
    return view;
  }

  it('renders every tab in Turkish with no English left over', async () => {
    for (const mode of ['BEGINNER', 'PRO'] as const) {
      const { container, unmount } = await showTr(mode);
      expect(screen.getByRole('heading', { name: 'Veri Kaynakları' })).toBeInTheDocument();
      expect(screen.getByText('Bağlı değil')).toBeInTheDocument();
      expect(englishLeftovers(container)).toEqual([]);

      await openTab('Kaynaklar');
      expect(screen.getAllByText('Yapılandırılmadı').length).toBe(6);
      expect(englishLeftovers(container)).toEqual([]);

      await openTab('Sözleşme bilgileri');
      await userEvent.type(screen.getByLabelText('Sözleşme sembolü'), 'TEST_FIXTURE_FUT');
      await userEvent.click(screen.getByRole('button', { name: 'Sorgula' }));
      expect(await screen.findByText('Doğrulanmış bir kayıt geçerli')).toBeInTheDocument();
      expect(englishLeftovers(container)).toEqual([]);

      await openTab('Seans takvimi');
      await userEvent.type(screen.getByLabelText('Sözleşme sembolü'), 'TEST_FIXTURE_FUT');
      await userEvent.click(screen.getByRole('button', { name: 'Sorgula' }));
      expect(await screen.findByText('Bilinmiyor — doğrulanmış takvim yok')).toBeInTheDocument();
      expect(englishLeftovers(container)).toEqual([]);

      await openTab('İnceleme geçmişi');
      expect(
        await screen.findByText(/inceleyen \(beyan\): Borsa Istanbul Official/),
      ).toBeInTheDocument();
      expect(englishLeftovers(container)).toEqual([]);
      unmount();
    }
  });

  it('shows a load failure in Turkish, keeping the server text as a diagnostic', async () => {
    stubApi({});
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = renderTr(
      <QueryClientProvider client={client}>
        <SourcesScreen mode="BEGINNER" />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(/Kaynak durumu yüklenemedi/);
    expect(englishLeftovers(container)).toEqual([]);
  });
});
