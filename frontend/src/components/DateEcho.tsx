import { formatTimestamp } from '../format/display';
import { useLocale, useT } from '../i18n';
import { INTL_TAG } from '../i18n/locale';
import './DateEcho.css';

/**
 * The value of a native date or date-time input, restated in the product's
 * language.
 *
 * A browser draws its own date picker in the *browser's* language and order
 * (Chrome ignores the `lang` attribute), so a Turkish page can show an English
 * "mm/dd/yyyy" picker. The input keeps its native control - it is accessible
 * and needs no dependency - and this line says unambiguously, in the active
 * language and in UTC, which moment was chosen.
 */
export function DateEcho({
  id,
  value,
  kind,
}: {
  readonly id: string;
  readonly value: string;
  readonly kind: 'date' | 'datetime';
}) {
  const t = useT();
  const { locale } = useLocale();
  // The element is always present - empty until a value is chosen - so the
  // input's aria-describedby always points at something, and the live region
  // exists before its first announcement.
  if (!value) return <span className="date-echo" id={id} aria-live="polite" />;
  let shown: string;
  if (kind === 'datetime') {
    shown = formatTimestamp(`${value.length === 16 ? `${value}:00` : value}Z`);
  } else {
    const parsed = new Date(`${value}T00:00:00Z`);
    shown = Number.isNaN(parsed.getTime())
      ? value
      : new Intl.DateTimeFormat(INTL_TAG[locale], { dateStyle: 'long', timeZone: 'UTC' }).format(
          parsed,
        );
  }
  return (
    <span className="date-echo" id={id} aria-live="polite">
      {t.common.dateEcho(shown)}
    </span>
  );
}
