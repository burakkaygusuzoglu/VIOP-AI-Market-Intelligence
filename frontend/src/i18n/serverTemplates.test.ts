import { describe, expect, it } from 'vitest';
import corpus from './serverTemplates.corpus.json';
import { renderTurkish, SERVER_TEMPLATES, templateIdOf } from './serverTemplates';
import { renderServerTurkish } from './messages/tr/turkish';
import { SERVER_TEXT_TR } from './serverText';

/**
 * `serverTemplates.corpus.json` is every distinct English sentence the
 * Research Demo API returned for analyses of both shipped symbols over six
 * history windows, the stored backtest and validation runs, performance and
 * sources (collected by `frontend/scripts/collect-server-prose.py`). Why-engine
 * sentences are excluded: they carry their own `translations.tr` table.
 */
const SENTENCES = Object.keys(corpus as Record<string, string[]>);
const NUMBER = /\d+(?:[.,]\d+)?/g;
/** Sentences rendered by the catalogue, not by a reviewed whole constant. */
const TEMPLATED = SENTENCES.filter((sentence) => SERVER_TEXT_TR[sentence] === undefined);

describe('engine sentence catalogue', () => {
  it('renders every sentence the demo API produced', () => {
    const missing = SENTENCES.filter((sentence) => renderServerTurkish(sentence) === null);
    expect(missing).toEqual([]);
  });

  it('carries every canonical number through unchanged except the decimal mark', () => {
    for (const sentence of TEMPLATED) {
      const rendered = renderServerTurkish(sentence) ?? '';
      const before = (sentence.match(NUMBER) ?? []).map((n) => n.replace('.', ','));
      const after = rendered.match(NUMBER) ?? [];
      expect([...after].sort(), sentence).toEqual([...before].sort());
    }
  });

  it('keeps identifiers, timeframes and timestamps verbatim', () => {
    const tokens = /\b(?:[A-Z][A-Z0-9]*_[A-Z0-9_]+|\d+[MHDW]|\d{4}-\d\d-\d\dT[\d:+]+)\b/g;
    for (const sentence of TEMPLATED) {
      const rendered = renderServerTurkish(sentence) ?? '';
      for (const token of sentence.match(tokens) ?? []) {
        expect(rendered, sentence).toContain(token);
      }
    }
  });

  it('uses stable unique ids and the same slots in both languages', () => {
    const ids = SERVER_TEMPLATES.map((template) => template.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const template of SERVER_TEMPLATES) {
      const en = [...template.en.matchAll(/\{(\w+):\w+\}/g)].map((m) => m[1]).sort();
      const tr = [...template.tr.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      expect(tr, template.id).toEqual(en);
    }
  });

  it('never matches a fragment, an altered sentence or an unknown word', () => {
    const known = 'the EMAs are stacked bullish; ADX 29.7 is at or above the 25.0 threshold';
    expect(renderTurkish(known)).not.toBeNull();
    expect(renderTurkish(`${known} today`)).toBeNull();
    expect(renderTurkish(`Note: ${known}`)).toBeNull();
    expect(renderTurkish(known.replace('bullish', 'sideways'))).toBeNull();
    expect(renderTurkish(known.replace('29.7', 'many'))).toBeNull();
    expect(renderTurkish('the EMAs are stacked bullish')).toBeNull();
  });

  it('renders a composite only when every part is catalogued', () => {
    expect(
      renderTurkish('BREAKOUT @ 1D: BULLISH/MODERATE. the broken zone 10.0-11.0 held on retest'),
    ).toBe('BREAKOUT @ 1D: BULLISH/MODERATE. kırılan 10,0–11,0 bölgesi yeniden testte tuttu');
    expect(renderTurkish('BREAKOUT @ 1D: BULLISH/MODERATE. something new happened')).toBeNull();
  });

  it('matches a sentence a screen capitalised for display, and keeps it capitalised', () => {
    // ScenarioPanel raises the first letter of a pending condition's reason.
    expect(renderTurkish('The SETUP timeframe produced no reading')).toBe(
      'SETUP zaman dilimi okuma üretmedi',
    );
    expect(renderTurkish('No timeframe shows structure supporting this case')).toBe(
      'Hiçbir zaman dilimi bu senaryoyu destekleyen bir yapı göstermiyor',
    );
    // Only the first letter is normalised; the rest must still match exactly.
    expect(renderTurkish('The SETUP Timeframe produced no reading')).toBeNull();
  });

  it('keeps indicator names and periods verbatim, and only for known indicators', () => {
    expect(renderTurkish('RSI (14)')).toBe('RSI (14)');
    expect(renderTurkish('ATR (14)')).toBe('ATR (14)');
    expect(renderTurkish('RSI (1D)')).toBe('RSI (1D)');
    expect(renderTurkish('Risk amount')).toBe('Risk tutarı');
    expect(renderTurkish('FOO (14)')).toBeNull();
    expect(renderTurkish('RSI (fourteen)')).toBeNull();
  });

  it('names the stable id of a rendered sentence', () => {
    expect(templateIdOf('no crossover on this candle')).toBe('trace.no_crossover');
    expect(templateIdOf('an unknown sentence')).toBeNull();
  });
});
