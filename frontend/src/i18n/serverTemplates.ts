/**
 * Turkish presentation of the English sentences the deterministic engines
 * write (reasons, requirements, verdict details, Pro-mode evidence lines).
 *
 * Every entry has a **stable message id** and a whole-sentence English shape
 * with **typed parameters**. A sentence is rendered in Turkish only when the
 * *entire* sentence matches one shape (the pattern is anchored at both ends)
 * and every parameter parses as its declared type:
 *
 * - `num`   a decimal number; shown with the Turkish decimal comma, because a
 *           dot is the Turkish thousands separator and `1167.5` would
 *           otherwise read as eleven thousand. The digits never change.
 * - `zone`  a price range `low-high`, numbers as above.
 * - `tf`    a timeframe identifier (`1H`, `15M`, `1D`), verbatim.
 * - `time`  an ISO-8601 timestamp, verbatim.
 * - `code`  / `codes` machine identifiers, verbatim (they are API values).
 * - `roles` a list of identifiers or `none`.
 * - `dir*`, `zk`, `ab`, `updown`  closed English word sets with a reviewed
 *           Turkish word for each member; any other word fails the match.
 * - `text`  a nested sentence, which must itself match an entry.
 *
 * Nothing is matched by fragment: if the server's wording changes, the
 * sentence no longer matches and the English original is shown, marked
 * `lang="en"`. Canonical values (numbers, identifiers, timestamps) are
 * carried through unchanged; only the surrounding words are localised.
 */

type SlotType =
  | 'num'
  | 'zone'
  | 'tf'
  | 'time'
  | 'code'
  | 'codes'
  | 'roles'
  | 'sym'
  | 'dirAdj'
  | 'dirAdv'
  | 'dirN'
  | 'zk'
  | 'ab'
  | 'updown'
  | 'side'
  | 'constraint'
  | 'state'
  | 'dimension'
  | 'levels'
  | 'blocker'
  | 'tfs'
  | 'indicator'
  | 'text';

export interface ServerTemplate {
  /** Stable message identifier. Never reuse an id for a different shape. */
  readonly id: string;
  /** English shape with `{name:type}` slots. */
  readonly en: string;
  /** Turkish rendering with `{name}` slots. */
  readonly tr: string;
}

const WORDS: Partial<Record<SlotType, Readonly<Record<string, string>>>> = {
  dirAdj: { bullish: 'yükseliş yönlü', bearish: 'düşüş yönlü', neutral: 'nötr' },
  dirAdv: { bullish: 'yükseliş yönünde', bearish: 'düşüş yönünde', neutral: 'nötr' },
  dirN: { bullish: 'yükseliş', bearish: 'düşüş', neutral: 'nötr' },
  zk: { support: 'destek', resistance: 'direnç' },
  ab: { above: 'üzerinde', below: 'altında' },
  updown: { upward: 'yukarı', downward: 'aşağı' },
  side: { long: 'uzun', short: 'kısa' },
  constraint: {
    risk: 'risk',
    margin: 'teminat',
    'the configured contract(s) cap': 'yapılandırılmış sözleşme üst sınırı',
  },
  state: {
    'waiting for confirmation': 'onay bekleniyor',
    forming: 'oluşuyor',
    'not active': 'etkin değil',
    confirmed: 'onaylandı',
  },
  dimension: {
    setup: 'kurulum',
    regime: 'rejim',
    ai_verdict: 'yapay zekâ değerlendirmesi',
    venue: 'işlem yeri',
    signal: 'sinyal',
  },
  // Position-sizing blockers (app/domain/risk/sizing.py). A tick-grid
  // blocker is not listed, so a sentence naming one stays in English.
  blocker: {
    'no initial margin was supplied': 'başlangıç teminatı sağlanmadı',
    'the initial margin is not a verified current fact':
      'başlangıç teminatı doğrulanmış güncel bir bilgi değil',
  },
};

const NUM = String.raw`[-+]?\d+(?:\.\d+)?`;
const CODE = String.raw`[A-Z][A-Z0-9_]*`;
const PATTERNS: Record<SlotType, string> = {
  num: NUM,
  zone: `${NUM}-${NUM}`,
  tf: String.raw`\d+[MHDW]`,
  time: String.raw`\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)`,
  code: CODE,
  codes: `${CODE}(?:, ${CODE})*`,
  roles: `none|${CODE}(?:, ${CODE})*`,
  sym: String.raw`[A-Z0-9][A-Z0-9*-]*`,
  dirAdj: 'bullish|bearish|neutral',
  dirAdv: 'bullish|bearish|neutral',
  dirN: 'bullish|bearish|neutral',
  zk: 'support|resistance',
  ab: 'above|below',
  updown: 'upward|downward',
  side: 'long|short',
  constraint: String.raw`risk|margin|the configured contract\(s\) cap`,
  state: 'waiting for confirmation|forming|not active|confirmed',
  dimension: 'setup|regime|ai_verdict|venue|signal',
  levels: String.raw`(?:stop|target \d+)(?:, (?:stop|target \d+))*`,
  blocker: 'no initial margin was supplied|the initial margin is not a verified current fact',
  tfs: String.raw`\d+[MHDW](?:(?:, | and )\d+[MHDW])*`,
  indicator: 'RSI|ATR|ADX|EMA|MACD',
  text: '.+?',
};

/* ------------------------------------------------------------------ */
/* The catalogue. Grouped by the engine that writes the sentence.      */
/* ------------------------------------------------------------------ */

