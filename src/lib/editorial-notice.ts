/** One review task, even when several models or hazards need attention. */
export function warningReviewCount(signals: readonly unknown[] | undefined): 0 | 1 {
  return signals?.length ? 1 : 0;
}

/** Existing inbox items and the warning review must not replace one another. */
export function editorialNoticeCount(inbox: number, signals: readonly unknown[] | undefined): number {
  return inbox + warningReviewCount(signals);
}