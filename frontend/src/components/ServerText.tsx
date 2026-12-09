/* eslint-disable react-refresh/only-export-components -- a context module exports its provider and hooks together; fast refresh of this file reloads the page instead. */
import { createContext, useContext, type ReactNode } from 'react';
import { serverRendererFor, useLocale, useT } from '../i18n';

const ResponseTranslations = createContext<Readonly<Record<string, string>>>({});

/**
 * Turkish renderings a response carried for its own sentences
 * (`translations.tr`). Wrap the part of the tree showing that response.
 */
export function ServerTranslations({
  table,
  children,
}: {
  table: Readonly<Record<string, string>> | undefined;
  children: ReactNode;
}) {
  return (
    <ResponseTranslations.Provider value={table ?? {}}>{children}</ResponseTranslations.Provider>
  );
}

/**
 * Text the server wrote, shown honestly in the active language.
 *
 * In Turkish, a reviewed rendering replaces the sentence only when the whole
 * sentence is a known constant or matches one catalogued engine sentence
 * shape (`i18n/serverTemplates.ts`). Otherwise the server's English is shown as it
 * is, marked `lang="en"` (so a screen reader switches voice) and, where
 * `note` is set, with a short indication that it is server text.
 */
export function ServerText({
  text,
  as: Tag = 'span',
  className,
  note = false,
}: {
  text: string;
  as?: 'span' | 'p' | 'li' | 'dd' | 'div';
  className?: string;
  note?: boolean;
}) {
  const { locale } = useLocale();
  const t = useT();
  const fromResponse = useContext(ResponseTranslations);
  if (locale === 'en') return <Tag className={className}>{text}</Tag>;
  const key = text.trim();
  const translated = fromResponse[key] ?? serverRendererFor(locale)?.(key);
  if (translated) return <Tag className={className}>{translated}</Tag>;
  return (
    <Tag className={className} lang="en">
      {text}
      {note ? (
        <span className="server-text-note" lang={locale} title={t.common.serverLanguageNote}>
          {' '}
          (EN)
        </span>
      ) : null}
    </Tag>
  );
}

/** Whether a server sentence has a reviewed rendering in the active locale. */
export function useServerText(): (text: string) => string {
  const { locale } = useLocale();
  const fromResponse = useContext(ResponseTranslations);
  return (text: string) => {
    if (locale === 'en') return text;
    const key = text.trim();
    return fromResponse[key] ?? serverRendererFor(locale)?.(key) ?? text;
  };
}
