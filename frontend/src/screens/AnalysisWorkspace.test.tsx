import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { mapAnalysis } from '../api/mapAnalysis';
import type { AnalysisReadModel } from '../domain/models';
import { setActiveLocale } from '../i18n/locale';
import { analysisDto } from '../test/dto';
import { englishLeftovers, renderTr } from '../test/i18n';
import { AnalysisWorkspace } from './AnalysisWorkspace';

/**
 * The workspace, rendered from a real mapped DTO (§47).
 *
 * The model under test comes through `mapAnalysis`, not hand-built, so these
 * exercise the same path the product uses.
 */

function build(mutate: (dto: ReturnType<typeof analysisDto>) => void = () => {}) {
  const dto = analysisDto();
  mutate(dto);
  return mapAnalysis(dto);
}

function show(analysis: AnalysisReadModel, mode: 'BEGINNER' | 'PRO' = 'BEGINNER') {
  return render(<AnalysisWorkspace analysis={analysis} mode={mode} onBack={() => {}} />);
}

describe('safety-critical information leads', () => {
  it('shows the final-state card and the risk card first', () => {
    const { container } = show(build());
    const primary = container.querySelector('.workspace__primary');

    expect(primary?.querySelector('.action-card')).not.toBeNull();
    expect(primary?.querySelector('.risk')).not.toBeNull();
  });

  it('shows a system status rather than an action when synthesis is unconfigured', () => {
    show(build());
    expect(screen.queryByText('WAIT')).toBeNull();
    expect(screen.queryByText('LONG')).toBeNull();
    expect(screen.getByText(/This is a system status/)).toBeInTheDocument();
  });

  it('never presents a provider failure as a market verdict', () => {
    show(
      build((dto) => {
        (dto.synthesis as { status: string }).status = 'PROVIDER_FAILURE';
      }),
    );
    for (const word of ['LONG', 'SHORT', 'WAIT', 'NO TRADE']) {
      const found = screen.queryAllByText(word);
      // "NO TRADE" may legitimately appear in the allowed-actions list; it
      // must not be the headline.
      for (const node of found) {
        expect(node.className).not.toContain('action-card__headline');
      }
    }
  });

  it('shows risk as unavailable with reasons, not as a zero', () => {
    const { container } = show(build());
    const risk = container.querySelector('.risk');

    expect(risk?.textContent).toContain('No verified contract metadata');
    expect(risk?.querySelector('.numeric-fact__value')).toBeNull();
  });
});

describe('the three scenarios stay separate (§31)', () => {
  it('renders all three cases', () => {
    show(build());
    expect(screen.getByText('Bullish scenario')).toBeInTheDocument();
    expect(screen.getByText('Bearish scenario')).toBeInTheDocument();
    expect(screen.getByText('Neutral scenario')).toBeInTheDocument();
  });

  it('shows a pending condition in words, keeping its code for Pro only', () => {
    const { container, unmount } = show(build(), 'BEGINNER');
    const beginner = container.querySelector('.scenario--bull')?.textContent ?? '';
    expect(beginner).toContain('No breakout or retest has resolved on any timeframe');
    expect(beginner).not.toContain('BREAKOUT_OR_RETEST_RESOLVED');
    unmount();

    const pro = show(build(), 'PRO').container.querySelector('.scenario--bull');
    expect(pro?.querySelector('code')?.textContent).toBe('BREAKOUT_OR_RETEST_RESOLVED');
    expect(pro?.textContent).toContain('No breakout or retest has resolved on any timeframe');
  });

  it('says outright that they are not shares of a total', () => {
    show(build());
    expect(screen.getByText(/not shares of each other/)).toBeInTheDocument();
  });

  it('shows each score against its total, never as a percent', () => {
    const { container } = show(build());
    expect(screen.getByText('72 / 100')).toBeInTheDocument();
    expect(screen.getByText('21 / 100')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\b72\s*%/);
  });

  it('gives the neutral case no invented score', () => {
    const { container } = show(build());
    const neutral = container.querySelector('.scenario--neutral');
    expect(neutral?.textContent).toContain('No directional quality score is produced');
  });

  it('shows contradictions rather than averaging them away', () => {
    show(build());
    expect(screen.getByText(/1D and 1H directions disagree/)).toBeInTheDocument();
  });

  it('says the challenge is absent rather than inventing one', () => {
    show(build());
    expect(screen.getByText(/no model-written\s+counter-argument/)).toBeInTheDocument();
  });
});

