import { describe, expect, it } from "vitest";
import { checkCorrection, mergeOverrides } from "./rain-overrides";
import { overridePlan } from "./station-mirror";
import { withRainOverrides } from "./station-extremes";
import { rankStations } from "./station-ranking";
import type { StationSum } from "./station-series";

const A = "69a6f29c-6603-43fe-90a7-c92796183531", B = "ba4b631b-cf76-4b79-8f0d-4f9a334e02a4";

describe("Regenkorrektur aus der Redaktion", () => {
  it("geht der Korrektur aus dem Weather Hub vor, andere Tage bleiben", () => {
    const merged = mergeOverrides(
      [{ station_id: A, day: "2026-11-19", rain_sum: 4 }, { station_id: A, day: "2026-11-18", rain_sum: 1.2 }],
      [{ station_id: A, day: "2026-11-19", rain_sum: 12.5 }, { station_id: B, day: "2026-11-19", rain_sum: 0 }],
    );
    expect(merged).toHaveLength(3);
    expect(merged.find((r) => r.station_id === A && r.day === "2026-11-19")?.rain_sum).toBe(12.5);
    expect(merged.find((r) => r.station_id === A && r.day === "2026-11-18")?.rain_sum).toBe(1.2);
  });

  it("wird vom laufenden Abgleich weder überschrieben noch gelöscht", () => {
    const local = [{ station_id: A, day: "2026-11-19", origin: "editor" }, { station_id: A, day: "2026-11-10", origin: "editor" }, { station_id: B, day: "2026-11-01", origin: "hub" }];
    const plan = overridePlan(local, [{ station_id: A, day: "2026-11-19", rain_sum: 4 }, { station_id: B, day: "2026-11-19", rain_sum: 2 }], true);
    expect(plan.write).toEqual([{ station_id: B, day: "2026-11-19", rain_sum: 2 }]);
    expect(plan.remove).toEqual([{ station_id: B, day: "2026-11-01", origin: "hub" }]);
    expect(overridePlan(local, [], false).remove).toEqual([]);
  });

  it("nimmt nur Tage bis heute und Summen von 0 bis 500 mm an", () => {
    expect(checkCorrection("2026-12-01", 12.34, "2026-12-01")).toEqual({ ok: true, value: 12.3 });
    expect(checkCorrection("2026-12-01", 0, "2026-12-01")).toEqual({ ok: true, value: 0 });
    expect(checkCorrection("2026-12-02", 1, "2026-12-01").ok).toBe(false);
    expect(checkCorrection("2012-12-31", 1, "2026-12-01").ok).toBe(false);
    expect(checkCorrection("2026-12-01", -0.1, "2026-12-01").ok).toBe(false);
    expect(checkCorrection("2026-12-01", 501, "2026-12-01").ok).toBe(false);
    expect(checkCorrection("2026-13-40", 1, "2026-12-01").ok).toBe(false);
  });

  it("ersetzt den heutigen Tagesregen der Live-Messwerte", () => {
    const rows = withRainOverrides([{ station_id: A, temp_min: 1, temp_max: 5, rain_sum: 0.2 }], [{ station_id: A, rain_sum: 6.4 }, { station_id: B, rain_sum: 3 }]);
    expect(rows.find((r) => r.station_id === A)).toEqual({ station_id: A, temp_min: 1, temp_max: 5, rain_sum: 6.4 });
    expect(rows.find((r) => r.station_id === B)?.rain_sum).toBe(3);
  });
});

describe("Ranglisten der Stationen", () => {
  const st = (name: string, v: Partial<StationSum>): StationSum => ({ id: name, name, lat: 47.5, lon: 9.3, source: "own", days: 1, rain: null, tempAvg: null, tempMin: null, tempMax: null, gust: null, ...v });
  const stations = [st("Amriswil", { tempMax: 8.1, tempMin: -1.5, gust: 40, rain: 0 }), st("Horn", { tempMax: 9.4, tempMin: 0.3, gust: 62, rain: 5.2 }), st("Egnach", { tempMax: 7, tempMin: -3.2, rain: 2.6 })];

  it("führt die wärmste, die kälteste, die stärkste Böe und den meisten Regen an", () => {
    expect(rankStations(stations, "tempMax").map((r) => r.name)).toEqual(["Horn", "Amriswil", "Egnach"]);
    expect(rankStations(stations, "tempMin").map((r) => r.name)).toEqual(["Egnach", "Amriswil", "Horn"]);
    expect(rankStations(stations, "gust").map((r) => r.name)).toEqual(["Horn", "Amriswil"]);
    expect(rankStations(stations, "rain").map((r) => [r.name, r.value])).toEqual([["Horn", 5.2], ["Egnach", 2.6], ["Amriswil", 0]]);
  });

  it("gibt dem ersten Platz den vollen Balken und lässt Stationen ohne Wert weg", () => {
    expect(rankStations(stations, "tempMin")[0]?.share).toBe(100);
    expect(rankStations(stations, "rain").map((r) => r.share)).toEqual([100, 50, 4]);
    expect(rankStations([st("Leer", {})], "gust")).toEqual([]);
  });
});
