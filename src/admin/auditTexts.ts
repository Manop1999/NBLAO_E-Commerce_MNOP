/*
 * Static English texts of the Admin › Audit log screen (P1-04). The page translator turns them into Lao and Thai
 * through src/authTranslations.ts (exact matches); a test checks that every value here has both translations.
 * Event type codes and role names stay in English (data-i18n-skip / RoleName).
 */
export const AUDIT_TEXTS = {
  title: 'Audit log',
  colTime: 'Time',
  colCategory: 'Category',
  colAction: 'Action taken',
  colOutcome: 'Outcome',
  colActor: 'Performed by',
  colSubject: 'Target',
  colTeam: 'Team',
  fromDay: 'From',
  toDay: 'To',
  allCategories: 'All Categories',
  allActions: 'All actions',
  allOutcomes: 'All outcomes',
  everyone: 'Everyone',
  me: 'Me',
  clear: 'Clear filters',
  refresh: 'Refresh',
  details: 'Details',
  noDetails: 'No details.',
  loadMore: 'Load more',
  empty: 'No events match these filters.',
  loading: 'Loading events…',
  system: 'System',
  unknown: 'Unknown',
  customer: 'Customer',
  staffMember: 'Staff',
  hiddenAccount: 'Hidden account',
  filterByThis: 'Show only this',
  exportCsv: 'Export CSV',
  exportTitle: 'Export CSV',
  exportConfirm: 'Export the events of this period as CSV? The export itself is recorded in the audit log.',
  exportRange: 'Choose a period of at most one year.',
  exporting: 'Exporting…',
  exportDone: 'The CSV file was downloaded.',
  confirmExport: 'Export',
} as const

export const CATEGORY_LABELS = { SECURITY: 'Security', OPERATIONAL: 'Operational' } as const
export const OUTCOME_LABELS = { success: 'Success', failure: 'Failure', denied: 'Denied' } as const