describe('the chart draws only supplied prices (§24)', () => {
  it('renders one candle group per supplied bar', () => {
    const { container } = show(build());
    expect(container.querySelectorAll('.chart__candle')).toHaveLength(2);
  });

  it('quotes the exact backend extremes in its description', () => {
    const { container } = show(build());
    const desc = container.querySelector('desc');

    // 99.50 is the low of the first supplied bar; 102.25 the high of the
    // second. Neither is re-rounded and neither was computed here.
    expect(desc?.textContent).toContain('99.50');
    expect(desc?.textContent).toContain('102.25');
  });

  it('contains no price that was not supplied', () => {
    const { container } = show(build());
    const svgText = container.querySelector('svg')?.textContent ?? '';
    expect(svgText).not.toContain('103');
    expect(svgText).not.toContain('98');
  });

  it('gives the chart an accessible name', () => {
    show(build());
    expect(screen.getByRole('img', { name: /candlestick chart/ })).toBeInTheDocument();
  });

  it('renders a support zone band', () => {
    const { container } = show(build());
    expect(container.querySelector('.chart__zone--support')).not.toBeNull();
  });

  it('draws a flat body for a candle that opened and closed at one price', () => {
    /*
     * The geometry invariant, and the reason it is here.
     *
     * A mutation probe scaled the drawn close by 2% and every chart test still
     * passed: they checked the *text* around the chart, and the fabricated
     * price only ever existed as a pixel coordinate. A doji makes the drawing
     * itself testable - if the close is altered by any factor, open and close
     * stop coinciding and the body stops being flat - without this test having
     * to restate the scaling formula.
     */
    const model = build((dto) => {
      const series = dto.chart[0];
      if (!series) return;
      series.candles = [
        {
          open_time: '2026-03-02T10:00:00+00:00',
          open: '100.00',
          high: '104.00',
          low: '96.00',
          close: '100.00',
          volume: '1',
          is_closed: true,
        },
        {
          open_time: '2026-03-02T11:00:00+00:00',
          open: '100.00',
          high: '104.00',
          low: '96.00',
          close: '100.00',
          volume: '1',
          is_closed: true,
        },
      ];
    });
    const { container } = show(model);

    const bodies = [...container.querySelectorAll('.chart__body')];
    expect(bodies).toHaveLength(2);
    for (const body of bodies) {
      expect(Number(body.getAttribute('height'))).toBeLessThanOrEqual(1.001);
    }
  });

  it('places a rising candle body between its own open and close', () => {
    // A body whose top is not the close of a rising bar is drawing a price the
    // payload never contained.
    const { container } = show(build());
    const rising = container.querySelector('.chart__candle--up .chart__body');
    const wick = container.querySelector('.chart__candle--up .chart__wick');

    const bodyTop = Number(rising?.getAttribute('y'));
    const bodyBottom = bodyTop + Number(rising?.getAttribute('height'));
    const high = Number(wick?.getAttribute('y1'));
    const low = Number(wick?.getAttribute('y2'));

    // SVG y grows downward, so the body must sit inside the wick's span.
    expect(bodyTop).toBeGreaterThanOrEqual(high - 0.001);
    expect(bodyBottom).toBeLessThanOrEqual(low + 0.001);
  });
});