export const SERVER_TEMPLATES: readonly ServerTemplate[] = [
  // --- composite Pro-mode prefixes (the identifiers stay verbatim) ---
  {
    id: 'pro.evidence',
    en: '{kind:code} @ {tf:tf}: {dir:code}/{strength:code}. {detail:text}',
    tr: '{kind} @ {tf}: {dir}/{strength}. {detail}',
  },
  {
    id: 'pro.component',
    en: '{component:code}: {score:num}/{max:num}. {detail:text}',
    tr: '{component}: {score}/{max}. {detail}',
  },
  {
    id: 'pro.component_unavailable',
    en: '{component:code}: UNAVAILABLE, weight={weight:num} excluded. {detail:text}',
    tr: '{component}: UNAVAILABLE, ağırlık={weight} hariç. {detail}',
  },
  {
    id: 'pro.requirement',
    en: '{requirement:code}={status:code}. {detail:text}',
    tr: '{requirement}={status}. {detail}',
  },
  { id: 'pro.state', en: 'state={state:code}. {detail:text}', tr: 'durum={state}. {detail}' },
  {
    id: 'pro.outcome',
    en: 'outcome={outcome:code}. {detail:text}',
    tr: 'sonuç={outcome}. {detail}',
  },
  {
    id: 'pro.conflict',
    en: '{kind:code} [{severity:code}] {detail:text}',
    tr: '{kind} [{severity}] {detail}',
  },
  { id: 'pro.coded', en: '{code:code}: {detail:text}', tr: '{code}: {detail}' },

  // --- evidence engine: structure ---
  {
    id: 'structure.choch',
    en: 'CHOCH through {level:num}: character change away from a {dir:dirAdj} structure',
    tr: '{level} üzerinden CHOCH: {dir} yapıdan karakter değişimi',
  },
  {
    id: 'structure.bos',
    en: 'BOS through {level:num}: continuation of the {dir:dirAdj} structure',
    tr: '{level} üzerinden BOS: {dir} yapının devamı',
  },
  {
    id: 'structure.level_break',
    en: 'LEVEL_BREAK through {level:num}: no directional structure preceded it, so it says nothing about continuation',
    tr: '{level} üzerinden LEVEL_BREAK: öncesinde yönlü bir yapı yoktu; bu yüzden devam hakkında bir şey söylemez',
  },
  {
    id: 'structure.unclean',
    en: 'structure reads {dir:dirAdv}, though the swings do not alternate cleanly',
    tr: 'yapı {dir} okunuyor, ancak salınımlar düzenli biçimde ardışık değil',
  },
  {
    id: 'structure.clean',
    en: 'swings alternate cleanly and read {dir:dirAdv}',
    tr: 'salınımlar düzenli biçimde ardışık ve {dir} okunuyor',
  },
  {
    id: 'structure.expanding',
    en: 'structure is expanding, which favours neither side',
    tr: 'yapı genişliyor; bu, iki taraftan hiçbirini desteklemez',
  },
  {
    id: 'structure.too_few_swings',
    en: 'not enough confirmed swings to establish a structural bias',
    tr: 'yapısal bir yön belirlemek için yeterli onaylı salınım yok',
  },

  // --- evidence engine: trend and momentum ---
  {
    id: 'trend.ema_stacked_strong',
    en: 'the EMAs are stacked {dir:dirAdv}; ADX {adx:num} is at or above the {threshold:num} threshold',
    tr: "EMA'lar {dir} sıralanmış; ADX {adx}, {threshold} eşiğinde veya üzerinde",
  },
  {
    id: 'trend.ema_stacked_weak',
    en: 'the EMAs are stacked {dir:dirAdv}; ADX {adx:num} is below the {threshold:num} threshold',
    tr: "EMA'lar {dir} sıralanmış; ADX {adx}, {threshold} eşiğinin altında",
  },
  {
    id: 'trend.ema_interleaved',
    en: 'the EMAs are interleaved rather than stacked, so they favour neither side',
    tr: "EMA'lar sıralı değil, iç içe; bu yüzden iki taraftan hiçbirini desteklemez",
  },
  {
    id: 'trend.ema_warmup',
    en: 'EMA alignment is not computable yet: the moving averages are still in warm-up',
    tr: 'EMA dizilimi henüz hesaplanamıyor: hareketli ortalamalar hâlâ ısınma aşamasında',
  },
  {
    id: 'momentum.both',
    en: 'RSI and MACD both lean {dir:dirAdv} (RSI {rsi:num}, MACD histogram {hist:num})',
    tr: 'RSI ve MACD ikisi de {dir} eğilimli (RSI {rsi}, MACD histogramı {hist})',
  },
  {
    id: 'momentum.one',
    en: 'only one momentum reading leans {dir:dirAdv} (RSI {rsi:num}, MACD histogram {hist:num})',
    tr: 'yalnızca bir momentum okuması {dir} eğilimli (RSI {rsi}, MACD histogramı {hist})',
  },
  {
    id: 'momentum.disagree',
    en: 'RSI and MACD disagree, so neither casts a deciding vote (RSI {rsi:num}, MACD histogram {hist:num})',
    tr: 'RSI ve MACD farklı yönleri gösteriyor; bu yüzden hiçbiri belirleyici değil (RSI {rsi}, MACD histogramı {hist})',
  },
  {
    id: 'momentum.warmup',
    en: 'neither RSI nor MACD has finished warming up',
    tr: 'ne RSI ne de MACD ısınma aşamasını tamamladı',
  },
  {
    id: 'intraday.vwap',
    en: 'the close {close:num} is {side:ab} VWAP {vwap:num}, which is anchored to the UTC calendar day because verified session hours are unavailable',
    tr: 'kapanış {close}, VWAP {vwap} {side}; doğrulanmış seans saatleri bulunmadığından VWAP UTC takvim gününe sabitlenmiştir',
  },

  // --- evidence engine: zones, breakouts, retests, volume ---
  {
    id: 'zone.proximity',
    en: '{kind:zk} zone {zone:zone} sits {side:ab} the close {close:num} with {touches:num} touches (zone score {score:num}, not a probability)',
    tr: '{kind} bölgesi {zone}, kapanış {close} değerinin {side}; {touches} temas (bölge puanı {score}, olasılık değildir)',
  },
  {
    id: 'zone.proximity_atr',
    en: 'level proximity needs ATR, which is not computable yet',
    tr: 'seviye yakınlığı ATR gerektirir; ATR henüz hesaplanamıyor',
  },
  {
    id: 'breakout.confirmed',
    en: 'confirmed break of the {kind:zk} zone {zone:zone} at {price:num}',
    tr: '{kind} bölgesi {zone}, {price} seviyesinde onaylı olarak kırıldı',
  },
  {
    id: 'breakout.failed',
    en: 'the {dir:dirAdj} break of {zone:zone} failed and price returned inside the zone',
    tr: '{zone} bölgesinin {dir} kırılımı başarısız oldu ve fiyat bölgenin içine döndü',
  },
  {
    id: 'breakout.volume_above',
    en: 'the break carried above-threshold participation (relative volume {rv:num})',
    tr: 'kırılım eşiğin üzerinde katılımla gerçekleşti (göreli hacim {rv})',
  },
  {
    id: 'breakout.volume_below',
    en: 'the break carried below-threshold participation, which neither confirms nor denies it (relative volume {rv:num})',
    tr: 'kırılım eşiğin altında katılımla gerçekleşti; bu, kırılımı ne doğrular ne de çürütür (göreli hacim {rv})',
  },
  {
    id: 'retest.held',
    en: 'the broken zone {zone:zone} held on retest',
    tr: 'kırılan {zone} bölgesi yeniden testte tuttu',
  },
  {
    id: 'retest.failed',
    en: 'the broken zone {zone:zone} failed on retest',
    tr: 'kırılan {zone} bölgesi yeniden testte tutmadı',
  },
  {
    id: 'volume.divergence_hh',
    en: 'price/volume divergence between confirmed swings: higher high on lower volume: price {p1:num} -> {p2:num}, volume {v1:num} -> {v2:num} ({change:num}%)',
    tr: 'onaylı salınımlar arasında fiyat/hacim uyumsuzluğu: daha düşük hacimle daha yüksek tepe: fiyat {p1} -> {p2}, hacim {v1} -> {v2} (%{change})',
  },
  {
    id: 'volume.divergence_ll',
    en: 'price/volume divergence between confirmed swings: lower low on lower volume: price {p1:num} -> {p2:num}, volume {v1:num} -> {v2:num} ({change:num}%)',
    tr: 'onaylı salınımlar arasında fiyat/hacim uyumsuzluğu: daha düşük hacimle daha düşük dip: fiyat {p1} -> {p2}, hacim {v1} -> {v2} (%{change})',
  },

  // --- regime classifier ---
  {
    id: 'regime.breakout',
    en: 'regime is {regime:code}: a confirmed {way:updown} breakout occurred within the last {n:num} candles',
    tr: 'rejim {regime}: son {n} mum içinde onaylı bir {way} kırılım gerçekleşti',
  },
  {
    id: 'regime.strong_trend',
    en: 'regime is {regime:code}: {dir:dirAdj} structure and a {dir2:dirAdj} EMA stack, with ADX {adx:num} >= {threshold:num}',
    tr: 'rejim {regime}: {dir} yapı ve {dir2} EMA dizilimi, ADX {adx} >= {threshold}',
  },
  {
    id: 'regime.range',
    en: 'regime is {regime:code}: no directional structure ({structure:code}) and ADX {adx:num} below {threshold:num}, volatility {volatility:code}',
    tr: 'rejim {regime}: yönlü yapı yok ({structure}) ve ADX {adx}, {threshold} altında; oynaklık {volatility}',
  },
  {
    id: 'regime.uncertain_warmup',
    en: 'regime is {regime:code}: ADX or the EMA stack is still warming up; no regime can be read yet',
    tr: 'rejim {regime}: ADX veya EMA dizilimi hâlâ ısınma aşamasında; henüz rejim okunamıyor',
  },
  {
    id: 'regime.uncertain_disagree',
    en: 'regime is {regime:code}: structure ({structure:code}), EMA stack ({stack:code}) and ADX {adx:num} do not agree on any regime',
    tr: 'rejim {regime}: yapı ({structure}), EMA dizilimi ({stack}) ve ADX {adx} hiçbir rejimde uzlaşmıyor',
  },
  {
    id: 'regime.trending_same',
    en: 'a trending regime in the same direction',
    tr: 'aynı yönde trendli bir rejim',
  },
  {
    id: 'regime.non_trending',
    en: 'a non-trending regime neither helps nor blocks',
    tr: 'trendsiz bir rejim ne yardımcı olur ne de engeller',
  },
  {
    id: 'regime.against',
    en: 'the regime trends against this case',
    tr: 'rejim bu senaryonun tersine trend gösteriyor',
  },

  // --- scenario engine ---
  {
    id: 'scenario.waiting_on',
    en: 'waiting on: {requirements:codes}',
    tr: 'beklenen koşullar: {requirements}',
  },
  {
    id: 'scenario.outstanding',
    en: 'the case is {state:code}; outstanding: {requirements:codes}',
    tr: 'senaryo {state}; karşılanmamış koşullar: {requirements}',
  },
  {
    id: 'scenario.forming_bias',
    en: 'some evidence supports this case, but the {tf:tf} bias reads {dir:dirAdv}',
    tr: 'bazı kanıtlar bu senaryoyu destekliyor, ancak {tf} yön zaman dilimi {dir} okunuyor',
  },
  {
    id: 'scenario.all_directional',
    en: 'every timeframe reading is directional',
    tr: 'her zaman dilimi okuması yönlü',
  },
  {
    id: 'scenario.no_support',
    en: 'no evidence group supports this case',
    tr: 'hiçbir kanıt grubu bu senaryoyu desteklemiyor',
  },
  {
    id: 'scenario.neutral_confirmed',
    en: 'every timeframe that could be read ({n:num}) favours neither side',
    tr: 'okunabilen her zaman dilimi ({n}) iki taraftan hiçbirini desteklemiyor',
  },
  {
    id: 'scenario.neutral_forming',
    en: '{n:num} timeframe(s) favour neither side while {m:num} read directionally',
    tr: '{n} zaman dilimi hiçbir tarafı desteklemiyor, {m} zaman dilimi ise yönlü okunuyor',
  },
  {
    id: 'scenario.range_forming',
    en: '{tf:tf} is ranging and this case is {state:code}, so there is no edge of the range to work from',
    tr: '{tf} yatay seyrediyor ve bu senaryo {state}; bu yüzden üzerinde çalışılacak bir bant kenarı yok',
  },
  { id: 'req.tf_reads', en: '{tf:tf} reads {dir:dirAdv}', tr: '{tf} {dir} okunuyor' },
  {
    id: 'req.role_no_reading',
    en: 'the {role:code} timeframe produced no reading',
    tr: '{role} zaman dilimi okuma üretmedi',
  },
  {
    id: 'req.no_contradiction',
    en: 'no major contradiction is present',
    tr: 'büyük bir çelişki yok',
  },
  {
    id: 'req.structure_none',
    en: 'no timeframe shows structure supporting this case',
    tr: 'hiçbir zaman dilimi bu senaryoyu destekleyen bir yapı göstermiyor',
  },
  {
    id: 'req.structure_some',
    en: '{n:num} timeframe(s) show supporting structure',
    tr: '{n} zaman dilimi destekleyici yapı gösteriyor',
  },
  {
    id: 'req.breakout_supports',
    en: 'a resolved breakout or retest supports this case',
    tr: 'sonuçlanmış bir kırılım veya yeniden test bu senaryoyu destekliyor',
  },
  {
    id: 'req.breakout_against',
    en: 'the resolved breakouts and retests do not support this case',
    tr: 'sonuçlanmış kırılımlar ve yeniden testler bu senaryoyu desteklemiyor',
  },
  {
    id: 'invalidation.choch',
    en: 'a confirmed {dir:dirAdj} change of character on the bias timeframe',
    tr: 'yön zaman diliminde onaylı {dir} bir karakter değişimi',
  },
  {
    id: 'invalidation.bias_reverses',
    en: 'the bias timeframe reading turning {dir:dirAdj}',
    tr: 'yön zaman dilimi okumasının {dir} hâle gelmesi',
  },
  {
    id: 'invalidation.regime',
    en: 'the regime timeframe classifying a {dir:dirAdj} trend',
    tr: 'rejim zaman diliminin {dir} bir trend sınıflandırması',
  },
  {
    id: 'invalidation.breakout',
    en: 'a confirmed {dir:dirAdj} breakout of a zone on any timeframe',
    tr: 'herhangi bir zaman diliminde bir bölgenin onaylı {dir} kırılımı',
  },
  {
    id: 'invalidation.range',
    en: 'a confirmed breakout of the range in either direction',
    tr: 'bandın herhangi bir yönde onaylı kırılımı',
  },

  // --- confluence scorer ---
  {
    id: 'score.groups',
    en: '{support:num} supporting and {oppose:num} opposing group(s) across {n:num} timeframe(s)',
    tr: '{n} zaman diliminde {support} destekleyen ve {oppose} karşı grup',
  },
  {
    id: 'score.neither_way',
    en: 'the evidence was measured and points neither way',
    tr: 'kanıt ölçüldü ve hiçbir yönü göstermiyor',
  },
  {
    id: 'score.alignment',
    en: 'of the {n:num} readable timeframe(s) ({readable:codes}), agreeing with {dir:dirN}: {agree:roles}; disagreeing: {disagree:roles}. Scored over the readable roles by role weight, never averaged; absent roles are scored by {other:code}',
    tr: 'okunabilen {n} zaman diliminden ({readable}) {dir} ile uyumlu: {agree}; uyumsuz: {disagree}. Okunabilen roller üzerinden rol ağırlığıyla puanlanır, asla ortalaması alınmaz; eksik roller {other} tarafından puanlanır',
  },
  {
    id: 'score.alignment_unavailable',
    en: 'alignment is a relation between timeframes and needs at least {min:num} readable readings; {n:num} ({readable:codes}) could be read, so agreement cannot be measured - this is neither agreement nor disagreement',
    tr: 'uyum zaman dilimleri arasındaki bir ilişkidir ve en az {min} okunabilir okuma gerektirir; {n} ({readable}) okunabildi, bu yüzden uyum ölçülemez - bu ne uyumdur ne de uyumsuzluk',
  },
  {
    id: 'score.coverage',
    en: '{n:num} of {total:num} roles readable ({readable:codes}), {pct:num}% of the hierarchy by role weight; missing or unreadable: {missing:roles}',
    tr: '{total} rolden {n} tanesi okunabilir ({readable}), rol ağırlığına göre hiyerarşinin %{pct} kadarı; eksik veya okunamayan: {missing}',
  },
  {
    id: 'score.contradictions',
    en: '{n:num} distinct contradiction(s) charged {charged:num} of {total:num} points, counted once per conflict rather than once per evidence record',
    tr: '{n} ayrı çelişki {total} puanın {charged} kadarını düşürdü; her kanıt kaydı için değil, her çelişki için bir kez sayılır',
  },
  {
    id: 'score.data_availability',
    en: '{n:num} of {total:num} component weight was evaluable',
    tr: '{total} bileşen ağırlığının {n} kadarı değerlendirilebildi',
  },
  {
    id: 'score.data_availability_missing',
    en: '{n:num} of {total:num} component weight was evaluable; unavailable: {missing:codes}',
    tr: '{total} bileşen ağırlığının {n} kadarı değerlendirilebildi; kullanılamayan: {missing}',
  },

  // --- conflicts ---
  {
    id: 'conflict.evidence',
    en: '{tf:tf} carries {bull:num} bullish and {bear:num} bearish observations at MODERATE strength or above; both are reported, neither is netted away',
    tr: '{tf} MODERATE veya üzeri güçte {bull} yükseliş ve {bear} düşüş yönlü gözlem içeriyor; ikisi de raporlanır, hiçbiri diğerine mahsup edilmez',
  },
  {
    id: 'conflict.intra_timeframe',
    en: 'the {tf:tf} regime reads {dir:dirAdv} while its structure reads {dir2:dirAdv}; neither overrules the other',
    tr: '{tf} rejimi {dir} okunurken yapısı {dir2} okunuyor; hiçbiri diğerini geçersiz kılmaz',
  },
  {
    id: 'conflict.minor_between',
    en: 'There is a minor contradiction between {tfs:tfs}.',
    tr: '{tfs} arasında küçük bir çelişki var.',
  },

  // --- analysis pipeline, data and risk ---
  {
    id: 'analysis.no_view',
    en: 'no view was supplied for: {roles:codes}',
    tr: 'şu roller için görünüm sağlanmadı: {roles}',
  },
  {
    id: 'analysis.no_entry_view',
    en: 'no {tf:tf} view was supplied, so the entry context is unknown rather than poor',
    tr: '{tf} görünümü sağlanmadı; bu yüzden giriş bağlamı zayıf değil, bilinmiyor',
  },
  { id: 'analysis.no_data', en: 'No {tf:tf} data was supplied.', tr: '{tf} verisi sağlanmadı.' },
  {
    id: 'analysis.wider_excluded',
    en: 'The {wide:tf} data is known up to {wideEnd:time}, but the narrower {narrow:tf} is known only up to {narrowEnd:time}. The wider timeframe was excluded from the analysis because it covers a period the narrower one cannot see.',
    tr: '{wide} verisi {wideEnd} tarihine kadar biliniyor, ancak daha dar {narrow} yalnızca {narrowEnd} tarihine kadar biliniyor. Daha geniş zaman dilimi, daha darının göremediği bir dönemi kapsadığı için analizden çıkarıldı.',
  },
  {
    id: 'analysis.no_bearish',
    en: 'No bearish evidence was found on any timeframe.',
    tr: 'Hiçbir zaman diliminde düşüş yönlü kanıt bulunamadı.',
  },
  {
    id: 'analysis.no_bullish',
    en: 'No bullish evidence was found on any timeframe.',
    tr: 'Hiçbir zaman diliminde yükseliş yönlü kanıt bulunamadı.',
  },
  {
    id: 'analysis.no_entry',
    en: 'No planned entry price was entered.',
    tr: 'Planlanan giriş fiyatı girilmedi.',
  },
  {
    id: 'analysis.no_stop',
    en: 'No stop price was entered.',
    tr: 'Zarar durdur fiyatı girilmedi.',
  },
  {
    id: 'analysis.no_pending',
    en: 'No confirmation condition is pending.',
    tr: 'Bekleyen onay koşulu yok.',
  },
  { id: 'analysis.no_blocking', en: 'There is no blocking finding.', tr: 'Engelleyici bulgu yok.' },
  {
    id: 'analysis.indicator_warmup',
    en: 'Not enough candles; the indicator cannot be calculated yet.',
    tr: 'Yeterli mum yok; gösterge henüz hesaplanamıyor.',
  },
  {
    id: 'analysis.size_unavailable',
    en: 'Position size could not be calculated.',
    tr: 'Pozisyon büyüklüğü hesaplanamadı.',
  },
  {
    id: 'analysis.missing_dq',
    en: 'a Data Quality verdict for the underlying candles',
    tr: 'dayanak mumlar için bir Veri Kalitesi kararı',
  },
  {
    id: 'analysis.missing_rr',
    en: 'an explicit Phase {phase:num} risk/reward result for a proposed trade',
    tr: 'önerilen bir işlem için açık bir Faz {phase} risk/getiri sonucu',
  },
  {
    id: 'analysis.missing_sizing',
    en: 'an explicit Phase {phase:num} position-sizing result for the account',
    tr: 'hesap için açık bir Faz {phase} pozisyon büyüklüğü sonucu',
  },
  {
    id: 'risk.contracts_permitted',
    en: '{n:num} contract(s) permitted; the binding constraint is {constraint:constraint}',
    tr: '{n} sözleşmeye izin verildi; bağlayıcı kısıt: {constraint}',
  },
  {
    id: 'risk.none_permitted',
    en: 'no position is permitted; the binding constraint is {constraint:constraint}',
    tr: 'pozisyona izin verilmiyor; bağlayıcı kısıt: {constraint}',
  },
  {
    id: 'risk.undetermined',
    en: 'risk sizing permits {n:num} contract(s), but {blocker:blocker}, so the final allowance cannot be determined',
    tr: 'risk büyüklendirmesi {n} sözleşmeye izin veriyor, ancak {blocker}; bu yüzden nihai izin belirlenemiyor',
  },
  {
    id: 'synthesis.not_configured',
    en: 'synthesis is not configured: no provider, no model, no context window',
    tr: 'sentez yapılandırılmamış: sağlayıcı yok, model yok, bağlam penceresi yok',
  },
  {
    id: 'zone.reactions',
    en: 'Price has reacted to this zone {n:num} time(s).',
    tr: 'Fiyat bu bölgeye {n} kez tepki verdi.',
  },

  // --- labels and subjects the analysis response names ---
  { id: 'label.allowed_contracts', en: 'Allowed contracts', tr: 'İzin verilen sözleşme' },
  { id: 'label.risk_amount', en: 'Risk amount', tr: 'Risk tutarı' },
  // Indicator names are identifiers and stay as they are; only the shape is catalogued.
  { id: 'label.indicator_period', en: '{name:indicator} ({period:num})', tr: '{name} ({period})' },
  { id: 'label.indicator_timeframe', en: '{name:indicator} ({tf:tf})', tr: '{name} ({tf})' },
  { id: 'label.stop_distance', en: 'Stop distance', tr: 'Stop mesafesi' },
  { id: 'label.loss_per_contract', en: 'Loss per contract', tr: 'Sözleşme başına zarar' },
  { id: 'label.bollinger_upper', en: 'Bollinger upper', tr: 'Bollinger üst' },
  { id: 'label.bollinger_middle', en: 'Bollinger middle', tr: 'Bollinger orta' },
  { id: 'label.bollinger_lower', en: 'Bollinger lower', tr: 'Bollinger alt' },
  { id: 'label.volume_average', en: 'Volume average', tr: 'Hacim ortalaması' },
  { id: 'label.relative_volume', en: 'Relative volume', tr: 'Göreli hacim' },
  { id: 'label.volume_acceleration', en: 'Volume acceleration', tr: 'Hacim ivmesi' },
  { id: 'label.volume', en: 'Volume', tr: 'Hacim' },
  { id: 'label.position_size', en: 'Position size', tr: 'Pozisyon büyüklüğü' },
  {
    id: 'label.position_size_n',
    en: 'Position size: {n:num}',
    tr: 'Pozisyon büyüklüğü: {n}',
  },
  { id: 'subject.evidence', en: 'Bullish evidence', tr: 'Yükseliş yönlü kanıt' },
  { id: 'subject.evidence_bear', en: 'Bearish evidence', tr: 'Düşüş yönlü kanıt' },
  { id: 'subject.neutral_scenario', en: 'Neutral scenario', tr: 'Nötr senaryo' },
  {
    id: 'subject.scenario_state',
    en: 'Bullish scenario: {state:state}',
    tr: 'Yükseliş senaryosu: {state}',
  },
  {
    id: 'subject.scenario_state_bear',
    en: 'Bearish scenario: {state:state}',
    tr: 'Düşüş senaryosu: {state}',
  },
  {
    id: 'subject.scenario_state_neutral',
    en: 'Neutral scenario: {state:state}',
    tr: 'Nötr senaryo: {state}',
  },
  {
    id: 'subject.pending',
    en: 'Pending conditions for the {dir:dirN} scenario',
    tr: '{dir} senaryosu için bekleyen koşullar',
  },
  { id: 'subject.zone', en: '{kind:zk} zone {zone:zone}', tr: '{kind} bölgesi {zone}' },
  { id: 'subject.zone_cap', en: 'Support zone {zone:zone}', tr: 'Destek bölgesi {zone}' },
  { id: 'subject.zone_cap_res', en: 'Resistance zone {zone:zone}', tr: 'Direnç bölgesi {zone}' },

  // --- backtest strategy and trace ---
  {
    id: 'strategy.summary',
    en: 'EMA {fast:num}/{slow:num} crossover, confirmed on the candle that closed, filtered by ADX at or above {adx:num}. A validation instrument, not a recommendation.',
    tr: 'EMA {fast}/{slow} kesişimi; kapanan mumda onaylanır, ADX {adx} veya üzeri ile filtrelenir. Bir doğrulama aracıdır, öneri değildir.',
  },
  {
    id: 'strategy.exposure',
    en: 'One position at a time; an opposite crossover closes the open one.',
    tr: 'Aynı anda tek pozisyon; ters yönlü bir kesişim açık pozisyonu kapatır.',
  },
  {
    id: 'strategy.stop_model',
    en: "ATR x {m:num}, then moved away from the entry onto the product's verified price grid.",
    tr: 'ATR x {m}; ardından girişten uzaklaştırılarak ürünün doğrulanmış fiyat adımına hizalanır.',
  },
  {
    id: 'strategy.target_model',
    en: 'ATR x {m:num}, aligned the same way.',
    tr: 'ATR x {m}; aynı şekilde hizalanır.',
  },
  {
    id: 'strategy.entry_timing',
    en: 'The first bar opening at or after the decision boundary. A signal never fills on the candle that produced it.',
    tr: 'Karar sınırında veya sonrasında açılan ilk mum. Bir sinyal, onu üreten mumda asla gerçekleşmez.',
  },
  {
    id: 'trace.no_crossover',
    en: 'no crossover on this candle',
    tr: 'bu mumda kesişim yok',
  },
  {
    id: 'trace.crossover',
    en: '{side:side} EMA{fast:num}/EMA{slow:num} crossover confirmed on this candle',
    tr: '{side} EMA{fast}/EMA{slow} kesişimi bu mumda onaylandı',
  },
  {
    id: 'trace.levels_moved',
    en: '{levels:levels} moved away from the entry onto the {tick:num} grid',
    tr: '{levels}, girişten uzaklaştırılarak {tick} fiyat adımına hizalandı',
  },
  {
    id: 'trace.holding',
    en: 'holding; no opposite crossover',
    tr: 'pozisyon korunuyor; ters kesişim yok',
  },
  {
    id: 'trace.against',
    en: '{side:side} crossover against the open position',
    tr: 'açık pozisyonun tersine {side} kesişim',
  },
  {
    id: 'trace.adx_floor',
    en: 'ADX {adx:num} is below the {floor:num} trend floor',
    tr: 'ADX {adx}, {floor} trend tabanının altında',
  },
  {
    id: 'provenance.backtest_run',
    en: 'Simulated trades over historical data. No order was placed and no broker was contacted.',
    tr: 'Geçmiş veriler üzerinde simüle edilmiş işlemler. Hiçbir emir verilmedi ve hiçbir aracı kuruma bağlanılmadı.',
  },
  {
    id: 'provenance.backtest_fill',
    en: 'Simulated fill computed by the paper-trading engine from historical candles.',
    tr: 'Kâğıt üzerinde işlem motorunun geçmiş mumlardan hesapladığı simüle gerçekleşme.',
  },
  {
    id: 'provenance.dataset',
    en: 'Historical market data supplied by the user, stored immutably and read by digest.',
    tr: 'Kullanıcının sağladığı geçmiş piyasa verisi; değiştirilemez biçimde saklanır ve özetiyle (digest) okunur.',
  },
  {
    id: 'capability.backtest_demo',
    en: 'Research Demo: synthetic TEST_FIXTURE contract metadata for SYNTH-* instruments is composed, so simulated trades on synthetic data can be priced. It is not verified exchange metadata and the results are not market evidence.',
    tr: 'Araştırma Demosu: SYNTH-* enstrümanları için sentetik TEST_FIXTURE sözleşme bilgileri devrede; bu sayede sentetik veriler üzerindeki simüle işlemler fiyatlanabilir. Bunlar doğrulanmış borsa bilgileri değildir ve sonuçlar piyasa kanıtı değildir.',
  },

  // --- performance engine ---
  {
    id: 'perf.fees_partial',
    en: '{n:num} of {total:num} completed positions modelled fees, so a net result is not knowable for this selection',
    tr: '{total} tamamlanmış pozisyondan {n} tanesi ücretleri modelledi; bu yüzden bu seçim için net sonuç bilinemez',
  },
  {
    id: 'perf.no_fee_fill',
    en: 'no fill in this selection modelled a fee',
    tr: 'bu seçimdeki hiçbir gerçekleşme ücret modellemedi',
  },
  {
    id: 'perf.no_fee_fill_net',
    en: 'no fill in this selection modelled a fee, so a net result is unknown',
    tr: 'bu seçimdeki hiçbir gerçekleşme ücret modellemedi; bu yüzden net sonuç bilinmiyor',
  },
  {
    id: 'perf.no_fee_position',
    en: 'no completed position modelled fees',
    tr: 'hiçbir tamamlanmış pozisyon ücret modellemedi',
  },
  {
    id: 'perf.no_fee_position_net',
    en: 'no completed position modelled fees, so net results are unknown for this selection',
    tr: 'hiçbir tamamlanmış pozisyon ücret modellemedi; bu yüzden bu seçim için net sonuçlar bilinmiyor',
  },
  {
    id: 'perf.no_open',
    en: 'no position is currently open',
    tr: 'şu anda açık pozisyon yok',
  },
  {
    id: 'perf.no_capital',
    en: 'the application holds no account-capital timeline, so a percentage of capital cannot be computed from simulated position results',
    tr: 'uygulama bir hesap sermayesi zaman serisi tutmaz; bu yüzden simüle pozisyon sonuçlarından sermaye yüzdesi hesaplanamaz',
  },
  {
    id: 'perf.no_r_multiple',
    en: 'an R multiple needs one unambiguous initial-risk amount; the stored risk approval, the planned stop distance and the realized entry-fill-to-stop distance are three different quantities, and choosing between them here would be a guess',
    tr: 'R katı, tek ve belirsizliği olmayan bir başlangıç riski tutarı gerektirir; saklanan risk onayı, planlanan stop mesafesi ve gerçekleşen girişten stopa mesafe üç farklı büyüklüktür ve burada aralarından seçim yapmak tahmin olurdu',
  },
  {
    id: 'perf.no_excursion',
    en: 'bar OHLC records no order inside a bar, so the worst and best prices a position actually saw - before or after each partial exit - are not determinable without assuming an intrabar path',
    tr: 'mum OHLC verisi mum içindeki sırayı kaydetmez; bu yüzden bir pozisyonun gerçekte gördüğü en kötü ve en iyi fiyatlar - her kısmi çıkıştan önce veya sonra - mum içi bir yol varsayılmadan belirlenemez',
  },
  {
    id: 'perf.no_ratio',
    en: 'a risk-adjusted ratio needs a capital base, a periodic return series and a sampling convention; none of them exist in this data model',
    tr: 'riske göre düzeltilmiş bir oran; sermaye tabanı, dönemsel getiri serisi ve örnekleme kuralı gerektirir; bu veri modelinde bunların hiçbiri yok',
  },
  {
    id: 'perf.no_winner',
    en: 'no winning completed position in this selection',
    tr: 'bu seçimde kazançlı tamamlanmış pozisyon yok',
  },
  {
    id: 'perf.no_loser',
    en: 'no losing completed position in this selection',
    tr: 'bu seçimde zararlı tamamlanmış pozisyon yok',
  },
  {
    id: 'perf.no_loser_ratio',
    en: 'no losing completed position, so the ratio has no finite value',
    tr: 'zararlı tamamlanmış pozisyon yok; bu yüzden oranın sonlu bir değeri yok',
  },
  {
    id: 'perf.no_linkage',
    en: 'no persisted analysis linkage',
    tr: 'saklanmış analiz bağlantısı yok',
  },
  {
    id: 'perf.no_venue',
    en: 'no venue is recorded on an instrument identity',
    tr: 'enstrüman kimliğinde işlem yeri kaydı yok',
  },
  {
    id: 'perf.breakdown_unavailable',
    en: '{dimension:dimension}: {reason:text}',
    tr: '{dimension}: {reason}',
  },

  // --- sources ---
  {
    id: 'sources.no_provider',
    en: 'no provider is configured for {capability:code}',
    tr: '{capability} için yapılandırılmış sağlayıcı yok',
  },
  {
    id: 'sources.no_record',
    en: 'no source record describes {symbol:sym}',
    tr: '{symbol} için kaynak kaydı yok',
  },

  // --- validation ---
  {
    id: 'validation.assumption_iid_outcomes',
    en: 'independent, identically distributed win/loss outcomes',
    tr: 'bağımsız, özdeş dağılımlı kazanç/kayıp sonuçları',
  },
  {
    id: 'validation.assumption_clt',
    en: 'independent, identically distributed trade results; central limit theorem; describes sampling noise, not confidence in a strategy',
    tr: 'bağımsız, özdeş dağılımlı işlem sonuçları; merkezi limit teoremi; bir stratejiye duyulan güveni değil, örnekleme gürültüsünü tanımlar',
  },
  {
    id: 'validation.no_rolling',
    en: 'no rolling window was requested',
    tr: 'kayan pencere istenmedi',
  },
  {
    id: 'validation.below_minimum',
    en: '{n:num} trades is below the {min:num}-trade minimum',
    tr: '{n} işlem, {min} işlemlik alt sınırın altında',
  },
  {
    id: 'validation.payoff_needs',
    en: 'a payoff ratio needs at least one winning and one losing trade',
    tr: 'kazanç/kayıp oranı en az bir kazançlı ve bir zararlı işlem gerektirir',
  },
  {
    id: 'validation.segment_empty',
    en: 'no completed trades in this segment',
    tr: 'bu bölümde tamamlanmış işlem yok',
  },
  {
    id: 'validation.no_win_rate',
    en: 'no completed positions, so there is no win rate to compute',
    tr: 'tamamlanmış pozisyon yok; bu yüzden hesaplanacak kazanma oranı yok',
  },
  {
    id: 'validation.no_loss_rate',
    en: 'no completed trades, so there is no loss rate',
    tr: 'tamamlanmış işlem yok; bu yüzden kayıp oranı yok',
  },
  {
    id: 'validation.no_curve',
    en: 'no completed positions, so there is no curve',
    tr: 'tamamlanmış pozisyon yok; bu yüzden eğri yok',
  },
  {
    id: 'validation.no_window',
    en: 'no evaluated window was stated, so there is no denominator',
    tr: 'değerlendirilen pencere belirtilmedi; bu yüzden payda yok',
  },
  {
    id: 'validation.regime_classified',
    en: 'classified from {n:num} confirmed {tf:tf} candles',
    tr: '{n} onaylı {tf} mumundan sınıflandırıldı',
  },
  {
    id: 'validation.holdout_expectancy_insufficient',
    en: 'the holdout sample is insufficient to read an expectancy',
    tr: 'ayrılmış (holdout) örnek, beklenen değeri okumak için yetersiz',
  },
  {
    id: 'validation.holdout_risk_insufficient',
    en: 'the holdout sample is insufficient to read risk',
    tr: 'ayrılmış (holdout) örnek, riski okumak için yetersiz',
  },
  {
    id: 'validation.wf_windows_too_few',
    en: '{n:num} sufficient walk-forward windows; at least {min:num} are needed',
    tr: '{n} yeterli ileriye dönük (walk-forward) pencere; en az {min} gerekir',
  },
  {
    id: 'validation.no_parameter',
    en: 'no parameter sensitivity was run',
    tr: 'parametre duyarlılığı çalıştırılmadı',
  },
  {
    id: 'validation.development_insufficient',
    en: 'the development sample is insufficient ({n:num} completed trades, {label:code}); a sensitivity read on it is not evidence',
    tr: 'geliştirme örneği yetersiz ({n} tamamlanmış işlem, {label}); bu örnek üzerindeki bir duyarlılık okuması kanıt değildir',
  },
  {
    id: 'validation.concentrated',
    en: 'the result is concentrated in {regime:code}',
    tr: 'sonuç {regime} içinde yoğunlaşmış',
  },
  {
    id: 'validation.holdout_count',
    en: '{n:num} completed holdout trades ({label:code})',
    tr: '{n} tamamlanmış ayrılmış (holdout) işlem ({label})',
  },
  {
    id: 'validation.no_wf_evaluation',
    en: 'no walk-forward evaluation was run',
    tr: 'ileriye dönük (walk-forward) değerlendirme çalıştırılmadı',
  },
  {
    id: 'validation.no_cost',
    en: 'no cost scenario was stated',
    tr: 'maliyet senaryosu belirtilmedi',
  },
  {
    id: 'validation.no_regime_tag',
    en: 'no trade is tagged with a regime',
    tr: 'hiçbir işlem bir rejimle etiketlenmemiş',
  },
  {
    id: 'validation.rule_expectancy',
    en: 'Holdout expectancy with a sufficient holdout sample: not above zero is WEAK; the normal-approximation interval lower bound above zero is STRONG; otherwise ACCEPTABLE.',
    tr: 'Yeterli ayrılmış (holdout) örnekle ayrılmış beklenen değer: sıfırın üzerinde değilse WEAK; normal yaklaşım aralığının alt sınırı sıfırın üzerindeyse STRONG; aksi hâlde ACCEPTABLE.',
  },
  {
    id: 'validation.rule_recovery',
    en: 'Holdout total result over its maximum drawdown (recovery factor): total not positive is WEAK; at or above the strong threshold STRONG; at or above the acceptable threshold ACCEPTABLE; otherwise WEAK.',
    tr: 'Ayrılmış (holdout) toplam sonucun en büyük düşüşe oranı (toparlanma katsayısı): toplam pozitif değilse WEAK; güçlü eşikte veya üzerindeyse STRONG; kabul edilebilir eşikte veya üzerindeyse ACCEPTABLE; aksi hâlde WEAK.',
  },
  {
    id: 'validation.rule_stability',
    en: 'A positive development expectancy with a non-positive holdout is WEAK; then the share of sufficient walk-forward windows with positive expectancy against the strong and acceptable shares; too few sufficient windows is INSUFFICIENT_EVIDENCE.',
    tr: 'Pozitif geliştirme beklenen değeriyle birlikte pozitif olmayan bir ayrılmış (holdout) sonuç WEAK; ardından pozitif beklenen değerli yeterli ileriye dönük pencerelerin payı, güçlü ve kabul edilebilir paylarla karşılaştırılır; yeterli pencere sayısı çok azsa INSUFFICIENT_EVIDENCE.',
  },
  {
    id: 'validation.rule_parameter',
    en: 'Development only. A neighbouring parameter reversing the sign of the expectancy, or the total turning non-positive without the top winners, is WEAK; every neighbour within the tolerance is STRONG; otherwise ACCEPTABLE. An insufficient development sample is INSUFFICIENT_EVIDENCE.',
    tr: 'Yalnızca geliştirme. Komşu bir parametrenin beklenen değerin işaretini tersine çevirmesi veya en iyi kazançlar çıkarıldığında toplamın pozitif olmaktan çıkması WEAK; her komşu tolerans içindeyse STRONG; aksi hâlde ACCEPTABLE. Yetersiz bir geliştirme örneği INSUFFICIENT_EVIDENCE.',
  },
  {
    id: 'validation.rule_cost',
    en: 'Development only. A non-positive baseline, or any stated scenario whose expectancy is not positive, is WEAK; every scenario positive is STRONG. An insufficient development sample is INSUFFICIENT_EVIDENCE.',
    tr: 'Yalnızca geliştirme. Pozitif olmayan bir temel durum veya beklenen değeri pozitif olmayan herhangi bir senaryo WEAK; her senaryo pozitifse STRONG. Yetersiz bir geliştirme örneği INSUFFICIENT_EVIDENCE.',
  },
  {
    id: 'validation.rule_regime',
    en: 'Holdout trades grouped by decision-time regime: concentrated is WEAK; fewer than two sufficient tagged regimes is INSUFFICIENT_EVIDENCE; any sufficient regime with non-positive expectancy is ACCEPTABLE; otherwise STRONG.',
    tr: 'Karar anındaki rejime göre gruplanmış ayrılmış (holdout) işlemler: yoğunlaşmışsa WEAK; yeterli etiketli rejim sayısı ikiden azsa INSUFFICIENT_EVIDENCE; beklenen değeri pozitif olmayan herhangi bir yeterli rejim varsa ACCEPTABLE; aksi hâlde STRONG.',
  },
  {
    id: 'validation.rule_sample',
    en: 'Completed holdout trades against the research-policy sample thresholds.',
    tr: 'Tamamlanmış ayrılmış (holdout) işlemler, araştırma politikasının örnek eşikleriyle karşılaştırılır.',
  },
  {
    id: 'validation.sequence_risk_statement',
    en: 'Sequence-risk diagnostic built only from these completed trades. It assumes the trades are exchangeable, which real markets often violate (losses cluster, regimes persist). It is not a price forecast, not proof of profitability and not a substitute for walk-forward testing.',
    tr: 'Yalnızca bu tamamlanmış işlemlerden oluşturulan sıra riski tanısı. İşlemlerin yer değiştirebilir olduğunu varsayar; gerçek piyasalar bunu sıklıkla ihlal eder (kayıplar kümelenir, rejimler sürer). Fiyat tahmini, kârlılık kanıtı veya ileriye dönük testin yerine geçen bir şey değildir.',
  },
  {
    id: 'validation.scorecard_statement',
    en: 'Research evidence about a historical simulation. STRONG means strong evidence on this research dimension under the stated test configuration - not profitable, not safe, not recommended and not a future winner. Not a forecast, and not a permission to trade.',
    tr: 'Geçmişe dönük bir simülasyon hakkında araştırma kanıtı. STRONG, belirtilen test yapılandırmasında bu araştırma boyutunda güçlü kanıt anlamına gelir - kârlı, güvenli, önerilen veya gelecekte kazanacak anlamına gelmez. Tahmin değildir ve işlem izni değildir.',
  },
  {
    id: 'validation.policy_statement',
    en: 'Research-policy thresholds of this workstream. They decide which label a sample carries; they are not statistical significance and not universal truths, and no request can change them.',
    tr: 'Bu çalışmanın araştırma politikası eşikleri. Bir örneğin hangi etiketi taşıyacağına karar verirler; istatistiksel anlamlılık veya evrensel doğrular değildir ve hiçbir istek bunları değiştiremez.',
  },
  {
    id: 'contract.synthetic_index',
    en: 'Synthetic index future (Research Demo)',
    tr: 'Sentetik endeks vadeli sözleşmesi (Araştırma Demosu)',
  },
  {
    id: 'contract.synthetic_currency',
    en: 'Synthetic currency future (Research Demo)',
    tr: 'Sentetik döviz vadeli sözleşmesi (Araştırma Demosu)',
  },
  {
    id: 'contract.fixture_source',
    en: 'RESEARCH_DEMO synthetic fixture - invented value, not an exchange specification',
    tr: 'RESEARCH_DEMO sentetik test verisi - uydurma değer, borsa spesifikasyonu değil',
  },
];

