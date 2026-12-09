/**
 * User-facing messages for API refusals and failures, keyed by the server's
 * stable machine code - never by matching the server's prose.
 *
 * `codes` holds the refusals a user meets in ordinary use. `families` covers a
 * code by its suffix (a code is an identifier, so its suffix is structure, not
 * wording). Anything else falls back to `status`, and the original code and
 * server text stay available as diagnostics.
 */
export const errors = {
  en: {
    codes: {
      PRODUCT_METADATA_UNAVAILABLE:
        'Verified contract information is required for this operation, and none is available for this instrument.',
      METADATA_UNAVAILABLE: 'Verified contract information is required for this operation.',
      RESOURCE_LIMIT:
        'This request is larger than the application allows. Reduce its size and try again.',
      BUSY: 'Another run of this kind is in progress. Wait for it to finish, then try again.',
      RATE_LIMITED: 'Too many requests in a short time. Wait a moment, then try again.',
      LIVE_DISABLED: 'Live simulation is not enabled in this environment.',
      SHADOW_DISABLED: 'Shadow mode is not enabled in this environment.',
      NOT_CONFIGURED: 'This optional feature has not been set up in this environment.',
      VISION_NOT_CONFIGURED: 'Optional AI screenshot reading has not been set up.',
      EXPECTED_VERSION_REQUIRED:
        'The replay position could not be confirmed. Reload the session and try again.',
      VERSION_CONFLICT:
        'This session changed since it was loaded. Reload it to see its current state.',
      IDEMPOTENCY_CONFLICT:
        'This request was already sent with different details. Reload and try again.',
      IDEMPOTENCY_KEY_REUSED:
        'This request was already sent with different details. Start a new one.',
      ATTEMPT_KEY_REUSED:
        'This request was already used for a different question. Start a new one.',
      VALIDATION_KEY_REUSED:
        'This request was already used for a different validation. Start a new one.',
      SLIPPAGE_OFF_GRID: 'The slippage is not a whole number of price ticks for this contract.',
      SLIPPAGE_OFF_PRODUCT_GRID:
        'The slippage is not a whole number of price ticks for this contract.',
      BAR_OFF_GRID: 'A price in this data is not on the contract’s tick grid.',
      DATASET_OFF_PRODUCT_GRID: 'Prices in this dataset are not on the contract’s tick grid.',
      SUB_RUN_NOT_COMPLETED:
        'Part of this validation did not finish, so no result can be published. Run it again.',
      PARAMETER_BASE_MISMATCH:
        'A parameter’s stated base value does not match the strategy’s actual value.',
      DATASET_INVALID: 'The file could not be read as market data.',
      EMPTY_UPLOAD: 'The uploaded file is empty.',
      UNSUPPORTED_TIMEFRAME: 'This timeframe is not supported.',
      REPLAY_END: 'The replay has reached the end of the dataset.',
      END_OF_DATASET: 'The replay has reached the end of the dataset.',
      SESSION_ENDED: 'This session has ended.',
      RISK_NOT_PERMITTED: 'The risk rules do not permit this position.',
      INVALID_RISK_SETTINGS: 'The risk settings are not valid.',
      INCOMPLETE_RISK_CONFIGURATION: 'The risk settings are incomplete.',
      INTERNAL_ERROR: 'The server could not complete this request.',
      ANALYSIS_UNAVAILABLE: 'The analysis could not be produced for this data.',
    },
    families: {
      NOT_FOUND: 'The requested item no longer exists or could not be found.',
      STORE_UNAVAILABLE: 'Stored data is temporarily unavailable. Try again shortly.',
      INVALID: 'Some of the values entered are not valid.',
      CAPACITY: 'The maximum number of active sessions has been reached.',
      NOT_COMPOSED: 'This feature is not available in this environment.',
    },
    status: {
      network: 'The server could not be reached. Check that the application is running.',
      badResponse: 'The server sent a response this version of the application cannot read.',
      validation: (count: number) =>
        count === 1
          ? 'One input could not be validated.'
          : `${count} inputs could not be validated.`,
      400: 'The request could not be accepted.',
      404: 'The requested item could not be found.',
      409: 'This conflicts with the current state. Reload and try again.',
      413: 'The request is too large.',
      422: 'Some of the values entered are not valid.',
      429: 'The server is busy with a similar request. Try again shortly.',
      503: 'This feature is temporarily unavailable.',
      server: 'The server could not complete this request.',
      unknown: 'The request could not be completed.',
    },
    diagnostic: 'Technical details',
    code: (code: string) => `Code: ${code}`,
  },
};

/** The English messages; Turkish (`./tr/errors.ts`) is typed against this. */
export type ErrorsMessages = (typeof errors)['en'];
