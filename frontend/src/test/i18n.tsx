import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { LocaleProvider } from '../i18n';
import { setActiveLocale } from '../i18n/locale';

/** Render inside a Turkish locale (formatting included). */
export function renderTr(ui: ReactElement): RenderResult {
  setActiveLocale('tr');
  return render(<LocaleProvider initial="tr">{ui}</LocaleProvider>);
}

/**
 * Common English words. Two or more of them in one text node of a Turkish
 * render means interface text was left untranslated. Kept to function words
 * and UI verbs that no Turkish sentence contains, so a symbol, an indicator
 * name or a code never trips it.
 */
const ENGLISH = new Set([
  'the',
  'and',
  'or',
  'of',
  'to',
  'is',
  'are',
  'was',
  'not',
  'no',
  'this',
  'that',
  'with',
  'for',
  'from',
  'on',
  'in',
  'at',
  'by',
  'be',
  'has',
  'have',
  'it',
  'its',
  'an',
  'a',
  'can',
  'cannot',
  'will',
  'when',
  'which',
  'what',
  'run',
  'open',
  'close',
  'select',
  'choose',
  'upload',
  'start',
  'stop',
  'show',
  'hide',
  'view',
  'loading',
  'available',
  'unavailable',
  'data',
  'result',
  'results',
  'position',
  'positions',
  'trade',
  'trades',
  'none',
  'yet',
  'there',
  'here',
  'your',
  'you',
  'only',
  'never',
  'every',
  'each',
  'any',
  'all',
  'more',
]);

/**
 * Text nodes of a Turkish render that read as English. Skips anything inside
 * `lang="en"` (server text shown honestly in English), `code`/`pre`/`kbd`
 * (identifiers) and `[data-i18n-exempt]` (user content, raw data).
 */
export function englishLeftovers(root: HTMLElement): string[] {
  const found: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent) continue;
    if (parent.closest('[lang="en"], code, pre, kbd, [data-i18n-exempt]')) continue;
    const text = node.textContent?.trim() ?? '';
    if (text === '') continue;
    // Whole Unicode words: `[a-z]+` would split "için" into "i" + "n" + "in".
    const words = text.toLocaleLowerCase('en').match(/\p{L}+/gu) ?? [];
    const hits = words.filter((word) => ENGLISH.has(word));
    if (hits.length >= 2 || (words.length === 1 && hits.length === 1 && text.length > 3)) {
      found.push(text);
    }
  }
  // Attributes a user hears or sees on hover are interface text too.
  for (const element of root.querySelectorAll<HTMLElement>(
    '[aria-label], [title], [placeholder]',
  )) {
    if (element.closest('[lang="en"], [data-i18n-exempt]')) continue;
    for (const name of ['aria-label', 'title', 'placeholder']) {
      const value = element.getAttribute(name);
      if (!value) continue;
      const words = value.toLocaleLowerCase('en').match(/\p{L}+/gu) ?? [];
      if (words.filter((word) => ENGLISH.has(word)).length >= 2) found.push(`[${name}] ${value}`);
    }
  }
  return found;
}
