/**
 * The shape every translation must match.
 *
 * English is written first and is the type. Turkish is checked against it:
 * a missing key, an extra key, a string where a function belongs or a function
 * with different parameters is a compile error. `i18n.test.ts` repeats the key
 * check at runtime and also proves that each interpolating function reads the
 * same parameters in both languages (TypeScript alone would accept a Turkish
 * function that ignores one).
 *
 * Interpolation is a plain function, not a `{placeholder}` mini-language: the
 * parameters are typed, Turkish word order and suffixes are written naturally
 * (`${count} pozisyon`), and there is nothing to parse at runtime.
 */
export type Messages<T> = {
  readonly [K in keyof T]: T[K] extends (...args: infer A) => string
    ? (...args: A) => string
    : T[K] extends string
      ? string
      : Messages<T[K]>;
};

export interface Bilingual<T> {
  readonly en: T;
  readonly tr: Messages<T>;
}

/** Declare one namespace's English and Turkish messages together. */
export function defineMessages<T>(messages: { en: T; tr: Messages<T> }): Bilingual<T> {
  return messages;
}
