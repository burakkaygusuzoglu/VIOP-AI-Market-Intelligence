import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PaperPositionDto } from '../api/paper';
import { setActiveLocale } from '../i18n/locale';
import { PaperTrading } from '../screens/PaperTrading';
import { englishLeftovers, renderTr } from '../test/i18n';
import { paperDto } from '../test/paperDto';
import { DeploymentContext, type DeploymentState } from './deploymentContext';
import { PaperCreateForm } from './PaperCreateForm';
import { PaperPositionDetail } from './PaperPositionDetail';

/**
 * Paper trading in Turkish, and the honest-offer rules.
 *
 * Turkish renders must leave no interface English behind (server prose is
 * exempt and marked `lang="en"`), and switching language must never change a
 * digit or the request a plan sends.
 */

afterEach(() => {
  setActiveLocale('en');
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function withQuery(ui: ReactNode, deployment: DeploymentState = { kind: 'normal' }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <DeploymentContext.Provider value={deployment}>
      <QueryClientProvider client={client}>{ui}</QueryClientProvider>
    </DeploymentContext.Provider>
  );
}

const DEMO = { kind: 'demo', info: {} } as unknown as DeploymentState;

function stubList(items: PaperPositionDto[]) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.includes('/paper/positions?')) {
        return jsonResponse({ items, total: items.length, offset: 0, limit: 20 });
      }
      const found = items.find((item) => url.endsWith(item.id));
      return found ? jsonResponse(found) : jsonResponse({ detail: 'missing' }, 404);
    }),
  );
}

describe('only a deployment that can open positions offers the plan', () => {
  it('the normal installation explains the refusal instead of offering a form', async () => {
    stubList([]);
    render(withQuery(<PaperTrading mode="BEGINNER" />));

    expect(screen.queryByRole('button', { name: 'New simulation plan' })).not.toBeInTheDocument();
    expect(screen.getByText(/the server refuses every new paper position/)).toBeInTheDocument();
    expect(screen.getByText(/start the Research Demo/)).toBeInTheDocument();
    expect(await screen.findByText('No paper positions yet.')).toBeInTheDocument();
  });

  it('the Research Demo offers the plan and no refusal', () => {
    stubList([]);
    render(withQuery(<PaperTrading mode="BEGINNER" />, DEMO));

    expect(screen.getByRole('button', { name: 'New simulation plan' })).toBeInTheDocument();
    expect(screen.queryByText(/refuses every new paper position/)).not.toBeInTheDocument();
  });
});

describe('closed positions read as closed', () => {
  const closed = paperDto({
    state: 'CLOSED',
    remaining: 0,
    realized_gross: '0.0',
    unrealized_gross: null,
  });

  it('the list says all closed, offers View, and shows money with one precision', async () => {
    stubList([closed]);
    render(withQuery(<PaperTrading mode="BEGINNER" />));

    const row = (await screen.findByRole('button', { name: /View the TEST_FIXTURE_FUT/ })).closest(
      'tr',
    ) as HTMLElement;
    expect(row).toHaveTextContent('4, all closed');
    expect(row).not.toHaveTextContent('0 / 4');
    expect(within(row).getByText('0.00')).toHaveAttribute('title', 'Exact value: 0.0');
    expect(within(row).getByRole('button')).toHaveTextContent('View');
  });

  it('an unfilled target of a closed position is not reached, not pending', () => {
    render(<PaperPositionDetail position={closed} mode="BEGINNER" onUpdated={() => {}} />);

    const table = screen.getByRole('table', { name: 'Targets' });
    const rows = within(table).getAllByRole('row');
    expect(rows[2]).toHaveTextContent('Not reached');
    expect(rows[2]).not.toHaveTextContent('Pending');
    expect(screen.getByText('Unrealized gross P&L').nextSibling).toHaveTextContent(
      'None, nothing is open',
    );
  });

  it('a single contract is singular', () => {
    render(
      <PaperPositionDetail
        position={paperDto({ quantity: 1, remaining: 1 })}
        mode="BEGINNER"
        onUpdated={() => {}}
      />,
    );
    expect(screen.getByText('Quantity / remaining').nextSibling).toHaveTextContent(
      /^1 \/ 1 contract$/,
    );
  });
});

