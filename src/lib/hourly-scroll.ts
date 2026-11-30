/** Coordinates relative to the scrolling content, regardless of offsetParent. */
export function hourlyContentLeft(slotLeft: number, viewportLeft: number, scrollLeft: number): number {
  return slotLeft - viewportLeft + scrollLeft;
}

/** The leading hour owns the date; midnight changes it, not a look-ahead margin. */
export function visibleHourlyDay(
  slots: readonly { iso: string; left: number }[],
  days: readonly { iso: string }[],
  scrollLeft: number,
): number {
  let iso = slots[0]?.iso;
  for (const slot of slots) {
    if (slot.left > Math.max(0, scrollLeft)) break;
    iso = slot.iso;
  }
  return iso ? days.findIndex((day) => day.iso === iso.slice(0, 10)) : -1;
}