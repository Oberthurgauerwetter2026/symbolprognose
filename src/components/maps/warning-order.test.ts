import { describe, expect, it } from "vitest";
import { chronologicalWarnings } from "./warning-order";

const warning = (id: string, validFrom: string, level = 1) => ({ id, validFrom, level });
const ids = (items: ReturnType<typeof warning>[]) => chronologicalWarnings(items).map(w => w.id);

describe("Warnkarte und Lokalprognose: zeitliche Reihenfolge", () => {
  it("zeigt laufende und zuerst beginnende Warnungen auch in der Lokalprognose vor späteren, unabhängig von der Stufe", () => {
    expect(ids([
      warning("morgen", "2026-12-31T12:00:00Z", 3),
      warning("heute", "2026-12-30T20:00:00Z", 2),
      warning("läuft", "2026-12-30T12:00:00Z"),
    ])).toEqual(["läuft", "heute", "morgen"]);
  });
  it("ordnet gleiche Startzeiten nach der höheren Stufe", () => {
    expect(ids([warning("tief", "2026-12-30T12:00:00Z"), warning("hoch", "2026-12-30T12:00:00Z", 3)]))
      .toEqual(["hoch", "tief"]);
  });
  it("vergleicht tatsächliche Zeitpunkte auch bei unterschiedlichen Zeitzonen", () => {
    expect(ids([warning("später", "2026-12-30T12:00:00Z"), warning("früher", "2026-12-30T12:30:00+01:00")]))
      .toEqual(["früher", "später"]);
  });
  it("lässt die Originalreihenfolge im gemeinsamen Datenspeicher unverändert", () => {
    const original = [warning("später", "2026-12-31T12:00:00Z"), warning("früher", "2026-12-30T12:00:00Z")];
    expect(ids(original)).toEqual(["früher", "später"]);
    expect(original.map(w => w.id)).toEqual(["später", "früher"]);
  });
  it("ordnet fehlende Zeitpunkte zuletzt ein und erhält Gleichstände stabil", () => {
    expect(ids([warning("fehlt", ""), warning("a", "2026-12-30T12:00:00Z"), warning("b", "2026-12-30T12:00:00Z")]))
      .toEqual(["a", "b", "fehlt"]);
  });
});