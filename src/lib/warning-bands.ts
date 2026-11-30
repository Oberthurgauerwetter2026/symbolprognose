/** Zeitspalte der Stundenprognose (Beginn inklusive, Ende exklusive). */
export interface BandSlot {
  startMs: number;
  endMs: number;
}

export interface BandSpan {
  /** Erste und letzte Spalte, die die Warnung berührt. */
  first: number;
  last: number;
  /** Warnung begann vor der ersten bzw. dauert über die letzte Spalte hinaus. */
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/** Spalten, über die sich eine Warnung erstreckt; null, wenn sie keine Spalte berührt. */
export function warningSlotSpan(slots: readonly BandSlot[], fromMs: number, toMs: number): BandSpan | null {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return null;
  let first = -1;
  let last = -1;
  slots.forEach((slot, i) => {
    if (slot.startMs < toMs && slot.endMs > fromMs) {
      if (first < 0) first = i;
      last = i;
    }
  });
  const firstSlot = slots[first];
  const lastSlot = slots[last];
  if (!firstSlot || !lastSlot) return null;
  return {
    first,
    last,
    continuesBefore: fromMs < firstSlot.startMs,
    continuesAfter: toMs > lastSlot.endMs,
  };
}
