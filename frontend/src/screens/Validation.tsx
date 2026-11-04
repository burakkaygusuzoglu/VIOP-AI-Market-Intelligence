import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  getValidation,
  getValidationCapability,
  listValidations,
  VALIDATION_PAGE_SIZE,
  type Dimension,
  type DimensionStatus,
  type DistributionDto,
  type MetricDto,
  type RegimeReportDto,
  type SegmentDto,
  type Sufficiency,
  type TallyDto,
  type ValidationCapabilityDto,
  type ValidationDocumentDto,
  type ValidationSummaryDto,
} from '../api/validation';
import type { ExperienceMode } from '../components/AnalysisDashboard';
import { formatTimestamp, formatValue, MISSING_DISPLAY } from '../format/display';
import '../components/Sources.css';
import '../components/Validation.css';

/**
 * The research scorecard (strategy-validation workstream, Part 2).
 *
 * Read-only by construction: it lists validations the backend published and
 * shows one, section by section. Nothing here starts, recomputes or edits a
 * validation, chooses a "best" variant, or turns a status into advice. Every
 * status, label and threshold arrives from the server with its reason; the
 * screen only translates and arranges them.
 *
 * Beginner mode explains what each section means in plain Turkish; Pro mode
 * adds the rule text, thresholds, evidence, missing inputs, run identities
 * and seeds behind each statement. Both show the same statuses.
 */

type Tab = 'overview' | 'partitions' | 'walk' | 'regimes' | 'robustness' | 'montecarlo' | 'shadow';

const TABS: readonly Tab[] = [
  'overview',
  'partitions',
  'walk',
  'regimes',
  'robustness',
  'montecarlo',
  'shadow',
];

const TAB_LABEL: Record<Tab, string> = {
  overview: 'Genel bakış',
  partitions: 'Bölümler',
  walk: 'Walk-forward',
  regimes: 'Rejimler',
  robustness: 'Sağlamlık',
  montecarlo: 'Monte Carlo',
  shadow: 'Gölge karşılaştırması',
};

const DIMENSION_LABEL: Record<Dimension, string> = {
  PERFORMANCE: 'Performans (holdout)',
  RISK: 'Risk (holdout)',
  GENERALIZATION: 'Genelleme',
  ROBUSTNESS: 'Parametre sağlamlığı',
  COST_SENSITIVITY: 'Maliyet duyarlılığı',
  REGIME_STABILITY: 'Rejim istikrarı',
  SAMPLE_QUALITY: 'Örneklem kalitesi',
};

const DIMENSION_HINT: Record<Dimension, string> = {
  PERFORMANCE: 'Hiç dokunulmamış son dönemde (holdout) işlem başına ortalama sonuç.',
  RISK: 'Holdout toplam sonucunun en büyük düşüşe oranı.',
  GENERALIZATION: 'Geliştirme döneminde görülen sonuç, sonraki dönemlerde de görülüyor mu?',
  ROBUSTNESS: 'Ayarlar biraz değişince sonuç tersine dönüyor mu? Birkaç işlem mi taşıyor?',
  COST_SENSITIVITY: 'Daha kötü kayma veya komisyon varsayımında sonuç pozitif kalıyor mu?',
  REGIME_STABILITY: 'Sonuç tek bir piyasa rejimine mi bağlı?',
  SAMPLE_QUALITY: 'Holdout’taki tamamlanmış işlem sayısı bir şey söylemeye yetiyor mu?',
};

const STATUS_LABEL: Record<DimensionStatus, string> = {
  STRONG: 'Güçlü kanıt',
  ACCEPTABLE: 'Kabul edilebilir',
  WEAK: 'Zayıf',
  INSUFFICIENT_EVIDENCE: 'Yetersiz kanıt',
};

const SUFFICIENCY_LABEL: Record<Sufficiency, string> = {
  INSUFFICIENT_SAMPLE: 'Yetersiz örneklem',
  LIMITED: 'Sınırlı örneklem',
  ADEQUATE: 'Yeterli örneklem',
};

function sufficiencyLabel(value: string): string {
  return value in SUFFICIENCY_LABEL ? SUFFICIENCY_LABEL[value as Sufficiency] : value;
}

/** A metric as text: its value, or a dash with the server's own reason. */
function metricText(m: MetricDto, unit: 'percentage' | 'ratio' | 'unknown' = 'unknown'): string {
  if (m.value === null) return m.reason ? `${MISSING_DISPLAY} (${m.reason})` : MISSING_DISPLAY;
  return formatValue(m.value, unit);
}

function yesNo(value: boolean | null): string {
  return value === null ? 'Bilinmiyor' : value ? 'Evet' : 'Hayır';
}

