import { en, type Translations } from './en';
import { tr } from './tr';

export type Locale = 'en' | 'tr';

const dictionaries: Record<Locale, Translations> = { en, tr };

export const DEFAULT_LOCALE: Locale = 'en';

export function useTranslations(locale: Locale = DEFAULT_LOCALE): Translations {
  return dictionaries[locale];
}

export type { Translations };
