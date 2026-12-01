import { describe, expect, it } from "vitest";
import { MIRROR_FLOOR, mirrorStart, nextStart, staleKeys, windowEnd } from "./station-mirror";

describe("Übernahme aus dem Weather Hub", () => {
  it("beginnt ohne Bestand ganz vorn und sonst mit Rückgriff vor der jüngsten Zeile", () => {
    expect(mirrorStart(null, 3 * 3600_000)).toBe(MIRROR_FLOOR);
    expect(mirrorStart("2026-12-01T20:30:00Z", 3 * 3600_000)).toBe("2026-12-01T17:30:00.000Z");
  });

  it("liest bei voller Seite im selben Zeitfenster weiter und springt sonst ans Fensterende", () => {
    const end = windowEnd("2026-06-01T00:00:00Z", 2 * 86400_000);
    expect(end).toBe("2026-06-03T00:00:00.000Z");
    expect(nextStart("2026-06-01T00:00:00Z", end, ["2026-06-01T00:10:00Z", "2026-06-02T00:00:00+00:00"], 2)).toBe("2026-06-02T00:00:00.000Z");
    expect(nextStart("2026-06-01T00:00:00Z", end, ["2026-06-01T00:10:00Z"], 2)).toBe(end);
    expect(nextStart("2026-06-01T00:00:00Z", end, [], 2)).toBe(end);
  });

  it("bleibt nie auf derselben Zeit hängen", () => {
    expect(nextStart("2026-06-01T00:00:00Z", "2026-06-03T00:00:00.000Z", ["2026-06-01T00:00:00Z", "2026-06-01T00:00:00Z"], 2)).toBe("2026-06-03T00:00:00.000Z");
  });

  it("findet manuelle Regensummen, die in der Quelle gelöscht wurden", () => {
    const local = [{ station_id: "a", day: "2026-11-01" }, { station_id: "a", day: "2026-11-02" }];
    expect(staleKeys(local, [{ station_id: "a", day: "2026-11-02" }])).toEqual([{ station_id: "a", day: "2026-11-01" }]);
  });
});