export interface ValidationScreenProps {
  readonly mode: ExperienceMode;
  readonly onBack: () => void;
}

export function ValidationScreen({ mode, onBack }: ValidationScreenProps) {
  const pro = mode === 'PRO';
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const capability = useQuery({
    queryKey: ['validation-capability'],
    queryFn: ({ signal }) => getValidationCapability(signal),
  });
  const list = useQuery({
    queryKey: ['validation-list', offset],
    queryFn: ({ signal }) => listValidations(offset, signal),
  });

  return (
    <div className="sources-screen validation-screen">
      <section className="sources-banner" role="note" aria-label="Araştırma uyarısı">
        <p className="sources-banner__title">STRATEJİ DOĞRULAMA — ARAŞTIRMA, İŞLEM İZNİ DEĞİL</p>
        <p>
          Buradaki her sonuç <strong>geçmiş veri üzerinde bir simülasyondur</strong>. Kârlılık
          iddiası, tahmin veya işlem önerisi değildir. &quot;Güçlü kanıt&quot; bile yalnızca bu
          verinin bu varsayımlar altında ne gösterdiğini anlatır.
        </p>
      </section>

      <div className="sources-screen__row">
        <button type="button" onClick={onBack}>
          Panoya dön
        </button>
        <h2 className="sources-screen__heading">Strateji doğrulama</h2>
      </div>

      {capability.isError && (
        <p className="sources-error" role="alert">
          {capability.error instanceof Error
            ? capability.error.message
            : 'Doğrulama durumu okunamadı.'}
        </p>
      )}
      {capability.data && <Capability dto={capability.data} pro={pro} />}

      {list.isError && (
        <p className="sources-error" role="alert">
          {list.error instanceof Error ? list.error.message : 'Doğrulama listesi okunamadı.'}
        </p>
      )}
      {list.isLoading && <p className="sources-empty">Yükleniyor…</p>}
      {list.data && (
        <Published
          items={list.data.items}
          total={list.data.total}
          offset={offset}
          selected={selected}
          onSelect={setSelected}
          onPage={(next) => {
            setOffset(next);
            setSelected(null);
          }}
          pro={pro}
        />
      )}

      {selected !== null && <Detail id={selected} pro={pro} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Capability({ dto, pro }: { dto: ValidationCapabilityDto; pro: boolean }) {
  return (
    <section className="sources-card" aria-labelledby="validation-capability">
      <h3 id="validation-capability">Bu kurulumda doğrulama</h3>
      {dto.available ? (
        <p>
          Doğrulanmış sözleşme bilgisi tanımlı; simüle işlemler fiyatlanabilir. Yeni doğrulama
          yalnızca API üzerinden, açık bir yapılandırmayla oluşturulur.
        </p>
      ) : (
        <p className="validation-refusal">
          <strong>Yeni doğrulama hesaplanamaz.</strong> Bu kurulumda doğrulanmış sözleşme bilgisi
          (çarpan, fiyat adımı) yok; bu yüzden hiçbir simüle işlem fiyatlanmaz ve yerine tahmini bir
          sonuç gösterilmez.
        </p>
      )}
      <dl className="sources-facts">
        <dt>Örneklem eşikleri</dt>
        <dd>
          &lt; {dto.sample_policy.minimum_trades} işlem yetersiz ·{' '}
          {dto.sample_policy.minimum_trades}–{dto.sample_policy.adequate_trades - 1} sınırlı · ≥{' '}
          {dto.sample_policy.adequate_trades} yeterli (dilim için{' '}
          {dto.sample_policy.minimum_group_trades})
        </dd>
        <dt>Rejim kaynağı</dt>
        <dd>Karar anında, yalnızca kapanmış mumlarla mevcut analiz motoru</dd>
      </dl>
      <p className="sources-hint">
        Bu eşikler araştırma kurallarıdır; istatistiksel anlamlılık değildir ve hiçbir istekle
        değiştirilemez.
      </p>
      {pro && (
        <p className="sources-code">
          available={String(dto.available)} · refusal_code={dto.refusal_code ?? 'none'} · policy=
          {dto.sample_policy.policy} · max_runs={dto.max_runs} · max_parameters=
          {dto.max_parameters} · max_cost_scenarios={dto.max_cost_scenarios} · max_wf_windows=
          {dto.max_walk_forward_windows} · monte_carlo={dto.monte_carlo_simulations.join('–')} ·
          default_regime_timeframe={dto.default_regime_timeframe}
        </p>
      )}
    </section>
  );
}

interface PublishedProps {
  readonly items: readonly ValidationSummaryDto[];
  readonly total: number;
  readonly offset: number;
  readonly selected: string | null;
  readonly onSelect: (id: string) => void;
  readonly onPage: (offset: number) => void;
  readonly pro: boolean;
}

function Published({ items, total, offset, selected, onSelect, onPage, pro }: PublishedProps) {
  if (total === 0) {
    return (
      <section className="sources-card" aria-labelledby="validation-list">
        <h3 id="validation-list">Yayımlanmış doğrulamalar</h3>
        <p className="sources-empty">
          Henüz yayımlanmış bir doğrulama yok. Boş bir karne veya örnek sonuç gösterilmez.
        </p>
      </section>
    );
  }
  return (
    <section className="sources-card" aria-labelledby="validation-list">
      <h3 id="validation-list">Yayımlanmış doğrulamalar ({total})</h3>
      <ul className="sources-list validation-list">
        {items.map((item) => (
          <li key={item.validation_id}>
            <button
              type="button"
              aria-pressed={selected === item.validation_id}
              onClick={() => onSelect(item.validation_id)}
            >
              {item.symbol} · {item.strategy_id} {item.strategy_version}
            </button>
            <span className="sources-hint">
              {formatTimestamp(item.created_at)} · holdout: {item.holdout_trades} işlem
            </span>
            {pro && <code className="sources-code">{item.validation_id}</code>}
          </li>
        ))}
      </ul>
      {total > VALIDATION_PAGE_SIZE && (
        <div className="sources-form">
          <button
            type="button"
            disabled={offset === 0}
            onClick={() => onPage(Math.max(0, offset - VALIDATION_PAGE_SIZE))}
          >
            Önceki
          </button>
          <button
            type="button"
            disabled={offset + VALIDATION_PAGE_SIZE >= total}
            onClick={() => onPage(offset + VALIDATION_PAGE_SIZE)}
          >
            Sonraki
          </button>
        </div>
      )}
    </section>
  );
}

function Detail({ id, pro }: { id: string; pro: boolean }) {
  const [tab, setTab] = useState<Tab>('overview');
  const detail = useQuery({
    queryKey: ['validation', id],
    queryFn: ({ signal }) => getValidation(id, signal),
  });
  if (detail.isError) {
    return (
      <p className="sources-error" role="alert">
        {detail.error instanceof Error ? detail.error.message : 'Doğrulama okunamadı.'}
      </p>
    );
  }
  if (!detail.data) return <p className="sources-empty">Yükleniyor…</p>;
  const doc = detail.data.document;

  return (
    <section className="sources-stack" aria-labelledby="validation-detail">
      <h3 id="validation-detail" className="sources-screen__heading">
        {doc.provenance.symbol} · {doc.provenance.strategy_id} {doc.provenance.strategy_version}
      </h3>
      <p className="sources-hint">
        Oluşturulduğunda bir kez hesaplandı ve değiştirilmeden yayımlandı · veri kaynağı:{' '}
        {doc.provenance.dataset_provenance === 'USER_SUPPLIED_STORED_HISTORICAL_DATASET'
          ? 'kullanıcının yüklediği geçmiş veri (borsa verisi değil)'
          : doc.provenance.dataset_provenance}
      </p>

      <div className="sources-tabs" role="tablist" aria-label="Doğrulama bölümleri">
        {TABS.map((name, index) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`validation-tab-${name}`}
            aria-selected={tab === name}
            aria-controls={`validation-panel-${name}`}
            tabIndex={tab === name ? 0 : -1}
            className={tab === name ? 'sources-tab sources-tab--active' : 'sources-tab'}
            onClick={() => setTab(name)}
            onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
              const last = TABS.length - 1;
              const target =
                event.key === 'ArrowRight'
                  ? index === last
                    ? 0
                    : index + 1
                  : event.key === 'ArrowLeft'
                    ? index === 0
                      ? last
                      : index - 1
                    : event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? last
                        : null;
              if (target === null) return;
              event.preventDefault();
              const next = TABS[target];
              if (next === undefined) return;
              setTab(next);
              document.getElementById(`validation-tab-${next}`)?.focus();
            }}
          >
            {TAB_LABEL[name]}
          </button>
        ))}
      </div>

      <div
        id={`validation-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`validation-tab-${tab}`}
        tabIndex={-1}
        className="sources-panel"
      >
        {tab === 'overview' && <Overview doc={doc} pro={pro} />}
        {tab === 'partitions' && <Partitions doc={doc} pro={pro} />}
        {tab === 'walk' && <WalkForward doc={doc} pro={pro} />}
        {tab === 'regimes' && <Regimes doc={doc} pro={pro} />}
        {tab === 'robustness' && <Robustness doc={doc} pro={pro} />}
        {tab === 'montecarlo' && <MonteCarlo doc={doc} pro={pro} />}
        {tab === 'shadow' && <Shadow doc={doc} pro={pro} />}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------

interface SectionProps {
  readonly doc: ValidationDocumentDto;
  readonly pro: boolean;
}

function Overview({ doc, pro }: SectionProps) {
  return (
    <div className="sources-stack">
      <p className="validation-statement">{doc.scorecard.statement}</p>
      {!pro && (
        <p className="sources-hint">
          Yedi boyut ayrı ayrı okunur; bilerek tek bir toplam puan yoktur. Bir boyutun güçlü olması
          diğerinin zayıflığını örtmez.
        </p>
      )}
      <ul className="validation-scorecard" aria-label="Araştırma karnesi">
        {doc.scorecard.dimensions.map((d) => (
          <li key={d.dimension} className="sources-card">
            <div className="validation-dimension">
              <h4>{DIMENSION_LABEL[d.dimension]}</h4>
              <span className={`validation-status validation-status--${d.status}`}>
                {STATUS_LABEL[d.status]}
              </span>
            </div>
            {!pro && <p className="sources-hint">{DIMENSION_HINT[d.dimension]}</p>}
            <ul className="validation-reasons">
              {d.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
            {pro && (
              <div className="validation-pro">
                <p className="sources-code">
                  {d.dimension} · {d.status}
                </p>
                <p className="sources-hint">Kural: {d.rule}</p>
                {d.thresholds.length > 0 && (
                  <p className="sources-code">
                    eşikler: {d.thresholds.map(([k, v]) => `${k}=${v}`).join(' · ')}
                  </p>
                )}
                {d.evidence.length > 0 && (
                  <p className="sources-code">
                    kanıt: {d.evidence.map(([k, v]) => `${k}=${v}`).join(' · ')}
                  </p>
                )}
                {d.missing.length > 0 && (
                  <p className="sources-code">eksik: {d.missing.join(', ')}</p>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <Provenance doc={doc} pro={pro} />
    </div>
  );
}

function Provenance({ doc, pro }: SectionProps) {
  const p = doc.provenance;
  return (
    <section className="sources-card" aria-labelledby="validation-provenance">
      <h4 id="validation-provenance">Kaynak ve varsayımlar</h4>
      <dl className="sources-facts">
        <dt>Veri aralığı</dt>
        <dd>
          {formatTimestamp(p.data_start)} – {formatTimestamp(p.data_end)}
        </dd>
        <dt>Karar zaman dilimi</dt>
        <dd>{p.driver}</dd>
        <dt>Kayma / komisyon</dt>
        <dd>
          {p.simulation['slippage_mode'] ?? MISSING_DISPLAY} /{' '}
          {p.simulation['fee_mode'] ?? MISSING_DISPLAY}
        </dd>
        <dt>Sözleşme bilgisi</dt>
        <dd>
          çarpan: {p.financial_metadata['multiplier_status'] ?? 'yok'} · fiyat adımı:{' '}
          {p.financial_metadata['tick_size_status'] ?? 'yok'}
        </dd>
        <dt>Değerlendirme zamanı</dt>
        <dd>{formatTimestamp(p.evaluated_at)}</dd>
      </dl>
      {pro && (
        <>
          <p className="sources-code">
            dataset={p.dataset_id} · rules={p.rules_version} · runner={p.runner_version}
          </p>
          <p className="sources-code">
            parametreler:{' '}
            {Object.entries(p.strategy_parameters)
              .map(([k, v]) => `${k}=${v}`)
              .join(' · ')}
          </p>
          <p className="sources-code">
            metadata:{' '}
            {Object.entries(p.financial_metadata)
              .map(([k, v]) => `${k}=${v}`)
              .join(' · ')}
          </p>
          <p className="sources-code">
            koşular:{' '}
            {Object.entries(p.run_ids)
              .map(([label, run]) => `${label}=${run} (${p.run_fingerprints[label] ?? '?'})`)
              .join(' · ')}
          </p>
        </>
      )}
    </section>
  );
}

function SegmentRow({ name, segment }: { name: string; segment: SegmentDto }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>{segment.trade_count}</td>
      <td>{SUFFICIENCY_LABEL[segment.sufficiency]}</td>
      <td>{metricText(segment.expectancy)}</td>
      <td>{metricText(segment.win_rate, 'percentage')}</td>
      <td>{metricText(segment.total_result)}</td>
      <td>{metricText(segment.drawdown.max_drawdown)}</td>
    </tr>
  );
}

const SEGMENT_HEAD = (
  <tr>
    <th scope="col">Dönem</th>
    <th scope="col">İşlem</th>
    <th scope="col">Örneklem</th>
    <th scope="col">İşlem başına ortalama</th>
    <th scope="col">Kazanma oranı</th>
    <th scope="col">Toplam</th>
    <th scope="col">En büyük düşüş</th>
  </tr>
);

function Partitions({ doc, pro }: SectionProps) {
  const plan = doc.provenance.plan;
  const rows: [string, SegmentDto, { start: string; end: string }][] = [
    ['Geliştirme (in-sample)', doc.in_sample, plan.development],
    ...(doc.validation && plan.validation
      ? ([['Doğrulama', doc.validation, plan.validation]] as [
          string,
          SegmentDto,
          { start: string; end: string },
        ][])
      : []),
    ['Holdout (out-of-sample)', doc.out_of_sample, plan.holdout],
  ];
  return (
    <div className="sources-stack">
      {!pro && (
        <p className="sources-hint">
          Veri zaman sırasına göre bölünür. Holdout en son ve bir kez, önceden sabitlenmiş ayarlarla
          değerlendirilir; hiçbir seçim ona bakılarak yapılmaz.
        </p>
      )}
      <div className="sources-table-wrap">
        <table className="sources-table">
          <caption>Dönemler ve sonuçları (tamamlanmış işlemler, {doc.in_sample.basis})</caption>
          <thead>{SEGMENT_HEAD}</thead>
          <tbody>
            {rows.map(([name, segment]) => (
              <SegmentRow key={name} name={name} segment={segment} />
            ))}
          </tbody>
        </table>
      </div>
      <ul className="sources-list">
        {rows.map(([name, , w]) => (
          <li key={name}>
            <span className="sources-list__name">{name}</span>
            <span>
              {formatTimestamp(w.start)} – {formatTimestamp(w.end)}
            </span>
          </li>
        ))}
      </ul>
      <p className="sources-hint">
        Bölüm sınırını aşan işlemler hiçbir döneme sayılmaz: {doc.straddling}.
      </p>
      <Intervals segment={doc.out_of_sample} pro={pro} />
    </div>
  );
}

function Intervals({ segment, pro }: { segment: SegmentDto; pro: boolean }) {
  const items = [
    ['Kazanma oranı aralığı', segment.win_rate_interval],
    ['Ortalama sonuç aralığı', segment.expectancy_interval],
  ] as const;
  return (
    <section className="sources-card" aria-labelledby="validation-intervals">
      <h4 id="validation-intervals">Holdout belirsizlik aralıkları</h4>
      <ul className="sources-list">
        {items.map(([name, i]) => (
          <li key={name}>
            <span className="sources-list__name">{name}</span>
            <span>
              {i.lower === null || i.upper === null
                ? `${MISSING_DISPLAY} (${i.reason ?? 'hesaplanmadı'})`
                : `${i.lower} – ${i.upper}`}
            </span>
            {i.caveats.length > 0 && (
              <span className="sources-hint">Uyarılar: {i.caveats.join(', ')}</span>
            )}
            {pro && (
              <span className="sources-code">
                {i.method} · varsayım: {i.assumption}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function WalkForward({ doc, pro }: SectionProps) {
  const wf = doc.walk_forward;
  if (!wf) {
    return (
      <p className="sources-empty">
        Bu doğrulamada walk-forward değerlendirmesi istenmedi; genelleme bu yüzden yetersiz kanıt
        olarak raporlanır.
      </p>
    );
  }
  return (
    <div className="sources-stack">
      {!pro && (
        <p className="sources-hint">
          Her pencere ayrı okunur; kötü pencereler de listede kalır. Birleşik görünüm pencerelerin
          yerine geçmez.
        </p>
      )}
      <p>
        Pozitif: {wf.positive} · pozitif değil: {wf.non_positive} · yetersiz örneklem:{' '}
        {wf.insufficient}
        {wf.worst_window !== null && ` · en kötü pencere: #${wf.worst_window}`}
      </p>
      <div className="sources-table-wrap">
        <table className="sources-table">
          <caption>Değerlendirme pencereleri</caption>
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Değerlendirme dönemi</th>
              <th scope="col">İşlem</th>
              <th scope="col">Örneklem</th>
              <th scope="col">İşlem başına ortalama</th>
              {pro && <th scope="col">Geliştirme ortalaması</th>}
              {pro && <th scope="col">Hariç</th>}
            </tr>
          </thead>
          <tbody>
            {wf.windows.map((w) => (
              <tr key={w.window.index}>
                <th scope="row">{w.window.index}</th>
                <td>
                  {formatTimestamp(w.window.evaluation.start)} –{' '}
                  {formatTimestamp(w.window.evaluation.end)}
                </td>
                <td>{w.evaluation.trade_count}</td>
                <td>{SUFFICIENCY_LABEL[w.evaluation.sufficiency]}</td>
                <td>{metricText(w.evaluation.expectancy)}</td>
                {pro && <td>{metricText(w.development.expectancy)}</td>}
                {pro && <td>{w.excluded}</td>}
              </tr>
            ))}
            <SegmentSummary
              name="Birleşik (out-of-sample)"
              segment={wf.pooled_evaluation}
              pro={pro}
            />
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SegmentSummary({
  name,
  segment,
  pro,
}: {
  name: string;
  segment: SegmentDto;
  pro: boolean;
}) {
  return (
    <tr>
      <th scope="row">—</th>
      <td>{name}</td>
      <td>{segment.trade_count}</td>
      <td>{SUFFICIENCY_LABEL[segment.sufficiency]}</td>
      <td>{metricText(segment.expectancy)}</td>
      {pro && <td />}
      {pro && <td />}
    </tr>
  );
}

function RegimeTable({ caption, report }: { caption: string; report: RegimeReportDto }) {
  return (
    <div className="sources-table-wrap">
      <table className="sources-table">
        <caption>
          {caption} — etiketli: {report.tagged_trades}/{report.total_trades}
        </caption>
        <thead>
          <tr>
            <th scope="col">Rejim</th>
            <th scope="col">İşlem</th>
            <th scope="col">Yeterli mi</th>
            <th scope="col">İşlem başına ortalama</th>
          </tr>
        </thead>
        <tbody>
          {report.slices.map((s) => (
            <tr key={s.regime}>
              <th scope="row">{s.regime === 'UNTAGGED' ? 'Etiketsiz' : s.regime}</th>
              <td>{s.metrics.trade_count}</td>
              <td>{s.sufficient ? 'Evet' : 'Hayır (dilim eşiği altında)'}</td>
              <td>{metricText(s.metrics.expectancy)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Regimes({ doc, pro }: SectionProps) {
  return (
    <div className="sources-stack">
      {!pro && (
        <p className="sources-hint">
          Her işlemin rejimi, kararın verildiği anda ve yalnızca o ana kadar kapanmış mumlarla
          belirlenir. Sonradan gelen veri, işlemin sonucu veya tüm veri seti kullanılmaz.
        </p>
      )}
      {doc.regime_unavailable && (
        <p className="validation-refusal">Rejim kanıtı yok: {doc.regime_unavailable}</p>
      )}
      {doc.regime_timeframe && <p>Rejim zaman dilimi: {doc.regime_timeframe}</p>}
      <RegimeTable caption="Holdout" report={doc.regimes} />
      <RegimeTable caption="Geliştirme" report={doc.development_regimes} />
      {doc.regimes.concentrated_in && (
        <p className="validation-refusal">
          Sonuç tek bir rejimde yoğunlaşıyor: {doc.regimes.concentrated_in}
        </p>
      )}
      {pro && doc.decision_regimes.length > 0 && (
        <div className="sources-table-wrap">
          <table className="sources-table">
            <caption>Karar anı kanıtı ({doc.decision_regimes.length})</caption>
            <thead>
              <tr>
                <th scope="col">Karar</th>
                <th scope="col">Rejim</th>
                <th scope="col">Son okunan mum sonu</th>
                <th scope="col">Mum</th>
                <th scope="col">Gerekçe</th>
              </tr>
            </thead>
            <tbody>
              {doc.decision_regimes.map((r) => (
                <tr key={`${r.run_id}-${r.decision_sequence}`}>
                  <th scope="row">{formatTimestamp(r.decided_at)}</th>
                  <td>{r.regime ?? 'Bilinmiyor'}</td>
                  <td>{formatTimestamp(r.inputs_through)}</td>
                  <td>{r.candle_count}</td>
                  <td>{r.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Robustness({ doc, pro }: SectionProps) {
  const costs = doc.costs;
  const parameters = doc.parameters;
  return (
    <div className="sources-stack">
      {!pro && (
        <p className="sources-hint">
          Bunlar yalnızca geliştirme döneminde çalıştırılır ve holdout’a hiç dokunmaz. Amaç en iyi
          ayarı bulmak değil, sonucun küçük değişikliklere ne kadar dayanıklı olduğunu görmektir.
        </p>
      )}
      <section className="sources-card" aria-labelledby="validation-costs">
        <h4 id="validation-costs">Maliyet senaryoları</h4>
        {costs === null ? (
          <p className="sources-empty">Maliyet senaryosu belirtilmedi.</p>
        ) : (
          <ul className="sources-list">
            {costs.expectancy_change.map(([name, change]) => {
              const survives = costs.survives.find(([n]) => n === name)?.[1] ?? null;
              return (
                <li key={name}>
                  <span className="sources-list__name">{name}</span>
                  <span>ortalamadaki değişim: {metricText(change)}</span>
                  <span>pozitif kalıyor mu: {yesNo(survives)}</span>
                  {pro && (
                    <span className="sources-code">
                      {Object.entries(
                        costs.scenarios.find((s) => s.name === name)?.assumptions ?? {},
                      )
                        .map(([k, v]) => `${k}=${v}`)
                        .join(' · ')}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="sources-card" aria-labelledby="validation-parameters">
        <h4 id="validation-parameters">Parametre komşuları</h4>
        {parameters === null ? (
          <p className="sources-empty">Parametre duyarlılığı çalıştırılmadı.</p>
        ) : (
          <>
            <p>
              İşaret değiştiren komşu var mı: {yesNo(parameters.any_sign_flip)} · en büyük göreli
              değişim: {parameters.largest_relative_change ?? MISSING_DISPLAY}
            </p>
            <div className="sources-table-wrap">
              <table className="sources-table">
                <caption>Belirtilen sırada; &quot;en iyi&quot; satırı yoktur</caption>
                <thead>
                  <tr>
                    <th scope="col">Parametre</th>
                    <th scope="col">Rol</th>
                    <th scope="col">Değer</th>
                    <th scope="col">İşlem</th>
                    <th scope="col">İşlem başına ortalama</th>
                    <th scope="col">İşaret değişti</th>
                  </tr>
                </thead>
                <tbody>
                  {parameters.rows.map((r) => (
                    <tr key={`${r.row.parameter ?? 'base'}-${r.row.role}`}>
                      <th scope="row">{r.row.parameter ?? 'Temel ayar'}</th>
                      <td>{r.row.role}</td>
                      <td>{r.row.value ?? MISSING_DISPLAY}</td>
                      <td>{r.row.sample.trade_count}</td>
                      <td>{metricText(r.metrics.expectancy)}</td>
                      <td>{r.row.role === 'BASE' ? MISSING_DISPLAY : yesNo(r.sign_flip)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      <section className="sources-card" aria-labelledby="validation-concentration">
        <h4 id="validation-concentration">Yoğunlaşma (geliştirme)</h4>
        <ul className="sources-list">
          {doc.concentration.map((c) => (
            <li key={c.top}>
              <span className="sources-list__name">En iyi {c.top} işlem</span>
              <span>kazançtaki payı: {metricText(c.winners_share, 'percentage')}</span>
              <span>onlarsız toplam: {metricText(c.total_without)}</span>
              <span>işaret değişiyor mu: {yesNo(c.sign_changes)}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function DistributionRow({ name, d }: { name: string; d: DistributionDto | null }) {
  if (!d) {
    return (
      <tr>
        <th scope="row">{name}</th>
        <td colSpan={6}>{MISSING_DISPLAY}</td>
      </tr>
    );
  }
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>{d.p05}</td>
      <td>{d.p25}</td>
      <td>{d.p50}</td>
      <td>{d.p75}</td>
      <td>{d.p95}</td>
      <td>{d.adverse_extreme}</td>
    </tr>
  );
}

function MonteCarlo({ doc, pro }: SectionProps) {
  const mc = doc.monte_carlo;
  if (!mc) {
    return <p className="sources-empty">Bu doğrulamada Monte Carlo istenmedi.</p>;
  }
  const insufficient = mc.sufficiency !== 'ADEQUATE' && mc.sufficiency !== 'LIMITED';
  return (
    <div className="sources-stack">
      <p className="validation-statement">{mc.statement}</p>
      {insufficient && (
        <p className="validation-refusal">
          Holdout örneklemi {sufficiencyLabel(mc.sufficiency).toLocaleLowerCase('tr-TR')} (
          {mc.trade_count} işlem). Aşağıdaki dağılım yalnızca bu işlemlerin sırasıyla ilgili bir
          tanımdır; kanıt değildir.
        </p>
      )}
      {mc.reason && <p className="validation-refusal">{mc.reason}</p>}
      {!pro && (
        <p className="sources-hint">
          Aynı işlemler farklı sıralarda gelseydi düşüş ve kayıp serileri ne olurdu? İşlemlerin
          birbirinden bağımsız olduğu varsayılır; gerçek piyasalarda kayıplar kümelenebilir.
        </p>
      )}
      <dl className="sources-facts">
        <dt>Gözlenen en büyük düşüş</dt>
        <dd>{mc.observed_max_drawdown ?? MISSING_DISPLAY}</dd>
        <dt>Gözlenen en uzun kayıp serisi</dt>
        <dd>{mc.observed_max_loss_streak ?? MISSING_DISPLAY}</dd>
        <dt>Simülasyonların gözlenene eşit veya daha iyi düşüş payı</dt>
        <dd>{formatValue(mc.drawdown_at_or_below_observed, 'ratio')}</dd>
      </dl>
      <div className="sources-table-wrap">
        <table className="sources-table">
          <caption>Dağılım (yüzdelikler; &quot;en iyi simülasyon&quot; gösterilmez)</caption>
          <thead>
            <tr>
              <th scope="col">Ölçü</th>
              <th scope="col">%5</th>
              <th scope="col">%25</th>
              <th scope="col">%50</th>
              <th scope="col">%75</th>
              <th scope="col">%95</th>
              <th scope="col">En olumsuz</th>
            </tr>
          </thead>
          <tbody>
            <DistributionRow name="En büyük düşüş" d={mc.max_drawdown} />
            <DistributionRow name="En uzun kayıp serisi" d={mc.max_loss_streak} />
            {mc.config.method === 'BOOTSTRAP' && (
              <DistributionRow name="Toplam sonuç" d={mc.terminal} />
            )}
          </tbody>
        </table>
      </div>
      {mc.terminal_invariant && (
        <p className="sources-hint">
          Yeniden sıralamada toplam sonuç değişmez; bu yüzden toplam için bir dağılım gösterilmez.
        </p>
      )}
      {pro && (
        <p className="sources-code">
          method={mc.config.method} · seed={mc.config.seed} · simulations={mc.config.simulations}·
          trades={mc.trade_count} · sufficiency={mc.sufficiency}
        </p>
      )}
    </div>
  );
}

function TallyColumn({ label, t }: { label: string; t: TallyDto }): ReactNode {
  return (
    <section className="sources-card" aria-label={label}>
      <h4>{label}</h4>
      <dl className="sources-facts">
        <dt>Değerlendirilen karar</dt>
        <dd>{t.boundaries}</dd>
        <dt>Giriş önerisi</dt>
        <dd>
          {t.entry_proposals} (uzun {t.long_proposals} · kısa {t.short_proposals})
        </dd>
        <dt>Sinyal yok / bekle</dt>
        <dd>
          {t.no_signal} / {t.wait}
        </dd>
        <dt>Kullanılamayan</dt>
        <dd>{t.unavailable}</dd>
        <dt>Veri boşluğu</dt>
        <dd>{t.gaps}</dd>
      </dl>
      {t.level_touches.length > 0 && (
        <ul className="sources-list" aria-label="Seviye dokunuşları">
          {t.level_touches.map(([name, count]) => (
            <li key={name}>
              <span className="sources-list__name">Seviye dokunuşu: {name}</span>
              <span>{count}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Shadow({ doc, pro }: SectionProps) {
  const shadow = doc.shadow;
  if (!shadow) {
    return <p className="sources-empty">Bu doğrulama bir gölge koşusuyla karşılaştırılmadı.</p>;
  }
  if (!shadow.available || !shadow.comparison) {
    return (
      <div className="sources-stack">
        <p className="validation-refusal">
          Karşılaştırma yapılamadı. İki taraf aynı veri setini, aynı kuralları ve parametreleri,
          aynı karar zaman dilimini ve aynı piyasa zamanını görmedikçe karşılaştırılmaz.
        </p>
        <ul className="validation-reasons">
          {shadow.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </div>
    );
  }
  const c = shadow.comparison;
  return (
    <div className="sources-stack">
      <p className="validation-statement">{c.realized_result}</p>
      {!pro && (
        <p className="sources-hint">
          Gölge modu bir seviyeye fiyatın <strong>dokunduğunu</strong> kaydeder; bu bir dolum
          değildir. Bu yüzden yalnızca kararlar karşılaştırılır, kâr/zarar karşılaştırılmaz.
        </p>
      )}
      <div className="sources-grid">
        <TallyColumn label="Geriye dönük test" t={c.backtest} />
        <TallyColumn label="Gölge modu" t={c.shadow} />
      </div>
      <p>
        Öneri oranı (test / gölge): {formatValue(c.proposal_rate[0], 'percentage')} /{' '}
        {formatValue(c.proposal_rate[1], 'percentage')}
      </p>
      {pro && (
        <p className="sources-code">
          long_share={c.long_share.join(' / ')} · shadow_unavailable_rate=
          {c.shadow_unavailable_rate ?? 'none'}
        </p>
      )}
    </div>
  );
}
