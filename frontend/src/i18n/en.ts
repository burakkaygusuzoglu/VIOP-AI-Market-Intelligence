/**
 * English is the product language (English product standardisation work
 * package; it supersedes master spec section 4's Turkish-first default).
 *
 * The dictionary is a plain typed object rather than an i18n library: the
 * shell needs no runtime translation machinery, and adding one would be an
 * unjustified dependency (master spec section 106). Turkish remains available
 * as a second dictionary with the same shape (`tr.ts`).
 */
export const en = {
  appName: 'VIOP AI Market Intelligence',
  tagline: 'Analysis, education and risk-management support system',
  systemStatus: {
    title: 'System Status',
    checking: 'Checking…',
    ok: 'Operational',
    degraded: 'Degraded',
    unreachable: 'Server unreachable',
    environment: 'Environment',
    version: 'Version',
    checkedAt: 'Checked at',
    components: 'Components',
    database: 'Database',
    latency: 'Latency',
    retry: 'Retry',
  },
  executionMode: {
    title: 'Execution Mode',
    value: 'ANALYSIS AND SIGNALS ONLY',
    detail:
      'This application never sends real orders. Any real trade is entered manually by the user at their own broker.',
  },
} as const;

export type Translations = {
  readonly appName: string;
  readonly tagline: string;
  readonly systemStatus: { readonly [K in keyof typeof en.systemStatus]: string };
  readonly executionMode: { readonly [K in keyof typeof en.executionMode]: string };
};
