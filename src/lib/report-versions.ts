import { reportDraftSaveSchema, type ReportInput } from './weather-report';

export type ReportVersion = { id: string; published_at: string; content: ReportInput };
export const PREVIOUS_REPORT_LIMIT = 3;

/** Current snapshot remains available for the next publication, not in the earlier versions list. */
export function previousReportVersions(rows: readonly { id: string; published_at: string; content: unknown }[], current: string | null): ReportVersion[] {
  return rows.filter(row => !current || Date.parse(row.published_at) !== Date.parse(current)).slice(0, PREVIOUS_REPORT_LIMIT).map(row => ({
    id: row.id, published_at: row.published_at, content: reportDraftSaveSchema.parse(row.content),
  }));
}

/** Preserve wording and weekdays exactly; never roll an imported report forward. */
export function reportVersionInput(version: ReportVersion): ReportInput {
  return { ...version.content, days: version.content.days.map(day => ({ ...day })) };
}
