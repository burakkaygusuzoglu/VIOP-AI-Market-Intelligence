import { describe, expect, it } from 'vitest';
import { parseLocalizedDecimal } from './input';

describe('parseLocalizedDecimal', () => {
  it.each([
    ['en', '12450.75', '12450.75'],
    ['en', '12,450.75', '12450.75'],
    ['en', '-0.25', '-0.25'],
    ['en', '1,000', '1000'],
    ['tr', '12.450,75', '12450.75'],
    ['tr', '12450,75', '12450.75'],
    ['tr', '0,25', '0.25'],
    ['tr', '1.5', '1.5'],
    ['tr', '1.000.000', '1000000'],
    ['tr', '-3,5', '-3.5'],
    ['tr', '1 000,5', '1000.5'],
  ] as const)('%s %s -> %s', (locale, text, expected) => {
    expect(parseLocalizedDecimal(text, locale)).toBe(expected);
  });

  it.each([
    ['en', ''],
    ['en', 'abc'],
    ['en', '1,2,3'],
    ['en', '12,45.6'],
    ['en', '1.2.3'],
    ['en', '1e5'],
    ['tr', '1.500'],
    ['tr', '12.45.6'],
    ['tr', '1,2,3'],
    ['tr', '12,450.75'],
  ] as const)('refuses ambiguous or malformed %s %s', (locale, text) => {
    expect(parseLocalizedDecimal(text, locale)).toBeNull();
  });

  it('never turns minus zero into a signed value', () => {
    expect(parseLocalizedDecimal('-0', 'en')).toBe('0');
  });
});
