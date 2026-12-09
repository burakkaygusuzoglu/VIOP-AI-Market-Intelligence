import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { formatDecimal, formatTimestamp, formatValue } from '../format/display';
import { LocaleProvider, useT } from './index';
import { MESSAGES, NAMESPACE_TABLE } from './catalog';
import { activeLocale, LOCALE_STORAGE_KEY, readStoredLocale, setActiveLocale } from './locale';

type Tree = { readonly [key: string]: unknown };

/** Every leaf path with its kind, so the two languages can be compared. */
function shape(node: unknown, path = ''): Map<string, 'string' | 'function'> {
  const out = new Map<string, 'string' | 'function'>();
  if (typeof node === 'string') out.set(path, 'string');
  else if (typeof node === 'function') out.set(path, 'function');
  else if (typeof node === 'object' && node !== null) {
    for (const [key, value] of Object.entries(node as Tree)) {
      for (const [p, kind] of shape(value, path ? `${path}.${key}` : key)) out.set(p, kind);
    }
  }
  return out;
}

function leaf(tree: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => (node as Tree)[key], tree);
}

/**
 * The parameters an interpolating message actually reads. Arguments are
 * recorded as they are turned into text, so a translation that drops a value
 * (or invents one) shows up as a different set.
 */
function readsOf(fn: (...args: never[]) => string): string[] {
  const used = new Set<string>();
  const probes = Array.from({ length: fn.length }, (_, index) => {
    const tag = `⟦${index}⟧`;
    return {
      toString: () => {
        used.add(tag);
        return tag;
      },
      valueOf: () => {
        used.add(tag);
        return 2;
      },
      [Symbol.toPrimitive]: (hint: string) => {
        used.add(tag);
        return hint === 'number' ? 2 : tag;
      },
    };
  });
  const text = (fn as unknown as (...a: unknown[]) => string)(...probes);
  for (const [index] of probes.entries()) {
    if (text.includes(`⟦${index}⟧`)) used.add(`⟦${index}⟧`);
  }
  return [...used].sort();
}

describe('the dictionaries', () => {
  it('have exactly the same keys and kinds in English and Turkish', () => {
    for (const [name, ns] of Object.entries(NAMESPACE_TABLE)) {
      const en = shape(ns.en);
      const tr = shape(ns.tr);
      expect([...tr.keys()].sort(), name).toEqual([...en.keys()].sort());
      for (const [path, kind] of en) expect(tr.get(path), `${name}.${path}`).toBe(kind);
    }
  });

  it('read the same parameters in both languages', () => {
    for (const [name, ns] of Object.entries(NAMESPACE_TABLE)) {
      for (const [path, kind] of shape(ns.en)) {
        if (kind !== 'function') continue;
        const en = leaf(ns.en, path) as (...a: never[]) => string;
        const tr = leaf(ns.tr, path) as (...a: never[]) => string;
        expect(tr.length, `${name}.${path} arity`).toBe(en.length);
        expect(readsOf(tr), `${name}.${path} parameters`).toEqual(readsOf(en));
      }
    }
  });

  it('leave no Turkish message empty or identical to a long English sentence', () => {
    const allowedSame = new Set(['shell.appName', 'shell.language.en', 'shell.language.tr']);
    for (const [name, ns] of Object.entries(NAMESPACE_TABLE)) {
      for (const [path, kind] of shape(ns.en)) {
        if (kind !== 'string') continue;
        const en = leaf(ns.en, path) as string;
        const tr = leaf(ns.tr, path) as string;
        expect(tr.trim(), `${name}.${path} is empty`).not.toBe('');
        const key = `${name}.${path}`;
        // A whole English sentence copied into Turkish is a missed translation.
        // Short shared terms (EMA, RSI, P&L, codes) are legitimately identical.
        if (!allowedSame.has(key) && en.split(' ').length >= 4) {
          expect(tr, `${key} looks untranslated`).not.toBe(en);
        }
      }
    }
  });
});

describe('locale persistence', () => {
  afterEach(() => {
    localStorage.clear();
    setActiveLocale('en');
    document.documentElement.lang = 'en';
  });

  it('defaults to English and restores a stored choice', () => {
    expect(readStoredLocale()).toBe('en');
    localStorage.setItem(LOCALE_STORAGE_KEY, 'tr');
    expect(readStoredLocale()).toBe('tr');
  });

  it('ignores a stored value it does not know', () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, 'de');
    expect(readStoredLocale()).toBe('en');
  });

  it('still works when storage throws', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('storage disabled');
      },
    });
    try {
      expect(readStoredLocale()).toBe('en');
    } finally {
      if (original) Object.defineProperty(globalThis, 'localStorage', original);
    }
  });
});

function Probe() {
  const t = useT();
  const [draft, setDraft] = useState('');
  return (
    <div>
      <LanguageSwitcher />
      <p data-testid="title">{t.shell.nav.screens.backtest}</p>
      <p data-testid="value">{formatValue('12450.75', 'currency')}</p>
      <label>
        note
        <input value={draft} onChange={(event) => setDraft(event.target.value)} />
      </label>
    </div>
  );
}