/* ------------------------------------------------------------------ */

interface Compiled {
  readonly template: ServerTemplate;
  readonly pattern: RegExp;
  readonly slots: readonly { name: string; type: SlotType }[];
}

const SLOT = /\{(\w+):(\w+)\}/g;

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compile(template: ServerTemplate): Compiled {
  const slots: { name: string; type: SlotType }[] = [];
  let source = '';
  let last = 0;
  for (const match of template.en.matchAll(SLOT)) {
    const [whole, name = '', type = ''] = match;
    if (!(type in PATTERNS)) throw new Error(`${template.id}: unknown slot type ${type}`);
    source += escape(template.en.slice(last, match.index)) + `(${PATTERNS[type as SlotType]})`;
    slots.push({ name, type: type as SlotType });
    last = match.index + whole.length;
  }
  source += escape(template.en.slice(last));
  return { template, pattern: new RegExp(`^${source}$`), slots };
}

const COMPILED: readonly Compiled[] = SERVER_TEMPLATES.map(compile);

/** Turkish decimal comma for a canonical number; the digits are unchanged. */
function localNumber(value: string): string {
  return value.replace('.', ',');
}

function renderSlot(type: SlotType, value: string, depth: number): string | null {
  switch (type) {
    case 'num':
      return localNumber(value);
    case 'zone': {
      const split = value.match(new RegExp(`^(${NUM})-(${NUM})$`));
      const [, low, high] = split ?? [];
      return low !== undefined && high !== undefined
        ? `${localNumber(low)}–${localNumber(high)}`
        : null;
    }
    case 'roles':
      return value === 'none' ? 'yok' : value;
    case 'levels':
      return value.replace(/target/g, 'hedef');
    case 'tfs':
      return value.replace(/ and /g, ' ve ');
    case 'text':
      return renderTurkish(value, depth + 1);
    default: {
      const words = WORDS[type];
      if (words === undefined) return value;
      return words[value] ?? null;
    }
  }
}