describe('beginner and pro', () => {
  it('shows the audit identity only in pro mode', () => {
    // The id appears twice in Pro - once as the analysis id and once as the
    // context digest, which falls back to it when synthesis did not run.
    const { unmount } = show(build(), 'PRO');
    expect(screen.getAllByText(/7acfbbdd12e6/).length).toBeGreaterThan(0);
    unmount();

    show(build(), 'BEGINNER');
    expect(screen.queryAllByText(/7acfbbdd12e6/)).toHaveLength(0);
  });

  it('shows missing information in both modes', () => {
    for (const mode of ['BEGINNER', 'PRO'] as const) {
      const { unmount } = show(build(), mode);
      expect(screen.getByText(/5M data was not supplied/), mode).toBeInTheDocument();
      unmount();
    }
  });

  it('rounds a calculated indicator and keeps the exact value in pro', () => {
    show(build(), 'PRO');
    expect(screen.getByText('24.66')).toBeInTheDocument();
    expect(screen.getByText('24.658334322196957')).toBeInTheDocument();
  });

  it('shows only the beginner subset of technical readings in beginner mode', () => {
    const { unmount } = show(build(), 'BEGINNER');
    expect(screen.getByText('RSI (14)')).toBeInTheDocument();
    expect(screen.queryByText('EMA 200')).toBeNull();
    unmount();

    show(build(), 'PRO');
    expect(screen.getByText('EMA 200')).toBeInTheDocument();
  });

  it('shows an unavailable indicator as a dash with its reason, never zero', () => {
    const { container } = show(build(), 'PRO');
    const ema = [...container.querySelectorAll('.technical__reading')].find((node) =>
      node.textContent?.includes('EMA 200'),
    );

    expect(ema?.textContent).toContain('—');
    expect(ema?.textContent).toContain('Not enough candles');
  });
});

describe('the ephemeral nature is stated, not implied', () => {
  it('says the analysis is not saved', () => {
    show(build());
    expect(screen.getByText(/not saved and is lost if the page is refreshed/)).toBeInTheDocument();
  });
});

describe('timeframe switching', () => {
  it('offers no switch when only one timeframe was analysed', () => {
    show(build());
    expect(screen.queryByRole('group', { name: 'Grafik zaman dilimi' })).toBeNull();
  });

  it('switches the drawn series when more than one exists', async () => {
    const user = userEvent.setup();
    const model = build((dto) => {
      dto.chart.push({
        timeframe: '1D',
        candles: [
          {
            open_time: '2026-03-01T00:00:00+00:00',
            open: '200.00',
            high: '205.00',
            low: '199.00',
            close: '204.00',
            volume: '10',
            is_closed: true,
          },
        ],
        zones: [],
        overlays: [],
        oscillators: [],
        analysed_count: 1,
        omitted_count: 0,
        omitted_zone_count: 0,
        window_policy: 'latest-400/v1',
      });
    });
    const { container } = show(model);

    await user.click(screen.getByRole('button', { name: '1D' }));
    expect(container.querySelectorAll('.chart__candle')).toHaveLength(1);
  });
});

describe('evidence stays disaggregated', () => {
  it('renders bullish and bearish columns', () => {
    const { container } = show(build());
    const bull = container.querySelector('.evidence__column--bullish');
    const bear = container.querySelector('.evidence__column--bearish');

    expect(within(bull as HTMLElement).getByText('EMA alignment up')).toBeInTheDocument();
    expect(within(bear as HTMLElement).getByText('RSI weakening')).toBeInTheDocument();
  });
});