describe('Turkish', () => {
  it('renders the list and the refusal without English leftovers', async () => {
    stubList([paperDto()]);
    const { container } = renderTr(withQuery(<PaperTrading mode="BEGINNER" />));

    await screen.findByRole('button', { name: 'TEST_FIXTURE_FUT pozisyonunu görüntüle' });
    expect(screen.getByText('SANAL İŞLEMLER — SİMÜLASYON')).toBeInTheDocument();
    expect(screen.getByText('Burada yeni simüle pozisyon açılamaz')).toBeInTheDocument();
    expect(screen.getByText('Kısmen kapandı')).toBeInTheDocument();
    expect(screen.getByText('Açık: 2 / 4')).toBeInTheDocument();
    expect(englishLeftovers(container)).toEqual([]);
  });

  it.each(['BEGINNER', 'PRO'] as const)('renders a position detail in %s mode', (mode) => {
    const { container } = renderTr(
      <PaperPositionDetail position={paperDto()} mode={mode} onUpdated={() => {}} />,
    );

    expect(screen.getByText('SİMÜLASYON')).toBeInTheDocument();
    expect(screen.getByText('Gerçekleşmiş brüt K/Z')).toBeInTheDocument();
    expect(screen.getByText('Giriş simüle edildi')).toBeInTheDocument();
    expect(screen.getByText('1. hedef simüle edildi')).toBeInTheDocument();
    expect(screen.getByText('Bekliyor')).toBeInTheDocument();
    expect(englishLeftovers(container)).toEqual([]);
  });

  it('renders the plan form without English leftovers', () => {
    const { container } = renderTr(<PaperCreateForm onCreated={() => {}} />);

    expect(screen.getByRole('button', { name: 'Simüle pozisyon oluştur' })).toBeInTheDocument();
    expect(screen.getByLabelText('Planlanan giriş')).toBeInTheDocument();
    expect(englishLeftovers(container)).toEqual([]);
  });

  it('shows the same digits for the same position in both languages', () => {
    const digits = (container: HTMLElement) =>
      [...container.querySelectorAll('.paper-detail__grid dd, .paper-table td')].map((cell) =>
        (cell.textContent ?? '').replace(/[^\d]/g, ''),
      );

    const english = render(
      <PaperPositionDetail position={paperDto()} mode="BEGINNER" onUpdated={() => {}} />,
    );
    const en = digits(english.container);
    english.unmount();

    const turkish = renderTr(
      <PaperPositionDetail position={paperDto()} mode="BEGINNER" onUpdated={() => {}} />,
    );
    const tr = digits(turkish.container);

    expect(en.length).toBeGreaterThan(5);
    expect(tr).toEqual(en);
    // Only the separators differ.
    expect(within(turkish.container).getAllByText('67,77').length).toBeGreaterThan(0);
  });

  it('reads Turkish decimal commas into the canonical payload', async () => {
    const fetchMock = vi.fn(async () => jsonResponse(paperDto(), 201));
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderTr(<PaperCreateForm onCreated={() => {}} />);

    await user.type(screen.getByLabelText('Sembol'), 'TEST_FIXTURE_FUT');
    await user.type(screen.getByLabelText('Miktar (tam sayı)'), '4');
    await user.type(screen.getByLabelText('Planlanan giriş'), '100,50');
    await user.type(screen.getByLabelText('Zarar durdur seviyesi'), '98,25');
    await user.type(screen.getByLabelText('1. hedef fiyatı'), '104');
    await user.type(screen.getByLabelText('1. hedef miktarı'), '4');
    await user.type(screen.getByLabelText('Hesap bakiyesi'), '100.000,00');
    await user.type(screen.getByLabelText('İşlem başına risk (tutar)'), '1.000,5');
    await user.type(screen.getByLabelText(/^Kayma/), '0,25');
    await user.click(screen.getByRole('button', { name: 'Simüle pozisyon oluştur' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.intended_entry).toBe('100.50');
    expect(body.stop).toBe('98.25');
    expect(body.targets).toEqual([{ price: '104', quantity: 4 }]);
    expect(body.account).toEqual({ equity: '100000.00', used_margin: '0' });
    expect(body.risk).toEqual({ mode: 'FIXED', fixed_risk: '1000.5' });
    expect(body.simulation).toEqual({
      same_bar: 'STOP_FIRST',
      slippage_mode: 'FIXED_POINTS',
      slippage_points: '0.25',
      fee_mode: 'NOT_MODELLED',
    });
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toMatch(/^paper-/);
  });

  it('refuses an unreadable number locally, in Turkish, without sending anything', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    renderTr(<PaperCreateForm onCreated={() => {}} />);

    await user.type(screen.getByLabelText('Planlanan giriş'), '12,3,4');
    await user.click(screen.getByRole('button', { name: 'Simüle pozisyon oluştur' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Planlanan giriş: 12.450,75 gibi bir sayı girin.');
    expect(alert).toHaveTextContent('Miktar (tam sayı): bir değer girin.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('describes a tick-grid refusal in Turkish and keeps the server text as detail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          {
            detail: {
              code: 'SLIPPAGE_OFF_GRID',
              kind: 'REFUSED',
              detail: 'slippage 0.3 is not a multiple of the tick 0.25',
            },
          },
          422,
        ),
      ),
    );
    const user = userEvent.setup();
    const { container } = renderTr(<PaperCreateForm onCreated={() => {}} />);

    await user.type(screen.getByLabelText('Sembol'), 'TEST_FIXTURE_FUT');
    await user.type(screen.getByLabelText('Miktar (tam sayı)'), '4');
    await user.type(screen.getByLabelText('Planlanan giriş'), '100');
    await user.type(screen.getByLabelText('Zarar durdur seviyesi'), '98');
    await user.type(screen.getByLabelText('Hesap bakiyesi'), '100000');
    await user.type(screen.getByLabelText('İşlem başına risk (tutar)'), '1000');
    await user.type(screen.getByLabelText(/^Kayma/), '0,3');
    await user.click(screen.getByRole('button', { name: 'Simüle pozisyon oluştur' }));

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Teknik ayrıntılar')).toBeInTheDocument();
    expect(alert).toHaveTextContent('SLIPPAGE_OFF_GRID');
    expect(englishLeftovers(container)).toEqual([]);
  });
});
