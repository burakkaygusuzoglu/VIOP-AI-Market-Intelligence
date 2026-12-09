import type { Messages } from '../../define';
import type { ErrorsMessages } from '../errors';

/** Turkish for the `errors` namespace. Loaded on demand; a missing or mistyped key is a compile error. */
export const errorsTr: Messages<ErrorsMessages> = {
  codes: {
    PRODUCT_METADATA_UNAVAILABLE:
      'Bu işlem için doğrulanmış sözleşme bilgileri gerekir ve bu enstrüman için mevcut değildir.',
    METADATA_UNAVAILABLE: 'Bu işlem için doğrulanmış sözleşme bilgileri gerekir.',
    RESOURCE_LIMIT:
      'Bu istek, uygulamanın izin verdiği sınırı aşıyor. Kapsamını küçültüp tekrar deneyin.',
    BUSY: 'Aynı türden başka bir çalışma sürüyor. Bitmesini bekleyip tekrar deneyin.',
    RATE_LIMITED: 'Kısa sürede çok fazla istek gönderildi. Biraz bekleyip tekrar deneyin.',
    LIVE_DISABLED: 'Canlı simülasyon bu ortamda etkin değil.',
    SHADOW_DISABLED: 'Gölge mod bu ortamda etkin değil.',
    NOT_CONFIGURED: 'Bu isteğe bağlı özellik bu ortamda kurulmamış.',
    VISION_NOT_CONFIGURED: 'İsteğe bağlı yapay zekâ ekran görüntüsü okuma özelliği kurulmamış.',
    EXPECTED_VERSION_REQUIRED:
      'Tekrar oturumunun konumu doğrulanamadı. Oturumu yeniden yükleyip tekrar deneyin.',
    VERSION_CONFLICT:
      'Bu oturum yüklendikten sonra değişti. Güncel durumunu görmek için yeniden yükleyin.',
    IDEMPOTENCY_CONFLICT:
      'Bu istek daha önce farklı ayrıntılarla gönderildi. Yeniden yükleyip tekrar deneyin.',
    IDEMPOTENCY_KEY_REUSED:
      'Bu istek daha önce farklı ayrıntılarla gönderildi. Yeni bir istek başlatın.',
    ATTEMPT_KEY_REUSED:
      'Bu istek daha önce farklı bir soru için kullanıldı. Yeni bir istek başlatın.',
    VALIDATION_KEY_REUSED:
      'Bu istek daha önce farklı bir doğrulama için kullanıldı. Yeni bir istek başlatın.',
    SLIPPAGE_OFF_GRID: 'Kayma, bu sözleşmenin fiyat adımının tam katı değil.',
    SLIPPAGE_OFF_PRODUCT_GRID: 'Kayma, bu sözleşmenin fiyat adımının tam katı değil.',
    BAR_OFF_GRID: 'Bu verideki bir fiyat, sözleşmenin fiyat adımlarına uymuyor.',
    DATASET_OFF_PRODUCT_GRID: 'Bu veri kümesindeki fiyatlar, sözleşmenin fiyat adımlarına uymuyor.',
    SUB_RUN_NOT_COMPLETED:
      'Bu doğrulamanın bir bölümü tamamlanmadığı için sonuç yayımlanamıyor. Yeniden çalıştırın.',
    PARAMETER_BASE_MISMATCH:
      'Bir parametrenin belirtilen temel değeri, stratejinin gerçek değeriyle uyuşmuyor.',
    DATASET_INVALID: 'Dosya piyasa verisi olarak okunamadı.',
    EMPTY_UPLOAD: 'Yüklenen dosya boş.',
    UNSUPPORTED_TIMEFRAME: 'Bu zaman dilimi desteklenmiyor.',
    REPLAY_END: 'Tekrar, veri kümesinin sonuna ulaştı.',
    END_OF_DATASET: 'Tekrar, veri kümesinin sonuna ulaştı.',
    SESSION_ENDED: 'Bu oturum sona erdi.',
    RISK_NOT_PERMITTED: 'Risk kuralları bu pozisyona izin vermiyor.',
    INVALID_RISK_SETTINGS: 'Risk ayarları geçerli değil.',
    INCOMPLETE_RISK_CONFIGURATION: 'Risk ayarları eksik.',
    INTERNAL_ERROR: 'Sunucu bu isteği tamamlayamadı.',
    ANALYSIS_UNAVAILABLE: 'Bu veri için analiz üretilemedi.',
  },
  families: {
    NOT_FOUND: 'İstenen kayıt artık mevcut değil veya bulunamadı.',
    STORE_UNAVAILABLE: 'Kayıtlı verilere geçici olarak erişilemiyor. Birazdan tekrar deneyin.',
    INVALID: 'Girilen değerlerden bazıları geçerli değil.',
    CAPACITY: 'Etkin oturum sayısı üst sınıra ulaştı.',
    NOT_COMPOSED: 'Bu özellik bu ortamda kullanılamıyor.',
  },
  status: {
    network: 'Sunucuya ulaşılamadı. Uygulamanın çalıştığından emin olun.',
    badResponse: 'Sunucu, uygulamanın bu sürümünün okuyamadığı bir yanıt gönderdi.',
    validation: (count) =>
      count === 1 ? 'Bir girdi doğrulanamadı.' : `${count} girdi doğrulanamadı.`,
    400: 'İstek kabul edilemedi.',
    404: 'İstenen kayıt bulunamadı.',
    409: 'Bu işlem mevcut durumla çelişiyor. Yeniden yükleyip tekrar deneyin.',
    413: 'İstek çok büyük.',
    422: 'Girilen değerlerden bazıları geçerli değil.',
    429: 'Sunucu benzer bir istekle meşgul. Birazdan tekrar deneyin.',
    503: 'Bu özellik geçici olarak kullanılamıyor.',
    server: 'Sunucu bu isteği tamamlayamadı.',
    unknown: 'İstek tamamlanamadı.',
  },
  diagnostic: 'Teknik ayrıntılar',
  code: (code) => `Kod: ${code}`,
};
