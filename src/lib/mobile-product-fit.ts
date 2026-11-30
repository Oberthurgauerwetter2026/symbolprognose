/** Keep the full control area visible; never scale labels or touch targets. */
export function mobileProductHeight(viewport: number, contentTop: number, contentHeight: number, currentHeight: number, minimum = 160): number {
  return Math.max(minimum, Math.floor(viewport - contentTop - (contentHeight - currentHeight) - 12));
}