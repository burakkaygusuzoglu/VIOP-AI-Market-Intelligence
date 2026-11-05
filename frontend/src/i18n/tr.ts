import type { Translations } from './en';

/**
 * Turkish, kept as a second dictionary with the same shape as `en.ts`.
 * English is the default; nothing selects this today.
 */
export const tr: Translations = {
  appName: 'VİOP AI Piyasa Zekâsı',
  tagline: 'Analiz, eğitim ve risk yönetimi destek sistemi',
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
  },
  executionMode: {
    title: 'Çalışma Modu',
    value: 'YALNIZCA ANALİZ VE SİNYAL',
    detail:
      'Bu uygulama gerçek emir göndermez. Tüm gerçek işlemleri kullanıcı kendi aracı kurumunda manuel olarak girer.',
  },
};