function renderOne(compiled: Compiled, text: string, depth: number): string | null {
  const match = compiled.pattern.exec(text);
  if (match === null) return null;
  const values = new Map<string, string>();
  for (const [index, slot] of compiled.slots.entries()) {
    const value = match[index + 1];
    if (value === undefined) return null;
    const rendered = renderSlot(slot.type, value, depth);
    if (rendered === null) return null;
    values.set(slot.name, rendered);
  }
  return compiled.template.tr.replace(/\{(\w+)\}/g, (_, name: string) => values.get(name) ?? '');
}

/**
 * Turkish rendering of a whole engine sentence, or `null` when the sentence
 * is not a catalogued shape. A run of complete sentences (`A. B.`) is
 * rendered only if every sentence in it is catalogued.
 */
export function renderTurkish(text: string, depth = 0): string | null {
  const first = text.charAt(0);
  const capitalised = first !== first.toLowerCase();
  let rendered = renderInner(text, depth);
  let recapitalise = capitalised && depth === 0;
  // The same whole sentence with only its first letter raised (a screen that
  // capitalises a reason for display) is still the same catalogued sentence.
  // Identifiers such as "RSI" are never lowered: the second character must be
  // lower case or a space.
  if (rendered === null && capitalised && /^.[a-z ]/.test(text)) {
    rendered = renderInner(first.toLowerCase() + text.slice(1), depth);
    recapitalise = true;
  }
  if (rendered === null) return null;
  // A sentence the server capitalised stays capitalised in Turkish.
  return recapitalise ? rendered.charAt(0).toLocaleUpperCase('tr') + rendered.slice(1) : rendered;
}

function renderInner(text: string, depth: number): string | null {
  if (depth > 3) return null;
  for (const compiled of COMPILED) {
    const rendered = renderOne(compiled, text, depth);
    if (rendered !== null) return rendered;
  }
  // A run of complete sentences, or of complete clauses joined by "; ", is
  // rendered only when every one of them is itself a catalogued shape.
  for (const [splitter, joiner] of [
    [/(?<=\.) (?=[A-Z])/, ' '],
    [/; /, '; '],
  ] as const) {
    const parts = text.split(splitter);
    if (parts.length < 2) continue;
    const rendered = parts.map((part) => renderTurkish(part, depth + 1));
    if (rendered.every((part): part is string => part !== null)) return rendered.join(joiner);
  }
  return null;
}

/** The stable id of the catalogue entry that renders `text`, if any. */
export function templateIdOf(text: string): string | null {
  return COMPILED.find((compiled) => renderOne(compiled, text, 0) !== null)?.template.id ?? null;
}
