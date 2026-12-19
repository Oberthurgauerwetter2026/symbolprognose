/** One review task, even when several models or hazards need attention. */
export function warningReviewCount(signals: readonly unknown[] | undefined): 0 | 1 {
  return signals?.length ? 1 : 0;
}

/** Existing inbox items and the warning review must not replace one another. */
export function editorialNoticeCount(inbox: number, signals: readonly unknown[] | undefined): number {
  return inbox + warningReviewCount(signals);
}

/** Pending or inconclusive assessments must not erase a previously confirmed notice. */
export function editorialBadgeCount(inbox: number | undefined, assessment: { signals: readonly unknown[]; errors: readonly unknown[] } | undefined): number | null {
  if (inbox === undefined || !assessment || (!assessment.signals.length && assessment.errors.length)) return null;
  return editorialNoticeCount(inbox, assessment.signals);
}

/** An open app acknowledges the icon notice without completing the editorial tasks. */
export function editorialAppBadgeValue(count: number | null, visible: boolean): number | null {
  return visible ? 0 : count;
}