/** Words and states shared by every screen. */
export const common = {
  en: {
    loading: 'Loading…',
    dateEcho: (value: string) => `Selected: ${value}`,
    refreshing: 'Refreshing…',
    retry: 'Try again',
    cancel: 'Cancel',
    close: 'Close',
    back: 'Back',
    open: 'Open',
    show: 'Show',
    hide: 'Hide',
    details: 'Details',
    technicalDetails: 'Technical details',
    unavailable: 'Unavailable',
    notApplicable: 'Not applicable',
    none: 'None',
    yes: 'Yes',
    no: 'No',
    utc: 'UTC',
    missingValue: 'not available',
    exactValue: (value: string) => `Exact value: ${value}`,
    page: (current: number, total: number) => `Page ${current} of ${total}`,
    showing: (shown: number, total: number) => `Showing ${shown} of ${total}`,
    previous: 'Previous',
    next: 'Next',
    long: 'Long',
    short: 'Short',
    serverLanguageNote: 'This text is written by the server and is shown in English.',
    synthetic: 'Synthetic',
    chooseFile: 'Choose file',
  },
};

/** The English messages; Turkish (`./tr/common.ts`) is typed against this. */
export type CommonMessages = (typeof common)['en'];
