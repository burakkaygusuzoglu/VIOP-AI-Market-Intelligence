import type { Messages } from '../../define';
import type { ShellMessages } from '../shell';

/** Turkish for the `shell` namespace. Loaded on demand; a missing or mistyped key is a compile error. */
export const shellTr: Messages<ShellMessages> = {
  appName: 'VIOP Intelligence',
  skipToContent: 'İçeriğe geç',
  tagline: 'Piyasa zekâsı ve strateji araştırma platformu',
  documentTitle: (screen) => `${screen} · VIOP Intelligence`,
  nav: {
    label: 'Ana gezinme',
    openMenu: 'Gezinme menüsünü aç',
    closeMenu: 'Gezinme menüsünü kapat',
    groups: {
      overview: 'Genel Bakış',
      workspace: 'Çalışma Alanı',
      research: 'Araştırma',
      system: 'Sistem',
    },
    screens: {
      dashboard: 'Araştırma Özeti',
      analyze: 'Piyasa Analizi',
      workspace: 'Analiz Çalışma Alanı',
      paper: 'Sanal İşlemler',
      performance: 'Performans ve Günlük',
      replay: 'Piyasa Tekrarı',
      backtest: 'Geriye Dönük Test',
      validation: 'Strateji Doğrulama',
      live: 'Canlı Simülasyon',
      shadow: 'Gölge Mod',
      sources: 'Veri Kaynakları',
    },
  },
  mode: {
    legend: 'Görünüm',
    beginner: 'Başlangıç',
    beginnerHint: 'Özet ve gerekçeler',
    pro: 'Uzman',
    proHint: 'Ham değerler ve referanslar',
    chipBeginner: 'Başlangıç görünümü · rehberli',
    chipPro: 'Uzman görünümü · teknik ayrıntı',
  },
  language: {
    legend: 'Dil',
    en: 'English',
    tr: 'Türkçe',
    changed: (name) => `Dil ${name} olarak değiştirildi.`,
  },
  demo: {
    unknownTitle: 'Çalışma modu doğrulanamadı.',
    unknownBody:
      'Sunucu bağlantısı yeniden kurulana kadar bu sayfadaki her sonucu doğrulanmamış kabul edin.',
    region: 'Araştırma Demosu açıklaması',
    tag: 'ARAŞTIRMA DEMOSU',
    title: 'Sentetik veri; gerçek piyasa kanıtı değildir.',
    details: 'Bunun anlamı ve demonun gösteremedikleri',
    instruments: (symbols) => `Sentetik enstrümanlar: ${symbols}`,
    trustPolicy: (policy) => `Sözleşme güven politikası: ${policy}`,
    badge: 'SENTETİK DEMO',
    badgeTitle:
      'Gerçek hesaplama motorlarıyla, sentetik mumlar ve test amaçlı sözleşme bilgileri kullanılarak üretildi. Gerçek piyasa kanıtı değildir.',
    unconfirmed: 'MOD DOĞRULANAMADI',
    unconfirmedTitle: 'Çalışma modu doğrulanamadı. Bu sonucu doğrulanmamış kabul edin.',
    navTag: 'ARAŞTIRMA DEMOSU · sentetik veri',
    serverText: 'Sunucu tarafından İngilizce sağlanmıştır.',
  },
  systemStatus: {
    title: 'Sistem Durumu',
    checking: 'Kontrol ediliyor…',
    ok: 'Çalışıyor',
    degraded: 'Kısıtlı çalışıyor',
    unreachable: 'Sunucuya ulaşılamıyor',
    environment: 'Ortam',
    version: 'Sürüm',
    checkedAt: 'Kontrol zamanı',
    components: 'Bileşenler',
    database: 'Veritabanı',
    latency: 'Gecikme',
    retry: 'Tekrar dene',
    details: 'Sistem ayrıntıları',
  },
  executionMode: {
    title: 'Çalışma Modu',
    value: 'YALNIZCA ANALİZ VE SİNYAL',
    detail:
      'Bu uygulama hiçbir zaman gerçek emir göndermez. Gerçek işlemler, kullanıcı tarafından kendi aracı kurumunda manuel olarak girilir.',
  },
};