describe('arriving at a result is announced (§12)', () => {
  /**
   * Measured in a real browser before this was fixed: after submitting the
   * analyze form, `document.activeElement` was `<body>`. The submit button had
   * been unmounted with its form, so the browser reset focus to the document -
   * the next Tab restarted at the top of the page and nothing said an analysis
   * had arrived.
   */

  it('moves focus to the result heading', () => {
    const analysis = build();
    show(analysis);

    const heading = screen.getByRole('heading', { name: analysis.context.symbol });

    expect(document.activeElement).toBe(heading);
  });

  it('does not add the heading to the tab order', () => {
    const analysis = build();
    show(analysis);

    const heading = screen.getByRole('heading', { name: analysis.context.symbol });

    expect(heading).toHaveAttribute('tabindex', '-1');
  });

  it('re-announces when a second analysis replaces the first', () => {
    const first = build();
    const { rerender } = show(first);

    const second = build((dto) => {
      dto.identity.analysis_id = 'ANL-SECOND';
    });
    rerender(<AnalysisWorkspace analysis={second} mode="BEGINNER" onBack={() => {}} />);

    expect(document.activeElement).toBe(
      screen.getByRole('heading', { name: second.context.symbol }),
    );
  });

  it('leaves focus alone once the user has moved on', async () => {
    const user = userEvent.setup();
    show(build());

    const back = screen.getByRole('button', { name: /new analysis/i });
    await user.click(back);

    expect(document.activeElement).toBe(back);
  });
});

// ----------------------------------------------------------------------
// Language: Turkish labels, server renderings, and numbers that never change
// ----------------------------------------------------------------------

describe('the workspace in Turkish', () => {
  afterEach(() => setActiveLocale('en'));

  it.each(['BEGINNER', 'PRO'] as const)(
    'translates every interface label in %s mode, leaving server prose marked English',
    (mode) => {
      const { container } = renderTr(
        <AnalysisWorkspace analysis={build()} mode={mode} onBack={() => {}} />,
      );

      expect(screen.getByText('Yükseliş senaryosu')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Kanıtlar' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Gerekçeler' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Yeni analiz' })).toBeInTheDocument();
      expect(screen.getByText('Neden yükseliş yönlü?')).toBeInTheDocument();
      expect(screen.getByText('Yetersiz veri')).toBeInTheDocument();
      // Untranslated server sentences are shown as English, and marked so.
      expect(screen.getByText('1D and 1H directions disagree.')).toHaveAttribute('lang', 'en');
      expect(englishLeftovers(container)).toEqual([]);
    },
  );

  it('uses the Turkish renderings the response carried for its own sentences', () => {
    const analysis = build((dto) => {
      dto.translations.tr = {
        'Bullish evidence': 'Yükseliş yönlü kanıtlar',
        '1H trend supports the bullish direction (strong).':
          '1H trendi yükseliş yönünü destekliyor (güçlü).',
      };
    });
    renderTr(<AnalysisWorkspace analysis={analysis} mode="BEGINNER" onBack={() => {}} />);

    const rendered = screen.getByText('1H trendi yükseliş yönünü destekliyor (güçlü).');
    expect(rendered).not.toHaveAttribute('lang');
    expect(screen.getByText('Yükseliş yönlü kanıtlar')).toBeInTheDocument();
  });
});

describe('switching language never changes a number', () => {
  afterEach(() => setActiveLocale('en'));

  const sized = () =>
    build((dto) => {
      dto.risk.available = true;
      dto.risk.outcome = 'ALLOWED';
      dto.risk.facts = [
        {
          id: 'FACT-RISK-AMOUNT',
          label: 'Risk amount',
          raw: '12450.75',
          unit: 'currency',
          source: 'CALCULATED',
          currency: 'TRY',
        },
      ];
    });

  const digits = (text: string | null | undefined) => (text ?? '').replace(/\D/g, '');

  it('shows the same digits for a risk fact in English and Turkish', () => {
    const analysis = sized();
    const en = show(analysis);
    const english = en.container.querySelector('.risk .numeric-fact__value')?.textContent;
    en.unmount();

    const tr = renderTr(
      <AnalysisWorkspace analysis={analysis} mode="BEGINNER" onBack={() => {}} />,
    );
    const turkish = tr.container.querySelector('.risk .numeric-fact__value')?.textContent;

    expect(english).toBe('12,450.75 TRY');
    expect(turkish).toBe('12.450,75 TRY');
    expect(digits(turkish)).toBe(digits(english));
    expect(digits(english)).toBe('1245075');
  });
});
