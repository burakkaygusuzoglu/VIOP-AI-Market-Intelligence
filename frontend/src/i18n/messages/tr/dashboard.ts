import type { Messages } from '../../define';
import type { DashboardMessages } from '../dashboard';

/** Turkish for the `dashboard` namespace. Loaded on demand; a missing or mistyped key is a compile error. */
export const dashboardTr: Messages<DashboardMessages> = {
  hero: {
    title: 'Piyasayı analiz edin, riski ölçün, fikri dürüstçe test edin',
    lede: 'Geçmiş OHLCV verileri üzerinde deterministik analiz. Her analiz geçicidir: kaydedilmez ve sayfa yenilendiğinde kaybolur. Buradaki hiçbir şey yatırım tavsiyesi değildir ve hiçbir zaman gerçek emir oluşturulmaz.',
    cta: 'Piyasa Analizini Başlat',
    mode: {
      normal:
        'Bu kurulum kendi geçmiş verilerinizle çalışır. Henüz Doğrulanmış Sözleşme Bilgileri kaydedilmediğinden, pozisyon fiyatlayan özellikler reddedilme gerekçelerini gösterir.',
      demo: 'Araştırma Demosu: her şey birlikte gelen sentetik verilerle çalışır. Sonuçlar bir stratejinin değil, araştırma sürecinin çalıştığını gösterir.',
      unknown:
        'Kurulum modu doğrulanamadı. Doğrulanana kadar bu sayfadaki hiçbir şey kullanılabilir olarak gösterilmez.',
      loading: 'Kurulum türü denetleniyor…',
    },
  },
  start: {
    title: 'Başlarken',
    introDemo:
      'Birlikte gelen sentetik verilerle adım adım bir yol. Her adım ilgili ekrana götürür.',
    introNormal: 'Kendi geçmiş verilerinizle adım adım bir yol. Her adım ilgili ekrana götürür.',
    stepLabel: (n) => `Adım ${n}`,
    chip: {
      synthetic: 'Sentetik veri',
      needsVerified: 'Doğrulanmış sözleşme bilgisi gerekli',
      unknown: 'Durum bilinmiyor',
    },
    dataset: {
      title: 'Bir veri kümesi seçin',
      demo: 'Demo, sentetik SYNTH-* veri kümeleriyle gelir. Bunlar Saklanan veri kümeleri bölümünde listelenir; Piyasa Tekrarı ve Geriye Dönük Test ekranlarında seçilebilir.',
      normal:
        'Kendi geçmiş mumlarınızı Piyasa Analizi ekranında CSV olarak yükleyin. Saklanan veri kümeleri bölümünde listelenir.',
      action: 'Veri kümelerine göz atın',
    },
    analyse: {
      title: 'Piyasa analizi çalıştırın',
      body: 'Seçtiğiniz mumlar üzerinde deterministik göstergeler, piyasa yapısı ve senaryolar.',
      demo: 'Deterministik göstergeler, piyasa yapısı ve senaryolar. Analiz ekranında “SYNTH-IDX örneğini yükle” formu birlikte gelen mumlarla doldurur; Analiz Et düğmesine basana kadar hiçbir şey çalışmaz.',
      action: 'Piyasayı analiz edin',
    },
    risk: {
      title: 'Riski inceleyin',
      demo: 'Analiz sonucu, demonun test amaçlı sözleşme bilgileriyle hesaplanan risk kararını ve Pozisyon Büyüklüğünü gösterir.',
      normal:
        'Analiz sonucu risk kararını gösterir. Pozisyon Büyüklüğü Doğrulanmış Sözleşme Bilgileri gerektirdiği için burada gerekçesiyle reddedilir.',
      action: 'Riski gözden geçirin',
    },
    simulate: {
      title: 'Geçmişi tekrar oynatın veya simüle pozisyon açın',
      demo: 'Geleceğe bakmadan geçmişte ilerleyin ya da sentetik bir enstrümanda sanal pozisyon açın.',
      normal:
        'Piyasa Tekrarı saklanan verilerinizle çalışır. Simüle pozisyon açmak Doğrulanmış Sözleşme Bilgileri gerektirir ve bu kurulumda reddedilir.',
      replay: 'Geçmişi tekrar oynatın',
      paper: 'Simüle pozisyon açın',
    },
    backtest: {
      title: 'Geriye dönük test çalıştırın',
      demo: 'Saklanan bir veri kümesine sabit kurallar uygulayın; her kararı ve simüle işlemi inceleyin.',
      normal:
        'Geriye dönük testler pozisyon fiyatladığı için Doğrulanmış Sözleşme Bilgileri gerektirir ve bu kurulumda reddedilir.',
      action: 'Geriye dönük test çalıştırın',
    },
    validate: {
      title: 'Stratejiyi doğrulayın',
      demo: 'Yayımlanmış doğrulamaları okuyun: İleriye Dönük Pencere Analizi, Ayrılmış Test Kümesi, Monte Carlo ve örneklem yeterliliği. Sentetik veride beklenen sonuç “Yetersiz Kanıt”tır.',
      normal:
        'Doğrulamalar geriye dönük testlerden üretilir; bu yüzden aynı Doğrulanmış Sözleşme Bilgilerini gerektirir.',
      action: 'Doğrulamaları okuyun',
    },
  },
  glance: {
    title: 'Araştırma durumu',
    intro:
      'Sunucunun sakladığı kayıtlardan okunur. Buradaki hiçbir şey tahmin değildir ve analiz geçmişi tutulmaz.',
    viewAll: 'Aç',
    error: 'Bu bölüm yüklenemedi.',
    datasets: {
      title: 'Saklanan veri kümeleri',
      empty:
        'Henüz saklanan veri kümesi yok. Başlamak için Piyasa Analizi ekranında geçmiş mumları yükleyin veya bir Piyasa Tekrarı başlatın.',
      candles: (count) => `${count} mum`,
      coverage: (from, to) => `${from} → ${to}`,
      latest: (when) => `Saklanan en son mum: ${when}`,
      noCoverage: 'Kapsam bildirilmedi',
      more: (shown, total) => `${total} veri kümesinden ${shown} tanesi gösteriliyor`,
    },
    positions: {
      title: 'Simüle pozisyonlar',
      total: 'Kayıtlı',
      open: 'Açık',
      closed: 'Kapalı',
      recent: 'En son',
      emptyDemo:
        'Henüz simüle pozisyon yok. Sanal İşlemler ekranında veya bir Piyasa Tekrarı oturumunda açabilirsiniz.',
      emptyNormal:
        'Henüz simüle pozisyon yok. Pozisyon açmak, bu kurulumda henüz bulunmayan Doğrulanmış Sözleşme Bilgilerini gerektirir.',
      state: {
        PENDING_ENTRY: 'Giriş bekleniyor',
        OPEN: 'Açık',
        PARTIALLY_CLOSED: 'Kısmen kapandı',
        AMBIGUOUS_HALTED: 'Belirsiz mumda durduruldu',
        CLOSED: 'Kapalı',
        CANCELLED: 'İptal edildi',
        REJECTED: 'Giriş reddedildi',
      },
    },
    backtests: {
      title: 'Son geriye dönük testler',
      empty: 'Henüz geriye dönük test çalıştırılmadı.',
      positions: (n) => `${n} simüle işlem`,
      runnerNote:
        'Testi üreten Test motoru sürümü, Geriye Dönük Test ekranında testin ayrıntısında gösterilir.',
      status: {
        PENDING: 'Beklemede',
        RUNNING: 'Çalışıyor',
        COMPLETED: 'Tamamlandı',
        FAILED: 'Başarısız',
      },
    },
    validations: {
      title: 'Son doğrulamalar',
      empty: 'Henüz yayımlanmış doğrulama yok.',
      holdout: (n) => `Ayrılmış Test Kümesinde ${n} işlem`,
      scorecard: 'Son Değerlendirme Tablosu',
      scorecardLoading: 'Son Değerlendirme Tablosu yükleniyor…',
      evidenceDemo:
        'Sentetik verilerden hesaplanmıştır: bir stratejinin değil, araştırma sürecinin çalıştığını gösterir.',
      evidenceNormal:
        'Sağladığınız geçmiş veriler üzerinde simülasyonlardır. Bir sonuca varmadan önce Değerlendirme Tablosunun tamamını okuyun.',
      dimension: {
        PERFORMANCE: 'Performans',
        RISK: 'Risk',
        GENERALIZATION: 'Genelleme',
        ROBUSTNESS: 'Sağlamlık',
        COST_SENSITIVITY: 'Maliyet duyarlılığı',
        REGIME_STABILITY: 'Rejim kararlılığı',
        SAMPLE_QUALITY: 'Örneklem yeterliliği',
      },
      status: {
        STRONG: 'Güçlü',
        ACCEPTABLE: 'Kabul edilebilir',
        WEAK: 'Zayıf',
        INSUFFICIENT_EVIDENCE: 'Yetersiz Kanıt',
      },
    },
  },
  modules: {
    title: 'Modüller',
    paper:
      'Yalnızca eklenebilen bir defter üzerinde simüle pozisyonlar. Hiçbir zaman gerçek emir gönderilmez.',
    performance: 'Simülasyon sonuçları, kırılımlar ve kendi not ve etiketleriniz.',
    replay: 'Saklanan geçmişte, geleceğe bakmadan mum mum ilerleyin.',
    backtest: 'Saklanan veri kümelerinde sabit kurallar; tam karar izi ve defterle.',
    validation:
      'İleriye Dönük Pencere Analizi, Ayrılmış Test Kümesi, Monte Carlo, duyarlılık ve örneklem yeterliliği.',
    sources:
      'Verinin nereden geldiği ve neyin doğrulandığı. Lisanslı bir veri sağlayıcısı bağlı değil.',
    live: 'Saklanan geçmiş, canlı akış hattından yeniden oynatılır. Hiçbir zaman borsa akışı değildir.',
    shadow: 'Hiçbir pozisyon açmadan sinyalleri ve sonraki gelişmeleri kaydeder.',
  },
  capabilities: {
    summary: 'Bu kurulumda neler çalışıyor',
    intro: 'Kodun içerdiklerinden değil, sunucunun bu kurulum için bildirdiklerinden çıkarılır.',
    outside: 'Bu sürümün kapsamı dışında',
    outsideIntro:
      'Bunlar bu sürümün parçası değildir. Boş kartlar yerine yalnızca adlarıyla listelenir.',
    technical: 'Her özelliğin iç durumunu ve erişim yolunu gösterin.',
  },
};
