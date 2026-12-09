import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { setActiveLocale } from '../i18n/locale';
import { postJson } from './client';

/**
 * The display language travels as `Accept-Language`, never in the body, so a
 * financial request is the same JSON in either language.
 */
describe('request language', () => {
  afterEach(() => {
    setActiveLocale('en');
    vi.unstubAllGlobals();
  });

  async function send(locale: 'en' | 'tr') {
    setActiveLocale(locale);
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await postJson(
      '/analysis',
      { symbol: 'SYNTH-IDX', entry_price: '1077.5' },
      z.object({ ok: z.boolean() }),
    );
    const init = (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1];
    return { body: init.body, headers: init.headers as Record<string, string> };
  }

  it('sends an identical body in English and Turkish and states the language in a header', async () => {
    const english = await send('en');
    const turkish = await send('tr');
    expect(turkish.body).toBe(english.body);
    expect(english.headers['Accept-Language']).toBe('en');
    expect(turkish.headers['Accept-Language']).toBe('tr');
  });
});
