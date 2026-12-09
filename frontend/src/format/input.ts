import { activeLocale, type Locale } from '../i18n/locale';

/**
 * Read a number a person typed into the canonical decimal string the API takes
 * (`1234.5`), or `null` when the text is not unambiguously a number.
 *
 * Explicit rules, not character replacement:
 * - English: `.` is the decimal point; `,` may only group thousands
 *   (`12,450.75`).
 * - Turkish: `,` is the decimal comma; `.` may only group thousands
 *   (`12.450,75`). A lone `.` with no comma is also accepted as a decimal point
 *   when it cannot be a grouping separator (`1.5`, `0.25`), because people
 *   paste canonical values; `1.500` is ambiguous in Turkish and is refused
 *   rather than guessed.
 * - Grouping must be in threes; anything else (`1,2,3`, `12.45.6`) is refused.
 *
 * The result is a string, never a float, so no digit is lost on the way to
 * the server's `Decimal`.
 */
export function parseLocalizedDecimal(
  text: string,
  locale: Locale = activeLocale(),
): string | null {
  // NBSP (U+00A0) and NARROW NBSP (U+202F) are thousands separators in some
  // keyboard layouts and in Intl output; they are dropped like spaces.
  const raw = text.trim().replace(/[\s\u00a0\u202f]/g, '');
  if (raw === '') return null;
  const sign = raw.startsWith('-') ? '-' : '';
  const body = raw.replace(/^[-+]/, '');
  const decimal = locale === 'tr' ? ',' : '.';
  const group = locale === 'tr' ? '.' : ',';

  let canonical: string | null;
  if (body.includes(decimal)) {
    canonical = split(body, decimal, group);
  } else if (locale === 'tr' && /^\d+\.\d+$/.test(body) && !/^\d{1,3}\.\d{3}$/.test(body)) {
    // `1.5` / `0.25` / `12345.6`: a single dot that cannot be a thousands group.
    canonical = body;
  } else if (locale === 'tr' && /^\d{1,3}\.\d{3}$/.test(body)) {
    // `1.500`: fifteen hundred to a Turkish reader, one and a half to anyone
    // pasting a canonical value. Refused; `1500` or `1,5` is unambiguous.
    canonical = null;
  } else {
    canonical = whole(body, group);
  }
  if (canonical === null) return null;
  return sign && /[1-9]/.test(canonical) ? `${sign}${canonical}` : canonical;
}

function split(body: string, decimal: string, group: string): string | null {
  const parts = body.split(decimal);
  if (parts.length !== 2) return null;
  const [integer = '', fraction = ''] = parts;
  if (!/^\d+$/.test(fraction)) return null;
  const digits = whole(integer === '' ? '0' : integer, group);
  return digits === null ? null : `${digits}.${fraction}`;
}

function whole(text: string, group: string): string | null {
  if (/^\d+$/.test(text)) return text;
  const escaped = group === '.' ? '\\.' : group;
  const grouped = new RegExp(`^\\d{1,3}(${escaped}\\d{3})+$`);
  return grouped.test(text) ? text.split(group).join('') : null;
}
