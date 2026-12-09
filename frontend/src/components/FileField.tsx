import { useRef, type InputHTMLAttributes } from 'react';
import { useT } from '../i18n';
import './FileField.css';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'>;

/**
 * A file input whose visible control is in the reader's language.
 *
 * The browser draws a native file input's "Choose File / No file chosen" in
 * its own UI language, which a page cannot translate. The real input stays in
 * the DOM - focusable, labelled, and the element tests and automation drive -
 * but is visually hidden; a localized button beside it opens the same picker.
 * The button is hidden from assistive technology, so the input's own
 * accessible name is the only one announced.
 */
export function FileField(props: Props) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  return (
    <span className="file-field">
      <input {...props} ref={input} type="file" className="file-field__input" />
      <button
        type="button"
        className="file-field__button"
        aria-hidden="true"
        tabIndex={-1}
        disabled={props.disabled}
        onClick={() => input.current?.click()}
      >
        {t.common.chooseFile}
      </button>
    </span>
  );
}
