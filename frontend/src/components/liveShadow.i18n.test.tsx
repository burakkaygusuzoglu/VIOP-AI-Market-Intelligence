import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shadowCapabilitySchema, shadowRunSchema, type ShadowCapabilityDto } from '../api/shadow';
import { setActiveLocale } from '../i18n/locale';
import { LiveScreen } from '../screens/Live';
import { ShadowScreen } from '../screens/Shadow';
import { englishLeftovers, renderTr } from '../test/i18n';
import {
  SESSION_A,
  capabilityDto,
  entryDto,
  envelopeDto,
  pageDto,
  sessionDto,
  sourceDto,
} from '../test/liveDto';

/**
 * Live Simulation and Shadow Mode in Turkish, both switched off and switched
 * on, and the polite announcement of newly confirmed candles.
 */

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this);
  }
  close() {}
  emit(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) } as MessageEvent<string>);
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function stub(handler: (url: string, method: string) => Response): string[] {
  const urls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      urls.push(url);
      return handler(url, init?.method ?? 'GET');
    }),
  );
  return urls;
}

const RUN = `SR-${'a'.repeat(24)}`;

function shadowCapability(overrides: Partial<ShadowCapabilityDto> = {}): ShadowCapabilityDto {
  return shadowCapabilitySchema.parse({
    available: true,
    reason: 'observing simulated historical streams; no order path exists',
    provenance: 'SIMULATED_HISTORICAL_STREAM',
    market_currency: 'HISTORICAL',
    financial_metadata_available: false,
    execution_enabled: false,
    strategies: [{ strategy_id: 'ema-crossover-atr', versions: ['1.0.0'] }],
    limits: {
      max_runs: 4,
      max_observations: 5000,
      max_journal_page: 100,
      max_outcome_page: 100,
      max_outcome_window: 24,
      max_open_watches: 500,
    },
    server_time: '2026-09-24T10:00:00+00:00',
    ...overrides,
  });
}

const run = shadowRunSchema.parse({
  run_id: RUN,
  configuration: `SC-${'f'.repeat(64)}`,
  source_id: `RD-${'e'.repeat(32)}`,
  instrument_label: 'ALPHA_FUT',
  provenance: 'SIMULATED_HISTORICAL_STREAM',
  market_currency: 'HISTORICAL',
  strategy_id: 'ema-crossover-atr',
  strategy_version: '1.0.0',
  strategy_parameters: {},
  driver: '5M',
  timeframes: ['5M'],
  required_timeframes: ['5M'],
  status: 'ENDED',
  end_reason: 'STREAM_ENDED',
  failure_code: null,
  observations: 3,
  decisions: 1,
  entries: 1,
  first_boundary: '2026-03-02T09:05:00+00:00',
  last_boundary: '2026-03-02T09:15:00+00:00',
  started_at: '2026-09-24T09:00:00+00:00',
  ended_at: '2026-09-24T09:01:00+00:00',
  completeness: 'COMPLETE',
});

function liveBackend(url: string, method: string): Response {
  if (url.endsWith('/api/live/capability')) return json(capabilityDto());
  if (url.endsWith('/api/live/sources'))
    return json({ items: [sourceDto()], total: 1, offset: 0, limit: 20 });
  if (url.endsWith('/api/live/sessions') && method === 'GET')
    return json({
      items: [
        {
          id: SESSION_A,
          instrument_label: 'TEST_FIXTURE_FUT',
          source_id: sourceDto().source_id,
          lifecycle: 'RUNNING',
          connection: 'CONNECTED',
          created_at: '2026-09-21T12:00:00+00:00',
          cursor: 20,
        },
      ],
      capacity: 8,
    });
  if (url.includes('/timeline')) return json(pageDto([entryDto(19), entryDto(20)]));
  if (url.endsWith(`/sessions/${SESSION_A}`)) return json(sessionDto());
  if (url.endsWith('/api/shadow/capability')) return json(shadowCapability());
  if (url.startsWith('/api/shadow/runs?')) return json({ items: [run], total: 1 });
  if (url.endsWith(`/api/shadow/runs/${RUN}`)) return json(run);
  if (url.includes(`/api/shadow/runs/${RUN}/journal`))
    return json({
      run_id: RUN,
      items: [],
      total: 0,
      next_after: null,
      server_time: '2026-09-24T10:00:00+00:00',
    });
  return json({ detail: { code: 'UNEXPECTED', detail: url } }, 500);
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
});

afterEach(() => {
  vi.unstubAllGlobals();
  setActiveLocale('en');
});

