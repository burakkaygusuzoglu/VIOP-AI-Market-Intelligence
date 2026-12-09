import type { Messages } from '../../define';
import type { CapabilitiesMessages } from '../capabilities';

/** Turkish for the `capabilities` namespace. Loaded on demand; a missing or mistyped key is a compile error. */
export const capabilitiesTr: Messages<CapabilitiesMessages> = {
  categories: {
    AVAILABLE: {
      label: 'Kullanılabilir',
      badge: 'Kullanılabilir',
      explanation: 'Bu kurulumda çalışır.',
    },
    DEMO_ONLY: {
      label: 'Araştırma Demosunda kullanılabilir',
      badge: 'Sentetik demo',
      explanation:
        'Yalnızca sentetik SYNTH-* enstrümanlarında çalışır. Bunların sözleşme bilgileri test amaçlıdır ve hiçbir zaman doğrulanmış olarak gösterilmez; bu yüzden her sonuç bir simülasyondur, piyasa kanıtı değildir.',
    },
    NEEDS_VERIFIED_INFO: {
      label: 'Doğrulanmış piyasa bilgisi gerekli',
      badge: 'Doğrulanmış sözleşme bilgisi gerekli',
      explanation:
        'Pozisyonları fiyatladığı için çarpan ve fiyat adımı gibi Doğrulanmış Sözleşme Bilgileri gerektirir. Bu kurulumda henüz doğrulanmış kayıt yoktur; sunucu isteği gerekçesiyle reddeder. Araştırma Demosu aynı akışı sentetik veriyle gösterir.',
    },
    OPTIONAL_SETUP: {
      label: 'İsteğe bağlı kurulum gerekli',
      badge: 'Bu kurulumda kapalı',
      explanation:
        'Bu kurulumda etkin değil. Yerel kurulumda açılabilen isteğe bağlı bir özelliktir.',
    },
    TEMPORARILY_UNAVAILABLE: {
      label: 'Geçici olarak kullanılamıyor',
      badge: 'Geçici olarak kullanılamıyor',
      explanation: 'Geliştirildi, ancak şu anda bu kurulumda bağlı değil.',
    },
    OUTSIDE_RELEASE: {
      label: 'Bu sürümün kapsamı dışında',
      badge: 'Bu sürümde yok',
      explanation:
        'Bu sürümün parçası değildir. Çalışmayan bir şey çalışıyormuş gibi görünmesin diye yalnızca adıyla listelenir.',
    },
    UNKNOWN: {
      label: 'Bilinmiyor',
      badge: 'Durum bilinmiyor',
      explanation:
        'Kurulum modu doğrulanamadı; bu nedenle bu özellik kullanılabilir olarak gösterilmez.',
    },
  },
  items: {
    health: {
      name: 'Sistem durumu',
      description: 'Sunucunun ve veritabanının erişilebilir ve sağlıklı olduğunu denetler.',
    },
    'deterministic-analysis': {
      name: 'Piyasa Analizi',
      description:
        'Sağladığınız geçmiş mumlar üzerinde deterministik göstergeler, piyasa yapısı ve senaryolar. Her analiz geçicidir ve kaydedilmez.',
    },
    'market-data': {
      name: 'Geçmiş veri yükleme',
      description:
        'Kendi geçmiş mumlarınızı CSV dosyası olarak yükleyin. Uygulama piyasa verisini hiçbir zaman kendiliğinden indirmez.',
    },
    'screenshot-analysis': {
      name: 'Grafik ekran görüntüsü okuma',
      description:
        'Bir yapay zekâ görüntü modeli grafik ekran görüntüsünü onaylanacak bir gözlem olarak okur; hiçbir zaman piyasa gerçeği olarak değil.',
    },
    'screenshot-correction': {
      name: 'Gözlem düzeltmeleri',
      description:
        'Ekran görüntüsünden okunanı onaylayın, düzeltin veya reddedin. Özgün gözlem her zaman saklanır.',
    },
    synthesis: {
      name: 'Yapay zekâ açıklaması',
      description:
        'Tamamlanmış bir analizin isteğe bağlı yazılı açıklaması. Sayıları yorumlar; hiçbir zaman sayı üretmez.',
    },
    'paper-trading': {
      name: 'Sanal İşlemler',
      description:
        'Yalnızca eklenebilen bir defter üzerinde simüle edilmiş pozisyonlar. Hiçbir zaman gerçek emir oluşturulmaz veya iletilmez.',
    },
    'paper-performance': {
      name: 'Performans ve Günlük',
      description:
        'Simüle edilmiş pozisyonlarınızın sonuçları, kendi not ve etiketlerinizle. Hesaplanamayan bir ölçüt sıfır olarak değil, gerekçesiyle gösterilir.',
    },
    'market-replay': {
      name: 'Piyasa Tekrarı',
      description:
        'Saklanan geçmişte mum mum ilerleyin. Seçilen andan sonraki hiçbir veri okunmaz.',
    },
    backtesting: {
      name: 'Geriye Dönük Test',
      description:
        'Saklanan bir veri kümesine uygulanan sabit kurallar; tam karar izi ve pozisyon defteriyle.',
    },
    'strategy-validation': {
      name: 'Strateji Doğrulama',
      description:
        'Bir strateji için İleriye Dönük Pencere Analizi, Ayrılmış Test Kümesi, Monte Carlo, maliyet duyarlılığı ve örneklem yeterliliği.',
    },
    'simulated-live-stream': {
      name: 'Canlı Simülasyon',
      description:
        'Saklanan geçmiş, canlı akış hattı üzerinden yeniden oynatılır. Hiçbir zaman borsa akışı veya güncel fiyat değildir.',
    },
    'shadow-mode': {
      name: 'Gölge Mod',
      description:
        'Simüle edilmiş bir akışta sinyalleri ve sonraki gelişmelerini, hiçbir pozisyon açmadan kaydeder.',
    },
    'source-status': {
      name: 'Veri Kaynakları',
      description:
        'Verinin nereden geldiği ve sözleşme bilgilerinin doğrulama durumu. Salt okunur.',
    },
    'persisted-analysis': {
      name: 'Kayıtlı analizler',
      description: 'Bu sürümde analizler saklanmaz; sayfa yenilendiğinde her analiz kaybolur.',
    },
    'historical-analysis': {
      name: 'Analiz geçmişi',
      description: 'Kayıtlı analizler gerektirir; bu sürümde bu özellik yoktur.',
    },
    'live-analysis': {
      name: 'Canlı piyasa analizi',
      description:
        'Lisanslı bir gerçek zamanlı piyasa verisi sağlayıcısı gerektirir; bu sürümde bağlı bir sağlayıcı yoktur.',
    },
    watchlist: {
      name: 'İzleme listesi',
      description: 'Canlı piyasa verisi gerektirir; bu sürümde canlı veri yoktur.',
    },
    'setup-performance': {
      name: 'Strateji ve kurulum performansı',
      description:
        'Pozisyonlar onları öneren analize bağlanmadığı için kurulum veya piyasa rejimine göre sonuç çıkarılamaz.',
    },
  },
};
