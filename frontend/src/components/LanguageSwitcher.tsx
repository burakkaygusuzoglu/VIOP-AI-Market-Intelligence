import { loadLocale, useLocale, useT } from '../i18n';
import { LOCALES } from '../i18n/locale';
import './LanguageSwitcher.css';

/**
 * EN / TR. A radio group, so it is one tab stop with arrow-key selection and
 * announces the current choice. Switching changes text only: forms, results
 * and the active screen are untouched.
 */
export function LanguageSwitcher() {
  const t = useT().shell.language;
  const { locale, setLocale, pending } = useLocale();
  const warm = () => {
    for (const option of LOCALES) void loadLocale(option).catch(() => undefined);
  };
  return (
    <fieldset
      className="language-switcher"
      aria-busy={pending !== null}
      onPointerEnter={warm}
      onFocus={warm}
    >
      <legend className="language-switcher__legend">{t.legend}</legend>
      {LOCALES.map((option) => (
        <label key={option} className="language-switcher__option" lang={option} title={t[option]}>
          <input
            type="radio"
            name="language"
            value={option}
            checked={locale === option}
            onChange={() => setLocale(option)}
          />
          <span aria-hidden="true">{option.toUpperCase()}</span>
          <span className="visually-hidden">{t[option]}</span>
        </label>
      ))}
    </fieldset>
  );
}
