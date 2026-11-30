import { describe, expect, it } from "vitest";
import { warningSlotSpan, type BandSlot } from "./warning-bands";

const H = 3600_000;
/** Spalten 01:00 … 08:00, je eine Stunde. */
const slots: BandSlot[] = Array.from({ length: 8 }, (_, i) => ({ startMs: (i + 1) * H, endMs: (i + 2) * H }));

describe("warningSlotSpan", () => {
  it("spannt genau die Stunden der Warnung (02:00–07:00)", () => {
    expect(warningSlotSpan(slots, 2 * H, 7 * H)).toEqual({ first: 1, last: 5, continuesBefore: false, continuesAfter: false });
  });
  it("beginnt an der ersten Spalte, wenn die Warnung schon läuft, und reicht über das Ende hinaus", () => {
    expect(warningSlotSpan(slots, 0, 20 * H)).toEqual({ first: 0, last: 7, continuesBefore: true, continuesAfter: true });
  });
  it("zeigt nichts für Warnungen ausserhalb der Zeitleiste oder ohne Dauer", () => {
    expect(warningSlotSpan(slots, 10 * H, 12 * H)).toBeNull();
    expect(warningSlotSpan(slots, 3 * H, 3 * H)).toBeNull();
    expect(warningSlotSpan(slots, Number.NaN, 3 * H)).toBeNull();
  });
  it("berührt eine Spalte auch bei teilweiser Überdeckung", () => {
    expect(warningSlotSpan(slots, 2.5 * H, 3.25 * H)).toMatchObject({ first: 1, last: 2 });
  });
});