describe('switching language', () => {
  afterEach(() => {
    localStorage.clear();
    setActiveLocale('en');
  });

  it('changes text immediately, keeps user input, persists and sets the page language', async () => {
    const user = userEvent.setup();
    render(
      <LocaleProvider initial="en">
        <Probe />
      </LocaleProvider>,
    );
    await user.type(screen.getByRole('textbox'), 'kept');
    expect(screen.getByTestId('title')).toHaveTextContent('Backtesting');
    expect(screen.getByTestId('value')).toHaveTextContent('12,450.75');

    await user.click(screen.getByRole('radio', { name: 'Türkçe' }));

    expect(screen.getByTestId('title')).toHaveTextContent('Geriye Dönük Test');
    expect(screen.getByTestId('value')).toHaveTextContent('12.450,75');
    expect(screen.getByRole('textbox')).toHaveValue('kept');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('tr');
    expect(document.documentElement.lang).toBe('tr');
    expect(activeLocale()).toBe('tr');
  });
});

describe('locale-aware formatting keeps every digit', () => {
  afterEach(() => setActiveLocale('en'));

  it.each([
    ['en', '12450.75', '12,450.75'],
    ['tr', '12450.75', '12.450,75'],
    ['en', '-1234567.000100', '-1,234,567.000100'],
    ['tr', '-1234567.000100', '-1.234.567,000100'],
    ['tr', '999', '999'],
  ] as const)('%s %s -> %s', (locale, raw, expected) => {
    setActiveLocale(locale);
    expect(formatDecimal(raw)).toBe(expected);
  });

  it('writes percentages the Turkish way', () => {
    setActiveLocale('tr');
    expect(formatValue('12.54', 'percentage')).toBe('%12,5');
    expect(formatValue('-3.2', 'percentage')).toBe('-%3,2');
    setActiveLocale('en');
    expect(formatValue('12.54', 'percentage')).toBe('12.5%');
  });

  it('leaves a value that is not a plain decimal untouched', () => {
    setActiveLocale('tr');
    expect(formatDecimal('1e5')).toBe('1e5');
    expect(formatDecimal(null)).toBe('—');
  });

  it('formats timestamps in the reader’s language, always in UTC', () => {
    setActiveLocale('tr');
    const tr = formatTimestamp('2026-03-02T12:00:00Z');
    setActiveLocale('en');
    const en = formatTimestamp('2026-03-02T12:00:00Z');
    expect(en).toBe('2 Mar 2026, 12:00 UTC');
    expect(tr).toMatch(/2 Mar 2026 12:00 UTC/);
  });

  it('never infers a currency from the language', () => {
    for (const locale of ['en', 'tr'] as const) {
      setActiveLocale(locale);
      const shown = formatValue('100', 'currency');
      expect(shown).not.toMatch(/₺|\$|TRY|USD|TL/);
    }
  });
});

describe('the message table', () => {
  it('is assembled for both languages', () => {
    expect(MESSAGES.en.shell.appName).toBe('VIOP Intelligence');
    expect(MESSAGES.tr.shell.nav.screens.paper).toBe('Sanal İşlemler');
  });
});

describe('loading a language on demand', () => {
  it('keeps the current language whole until the new dictionary has arrived', async () => {
    // A fresh copy of the module: only English is registered in it, exactly
    // as in the application before Turkish is first requested.
    vi.resetModules();
    const fresh = await import('./index');
    expect(fresh.isLoaded('tr')).toBe(false);

    function Probe() {
      const t = fresh.useT();
      const { setLocale, pending } = fresh.useLocale();
      return (
        <>
          <p>{t.common.loading}</p>
          <p>{t.common.retry}</p>
          <p data-testid="pending">{pending ?? 'none'}</p>
          <button type="button" onClick={() => setLocale('tr')}>
            switch
          </button>
        </>
      );
    }
    render(
      <fresh.LocaleProvider initial="en">
        <Probe />
      </fresh.LocaleProvider>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'switch' }));

    // Committed only as a whole: either both lines are English, or both Turkish.
    const english = [MESSAGES.en.common.loading, MESSAGES.en.common.retry];
    const turkish = [MESSAGES.tr.common.loading, MESSAGES.tr.common.retry];
    const lines = () =>
      [screen.getAllByRole('paragraph')[0], screen.getAllByRole('paragraph')[1]].map(
        (node) => node?.textContent,
      );
    expect([english, turkish]).toContainEqual(lines());

    expect(await screen.findByText(MESSAGES.tr.common.loading)).toBeInTheDocument();
    expect(lines()).toEqual(turkish);
    expect(screen.getByTestId('pending')).toHaveTextContent('none');
    expect(document.documentElement.lang).toBe('tr');
    setActiveLocale('en');
  });
});
