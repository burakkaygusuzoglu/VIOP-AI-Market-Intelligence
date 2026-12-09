import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setActiveLocale } from '../i18n/locale';
import { PerformanceScreen } from '../screens/Performance';
import { englishLeftovers, renderTr } from '../test/i18n';
import {
  breakdownsDto,
  emptyPerformanceDto,
  journalPageDto,
  performanceDto,
} from '../test/performanceDto';
import { JournalPanel } from './JournalPanel';
import { PerformanceBreakdowns } from './PerformanceBreakdowns';
import { PerformanceOverview } from './PerformanceOverview';

/**
 * Performance & journal in Turkish. The server's own sentences (reasons,
 * rules) stay English and marked `lang="en"`; everything the interface says
 * is Turkish, and every digit is the server's.
 */

afterEach(() => {
  setActiveLocale('en');
  vi.unstubAllGlobals();
});

function withQuery(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

function respond(url: string): Response {
  const body = url.includes('/breakdowns')
    ? breakdownsDto()
    : url.includes('/journal/tags')
      ? { items: [{ tag: 'breakout', positions: 2 }], limit: 100, is_complete: true }
      : url.includes('/journal')
        ? journalPageDto()
        : performanceDto();
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Turkish', () => {
  it.each(['BEGINNER', 'PRO'] as const)('renders the overview in %s mode', (mode) => {
    const { container } = renderTr(<PerformanceOverview dto={performanceDto()} mode={mode} />);

    expect(screen.getByText('Simülasyon performansı')).toBeInTheDocument();
    expect(screen.getByText('%33,3')).toHaveAttribute('title', 'Tam değer: %33,3333');
    expect(screen.getByText('1 / 3 tamamlanan işlem')).toBeInTheDocument();
    expect(screen.getAllByText('Kısmi kapsam').length).toBeGreaterThan(0);
    expect(englishLeftovers(container)).toEqual([]);
  });

  it('renders the empty overview with a reason, not a zero', () => {
    const { container } = renderTr(
      <PerformanceOverview dto={emptyPerformanceDto()} mode="BEGINNER" />,
    );

    expect(screen.getAllByText(/Henüz tamamlanmış işlem yok/).length).toBeGreaterThan(0);
    expect(screen.queryByText('%0')).not.toBeInTheDocument();
    expect(englishLeftovers(container)).toEqual([]);
  });

  it('renders breakdowns and the journal', () => {
    const page = journalPageDto();
    const { container } = renderTr(
      withQuery(
        <>
          <PerformanceBreakdowns dto={breakdownsDto()} />
          <JournalPanel rows={page.items} total={page.total} />
        </>,
      ),
    );

    const direction = screen.getByRole('table', { name: 'Yöne göre' });
    expect(within(direction).getByText('Uzun (Alış)')).toBeInTheDocument();
    expect(screen.getByText('Piyasa rejimi:')).toBeInTheDocument();
    expect(screen.getByText('SİMÜLASYON KAYDI')).toBeInTheDocument();
    expect(screen.getByText('Kazanç / Bilinmiyor')).toBeInTheDocument();
    expect(screen.getByText('100,00 / Modellenmedi / Bilinmiyor')).toBeInTheDocument();
    // The person's own note is shown exactly as written.
    expect(screen.getByLabelText('Not (yalnızca sizin yazdığınız metin)')).toHaveValue(
      'Plana sadık kaldım.',
    );
    expect(englishLeftovers(container)).toEqual([]);
  });

  it('renders the whole screen, every tab', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => Promise.resolve(respond(String(url)))),
    );
    const user = userEvent.setup();
    const { container } = renderTr(withQuery(<PerformanceScreen mode="PRO" onBack={() => {}} />));

    await screen.findByText('Simülasyon performansı');
    expect(
      screen.getByRole('heading', { level: 2, name: 'Performans ve Günlük' }),
    ).toBeInTheDocument();
    expect(englishLeftovers(container)).toEqual([]);

    await user.click(screen.getByRole('tab', { name: 'Kırılımlar' }));
    await screen.findByRole('table', { name: 'Yöne göre' });
    expect(englishLeftovers(container)).toEqual([]);

    await user.click(screen.getByRole('tab', { name: 'Günlük' }));
    await screen.findByText('SİMÜLASYON KAYDI');
    expect(englishLeftovers(container)).toEqual([]);
  });
});

describe('the long rules stay out of the way', () => {
  it('collapses the date rule behind a summary in Pro', () => {
    const { container } = render(<PerformanceOverview dto={performanceDto()} mode="PRO" />);

    const rules = container.querySelector('details.perf-rules');
    expect(rules).not.toBeNull();
    expect(rules).not.toHaveAttribute('open');
    expect(within(rules as HTMLElement).getByText(/MARKET time of its closing fill/)).toBeTruthy();
  });

  it('shows the same digits in both languages', () => {
    const digits = (root: HTMLElement) =>
      [...root.querySelectorAll('.perf-metric__value, .perf-table td')].map((cell) =>
        (cell.textContent ?? '').replace(/[^\d]/g, ''),
      );
    const en = render(<PerformanceOverview dto={performanceDto()} mode="BEGINNER" />);
    const english = digits(en.container);
    en.unmount();
    const tr = renderTr(<PerformanceOverview dto={performanceDto()} mode="BEGINNER" />);

    expect(english.length).toBeGreaterThan(5);
    expect(digits(tr.container)).toEqual(english);
  });
});
