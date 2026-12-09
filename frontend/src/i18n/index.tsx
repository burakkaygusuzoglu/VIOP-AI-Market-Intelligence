/* eslint-disable react-refresh/only-export-components -- a context module exports its provider and hooks together; fast refresh of this file reloads the page instead. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Messages } from './define';
import { analysis } from './messages/analysis';
import { backtest } from './messages/backtest';
import { capabilities } from './messages/capabilities';
import { common } from './messages/common';
import { dashboard } from './messages/dashboard';
import { errors } from './messages/errors';
import { live } from './messages/live';
import { paper } from './messages/paper';
import { performance } from './messages/performance';
import { replay } from './messages/replay';
import { shadow } from './messages/shadow';
import { shell } from './messages/shell';
import { sources } from './messages/sources';
import { validation } from './messages/validation';
import {
  DEFAULT_LOCALE,
  readStoredLocale,
  setActiveLocale,
  storeLocale,
  type Locale,
} from './locale';

/**
 * English, the default, ships in the initial bundle. Turkish is one separate
 * chunk (`./messages/tr/index.ts`) fetched the first time it is needed, so an
 * English reader never downloads it.
 *
 * A language is only ever *committed* once its whole dictionary is present:
 * the provider keeps rendering the current language until then, so no screen
 * can show a mix of the two. `main.tsx` loads a stored Turkish choice before
 * the first render, so a returning Turkish reader never sees English first.
 */
const EN_NAMESPACES = {
  analysis: analysis.en,
  backtest: backtest.en,
  capabilities: capabilities.en,
  common: common.en,
  dashboard: dashboard.en,
  errors: errors.en,
  live: live.en,
  paper: paper.en,
  performance: performance.en,
  replay: replay.en,
  shadow: shadow.en,
  shell: shell.en,
  sources: sources.en,
  validation: validation.en,
};

/** What a component reads. English-typed: Turkish is proven to match it. */
export type T = typeof EN_NAMESPACES;

/** The Turkish aggregate's required shape - checked where it is registered. */
export type TranslatedMessages = { readonly [K in keyof T]: Messages<T[K]> };

const dictionaries: Partial<Record<Locale, T>> = { en: EN_NAMESPACES };

/** Make a language available synchronously (the loader, and test setup). */
export function registerMessages(locale: Locale, messages: TranslatedMessages): void {
  dictionaries[locale] = messages as T;
}

/** Renders one whole server sentence in a locale, or `null` if it is not catalogued. */
export type ServerRenderer = (text: string) => string | null;

const serverRenderers: Partial<Record<Locale, ServerRenderer>> = {};

export function registerServerRenderer(locale: Locale, renderer: ServerRenderer): void {
  serverRenderers[locale] = renderer;
}

/** The loaded server-sentence renderer for a locale (none for English). */
export function serverRendererFor(locale: Locale): ServerRenderer | undefined {
  return serverRenderers[locale];
}

export function isLoaded(locale: Locale): boolean {
  return dictionaries[locale] !== undefined;
}

/** Fetch a language's dictionary once. English is always present. */
export async function loadLocale(locale: Locale): Promise<void> {
  if (isLoaded(locale)) return;
  if (locale === 'tr') {
    const { TR_NAMESPACES, renderServerTurkish } = await import('./messages/tr/turkish');
    registerServerRenderer('tr', renderServerTurkish);
    registerMessages('tr', TR_NAMESPACES);
  }
}

interface LocaleState {
  readonly locale: Locale;
  readonly setLocale: (locale: Locale) => void;
  /** A requested language whose dictionary is still arriving. */
  readonly pending: Locale | null;
}

const LocaleContext = createContext<LocaleState>({
  locale: DEFAULT_LOCALE,
  setLocale: () => undefined,
  pending: null,
});

/**
 * Holds the presentation language.
 *
 * Changing it re-renders text only. Nothing here touches the query cache,
 * forms, the active screen or any request, so a result on screen is the same
 * result after a switch - just written in the other language.
 */
export function LocaleProvider({
  children,
  initial,
}: {
  children: ReactNode;
  /** Tests pin a locale; the app reads the stored choice. */
  initial?: Locale;
}) {
  const [locale, setState] = useState<Locale>(() => {
    const wanted = initial ?? readStoredLocale();
    const chosen = isLoaded(wanted) ? wanted : DEFAULT_LOCALE;
    setActiveLocale(chosen);
    return chosen;
  });
  const [pending, setPending] = useState<Locale | null>(null);

  const commit = useCallback((next: Locale) => {
    setActiveLocale(next);
    storeLocale(next);
    setPending(null);
    setState(next);
  }, []);

  const setLocale = useCallback(
    (next: Locale) => {
      if (isLoaded(next)) {
        commit(next);
        return;
      }
      setPending(next);
      loadLocale(next).then(
        () => commit(next),
        // A failed chunk load keeps the current language rather than
        // switching to a dictionary that is not there.
        () => setPending(null),
      );
    },
    [commit],
  );

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo(() => ({ locale, setLocale, pending }), [locale, setLocale, pending]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleState {
  return useContext(LocaleContext);
}

/** The messages for the active language. */
export function useT(): T {
  const { locale } = useContext(LocaleContext);
  return dictionaries[locale] ?? EN_NAMESPACES;
}

export type { Locale } from './locale';
