/**
 * The presentation language, and nothing else.
 *
 * Locale is presentation state. It never enters an API payload that decides a
 * number, a query key for a financial result, an idempotency key or a
 * fingerprint: switching language re-renders text, it does not re-run, re-fetch
 * or re-ask anything. (The one exception is a request whose *response is prose*
 * the server renders, which may name the language it should be written in.)
 */
export type Locale = 'en' | 'tr';

export const LOCALES: readonly Locale[] = ['en', 'tr'];

export const DEFAULT_LOCALE: Locale = 'en';

export const LOCALE_STORAGE_KEY = 'viop.locale';

/** BCP 47 tags for `Intl`. Turkish formatting is `tr-TR`; English stays `en-GB`
 * (day-month-year, which cannot be misread the way 03/04 can). */
export const INTL_TAG: Record<Locale, string> = { en: 'en-GB', tr: 'tr-TR' };

export function isLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'tr';
}

/** The stored choice, or the default. Storage can be absent or throw (private
 * windows, disabled storage); either way the product still works in English. */
export function readStoredLocale(): Locale {
  try {
    const stored = globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function storeLocale(locale: Locale): void {
  try {
    globalThis.localStorage?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Not persisted; the choice still applies for this visit.
  }
}

/**
 * The locale formatting functions read.
 *
 * Formatting helpers (`format/display.ts`) are plain functions called from many
 * components, so they read this rather than taking a locale argument at every
 * call site. `LocaleProvider` sets it *before* its state update, and the app
 * root consumes the locale context, so every non-memoised component re-renders
 * with the new value in the same pass.
 */
let active: Locale = DEFAULT_LOCALE;

export function activeLocale(): Locale {
  return active;
}

export function setActiveLocale(locale: Locale): void {
  active = locale;
}