describe('Live Simulation in Turkish', () => {
  it('reads a switched-off feature in Turkish and requests no lists', async () => {
    const urls = stub((url) =>
      url.endsWith('/capability')
        ? json(
            capabilityDto({
              state: 'DISABLED',
              detail:
                'Live streaming is disabled. It is a local-development feature and must be explicitly enabled with LIVE_SIMULATION_ENABLED=true.',
              limits: null,
            }),
          )
        : json({}, 503),
    );
    const { container } = renderTr(<LiveScreen mode="BEGINNER" />);

    expect(
      await screen.findByRole('heading', { name: 'Canlı simülasyon bu ortamda kapalı' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Piyasa Tekrarı ekranını kullanın/)).toBeInTheDocument();
    expect(screen.getByText('SİMÜLE TARİHSEL AKIŞ')).toBeInTheDocument();
    expect(englishLeftovers(container)).toEqual([]);
    expect(urls).toEqual(['/api/live/capability']);
  });

  it('reads the session list, the form and an open session in Turkish', async () => {
    stub(liveBackend);
    const user = userEvent.setup();
    const { container } = renderTr(<LiveScreen mode="BEGINNER" />);

    expect(await screen.findByRole('heading', { name: 'Yeni simüle akış' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Simülasyon nasıl işler' })).toBeInTheDocument();
    expect(screen.getByLabelText('Tarihsel veri kümesi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kaldır' })).toBeInTheDocument();
    expect(englishLeftovers(container)).toEqual([]);

    await user.click(screen.getByRole('button', { name: /TEST_FIXTURE_FUT/ }));
    await screen.findByRole('tablist', { name: 'Canlı akış bölümleri' });
    expect(screen.getByText('Emir iletimi: DEVRE DIŞI')).toBeInTheDocument();
    expect(screen.getByText('SAĞLAYICI BAĞLI')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Akışı durdur' })).toBeInTheDocument();
    expect(englishLeftovers(container)).toEqual([]);

    await user.click(screen.getByRole('tab', { name: 'Olay akışı' }));
    expect(screen.getAllByText(/Kapanmış mum onaylandı/).length).toBeGreaterThan(0);
    expect(englishLeftovers(container)).toEqual([]);
  });
});

describe('announcing new confirmed candles', () => {
  it('announces politely, outside the status region, and stays quiet on the baseline', async () => {
    stub(liveBackend);
    const user = userEvent.setup();
    const { container } = render(<LiveScreen mode="BEGINNER" />);
    await user.click(await screen.findByRole('button', { name: /TEST_FIXTURE_FUT/ }));
    await screen.findByRole('tablist');

    const region = container.querySelector('.visually-hidden[aria-live="polite"]');
    expect(region).not.toBeNull();
    expect(region?.textContent).toBe('');

    const source = FakeEventSource.instances.at(-1);
    act(() =>
      source?.emit(
        envelopeDto({ kind: 'TIMELINE', event_id: 21, cursor: 21, entry: entryDto(21) }),
      ),
    );
    expect(region?.textContent).toMatch(/New confirmed 5M candle/);

    // Throttled: a second candle a moment later is not announced on its own.
    const before = region?.textContent;
    act(() =>
      source?.emit(
        envelopeDto({
          kind: 'TIMELINE',
          event_id: 22,
          cursor: 22,
          entry: entryDto(22, { timeframe: '1H' }),
        }),
      ),
    );
    expect(region?.textContent).toBe(before);
  });
});

describe('Shadow Mode in Turkish', () => {
  it('reads a switched-off feature in Turkish and requests no lists', async () => {
    const urls = stub((url) =>
      url.endsWith('/api/shadow/capability')
        ? json(shadowCapability({ available: false, reason: 'Shadow Mode is disabled.' }))
        : json({}, 503),
    );
    const { container } = renderTr(<ShadowScreen mode="BEGINNER" />);

    expect(
      await screen.findByRole('heading', { name: 'Gölge Mod bu ortamda kapalı' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gölge gözlemini başlat' })).toBeNull();
    expect(englishLeftovers(container)).toEqual([]);
    expect(urls).toEqual(['/api/shadow/capability']);
  });

  it('reads the enabled screen and an opened observation in Turkish', async () => {
    stub(liveBackend);
    const user = userEvent.setup();
    const { container } = renderTr(<ShadowScreen mode="BEGINNER" />);

    expect(await screen.findByRole('heading', { name: 'Yeni Gölge gözlemi' })).toBeInTheDocument();
    expect(screen.getByText(/Bu ortamda pozisyon büyüklüğü hesaplanmaz/)).toBeInTheDocument();
    expect(
      screen.getByText(/KULLANILAMIYOR — doğrulanmış sözleşme bilgileri yok/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Canlı oturum')).toBeInTheDocument();
    expect(englishLeftovers(container)).toEqual([]);

    await user.click(await screen.findByRole('button', { name: /ALPHA_FUT/ }));
    await screen.findByRole('tablist', { name: 'Gölge gözlemi bölümleri' });
    expect(screen.getByRole('button', { name: 'Gözlemi durdur' })).toBeInTheDocument();
    expect(
      screen.getByText(/Tamamlandı — veri kümesinin sonuna kadar gözlendi/),
    ).toBeInTheDocument();
    expect(englishLeftovers(container)).toEqual([]);
  });
});
