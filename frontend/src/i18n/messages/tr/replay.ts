import type { Messages } from '../../define';
import type { ReplayMessages } from '../replay';

/** Turkish for the `replay` namespace. Loaded on demand; a missing or mistyped key is a compile error. */
export const replayTr: Messages<ReplayMessages> = {
  title: 'Piyasa Tekrarı',
  back: 'Panoya dön',
  banner: {
    label: 'Simülasyon uyarısı',
    title: 'Piyasa tekrarı — simülasyon',
    bodyUploaded:
      'Kendi yüklediğiniz geçmiş veriler üzerinde mum mum ilerlersiniz. Her sayı seçtiğiniz geçmiş ana göre hesaplanır; o sırada henüz kapanmamış hiçbir mum gösterilmez. Gerçek emir oluşturulmaz.',
    bodyDemo:
      'Geçmiş bir veri kümesi üzerinde mum mum ilerlersiniz — Araştırma Demosunda birlikte gelen veri sentetiktir. Her sayı seçtiğiniz geçmiş ana göre hesaplanır; o sırada henüz kapanmamış hiçbir mum gösterilmez. Gerçek emir oluşturulmaz.',
  },
  state: {
    READY: 'Hazır',
    IN_PROGRESS: 'Devam ediyor',
    END_OF_DATASET: 'Veri kümesinin sonu',
  },
  cursor: {
    heading: 'Geçmiş piyasa zamanı',
    instrument: 'Enstrüman',
    stepTimeframe: 'Adım zaman dilimi',
    status: 'Durum',
    revealed: 'Gösterilen mumlar',
    version: 'Sürüm',
    dataset: 'Veri kümesi',
    start: 'Başlangıç',
    session: 'Oturum',
  },
  provenance: {
    dataUploaded: 'Veri: sizin sağladığınız geçmiş veriler',
    dataDemo: 'Veri: Araştırma Demosundaki geçmiş veri kümesi (birlikte gelen veri sentetiktir)',
    fills: 'Gerçekleşmeler: simüle',
    execution: 'Emir iletimi: kapalı',
  },
  chart: {
    heading: 'Gösterilen mumlar',
    tabsLabel: 'Zaman dilimi',
    missing: 'Bu zaman dilimi bu veri kümesinde yok.',
    revealed: (revealed, total) => `Veri kümesindeki ${total} mumdan ${revealed} tanesi gösterildi`,
    truncated: (drawn) => `; grafikte son ${drawn} tanesi çiziliyor.`,
    all: '; tamamı çiziliyor.',
    levelEntry: (position) => `${position} giriş gerçekleşmesi`,
    levelStop: (position) => `${position} zarar durdurma`,
    levelTarget: (position, index) => `${position} hedef ${index}`,
    levelsNote:
      'Çizgiler, açık pozisyonların kayıtlı giriş gerçekleşmesi, zarar durdurma ve açık hedefleridir.',
  },
  availability: {
    heading: 'Zaman dilimi kapsamı',
    caption: 'Bir mum yalnızca geçmiş piyasa zamanında veya öncesinde kapandıysa görünür.',
    timeframe: 'Zaman dilimi',
    revealed: 'Gösterilen',
    inDataset: 'Veri kümesinde',
  },
  analysis: {
    heading: 'Bu andaki analiz',
    time: 'Analiz zamanı:',
    produced: 'Deterministik analiz yalnızca bu ana kadar kapanmış mumlardan üretildi.',
    notEnough: 'Bu anda analiz için yeterli kapanmış mum yok.',
    candles: (timeframe, candles) => `${timeframe}: ${candles} mum`,
    notIncluded: ' · analize dahil edilmedi',
  },
  positions: {
    heading: 'Bu oturumdaki simüle pozisyonlar',
    empty: 'Bu oturumda henüz pozisyon açılmadı.',
    position: 'Pozisyon',
    direction: 'Yön',
    status: 'Durum',
    gross: 'Gerçekleşmiş (brüt)',
    bars: 'İşlenen mum',
  },
  performance: {
    scope: (count) => `Bu metrikler yalnızca bu oturumdaki ${count} pozisyonu kapsar.`,
  },
  sessions: {
    heading: 'Kayıtlı piyasa tekrarı oturumları',
    empty: 'Henüz oturum yok. Aşağıdan geçmiş veri yükleyerek başlayın.',
    candles: (revealed, total) => `${revealed} / ${total} mum`,
  },
  create: {
    heading: 'Yeni piyasa tekrarı oturumu',
    intro:
      'Her zaman dilimi için kendi geçmiş OHLCV dosyanızı yükleyin. Adım zaman dilimi bir adımda kaç mum ilerleneceğini belirler ve yüklenen dosyalar arasında olmalıdır.',
    symbol: 'Enstrüman kodu',
    symbolPlaceholder: 'örn. dosyanızdaki kod',
    symbolHint:
      'Yazdığınız kod doğrulanmış sözleşme bilgisi değildir: ondan çarpan, fiyat adımı veya teminat bilgisi türetilmez.',
    start: 'Başlangıç zamanı (UTC)',
    startHint:
      'Bu andan önce kapanan mumlar ısınma geçmişi olarak kullanılabilir; sonrakiler yalnızca adım adım gösterilir.',
    stepTimeframe: 'Adım zaman dilimi',
    fileLabel: (timeframe) => `${timeframe} dosyası`,
    notUploaded: 'Yüklenmedi',
    submit: 'Oturumu başlat',
  },
  controls: {
    heading: 'Piyasa tekrarı kontrolleri',
    end: 'Bu veri kümesindeki tüm mumlar gösterildi. Aynı veriyi yeniden izlemek için yeni bir oturum başlatın; piyasa tekrarı yalnızca ileri gider.',
    stepOne: 'Bir mum ilerle',
    pause: 'Duraklat',
    play: 'Oynat',
    speed: 'Oynatma hızı',
    speedValue: (value) => `${value}×`,
    speedNote:
      'Oynatma hızı yalnızca komutlar arasındaki bekleme süresini değiştirir. Aynı komut dizisi her hızda aynı mumları, aynı gerçekleşmeleri ve aynı sonuçları üretir.',
    howMany: 'Kaç mum',
    stepMany: (count) => `${count} mum ilerle`,
    limit: (max) => `En fazla ${max} mum`,
    analyse: 'Bu anı analiz et',
    performance: 'Oturum performansı',
    list: 'Oturum listesi',
    analysisNote:
      'Analiz yalnızca siz istediğinizde çalışır: ileri adım atmak kendi başına analiz üretmez ve dil modeli çağrısı başlatmaz.',
  },
};
