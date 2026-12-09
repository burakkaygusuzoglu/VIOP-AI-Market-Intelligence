import { ApiError } from '../api/client';
import type { T } from './index';

export interface DescribedError {
  /** What the user reads, in their language. */
  readonly message: string;
  /** The server's machine code, for the technical-details disclosure. */
  readonly code: string | null;
  /** The server's own text (English) or a technical description. Never the
   * only thing shown; offered under "Technical details". */
  readonly diagnostic: string | null;
}

const FAMILIES = ['NOT_FOUND', 'STORE_UNAVAILABLE', 'INVALID', 'CAPACITY', 'NOT_COMPOSED'] as const;

/**
 * A failure, in the user's language.
 *
 * Chosen by the server's machine code, then the code's family (its suffix - a
 * code is an identifier, so this is structure, never prose matching), then the
 * HTTP status. The server's English text is kept as a diagnostic so nothing it
 * said is hidden; it is just not what a Turkish reader is asked to read first.
 */
export function describeError(error: unknown, t: T): DescribedError {
  const e = t.errors;
  if (!(error instanceof ApiError)) {
    return {
      message: e.status.unknown,
      code: null,
      diagnostic: error instanceof Error ? error.message : null,
    };
  }
  const diagnostic = error.message || null;
  if (error.kind === 'network') return { message: e.status.network, code: null, diagnostic };
  if (error.kind === 'bad-response') {
    return { message: e.status.badResponse, code: null, diagnostic };
  }
  if (error.kind === 'validation') {
    return { message: e.status.validation(error.problemCount ?? 1), code: null, diagnostic };
  }

  const code = error.code;
  if (code) {
    const exact = (e.codes as Readonly<Record<string, string>>)[code];
    if (exact) return { message: exact, code, diagnostic };
    const family = FAMILIES.find((suffix) => code === suffix || code.endsWith(`_${suffix}`));
    if (family) return { message: e.families[family], code, diagnostic };
  }
  return { message: byStatus(error.status, t), code, diagnostic };
}

function byStatus(status: number | null, t: T): string {
  const s = t.errors.status;
  switch (status) {
    case 400:
      return s[400];
    case 404:
      return s[404];
    case 409:
      return s[409];
    case 413:
      return s[413];
    case 422:
      return s[422];
    case 429:
      return s[429];
    case 503:
      return s[503];
    default:
      return status !== null && status >= 500 ? s.server : s.unknown;
  }
}
