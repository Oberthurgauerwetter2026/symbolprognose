import { describe, expect, it } from "vitest";
import { aggregateSince, parseSmn, zurichMidnight } from "./station-refresh";

const HEAD = "station_abbr;reference_timestamp;tre200s0;ure200s0;tde200s0;prestas0;dkl010z0;fu3010z0;fu3010z1;rre150z0";
const CSV = [
  HEAD,
  "GUT;03.12.2026 12:50;1.9;99;1.8;982.0;200;3.6;7.2;0",
  "GUT;03.12.2026 16:00;2.3;99.2;2.2;982.6;160;2.2;9.7;0.4",
  "GUT;03.12.2026 16:10;2.3;99.2;2.2;982.6;153;3.6;6.8;",
  "GUT;03.12.2026 16:20;;;;;;;;",
  "GUT;03.12.2026 16:40;2.4;99;2.2;982.7;150;3.6;6.8;0",
].join("\n");
const ID = "11111111-1111-4111-8111-111111111111";
const NOW = Date.UTC(2026, 11, 3, 16, 25);

describe("MeteoSchweiz-Stationen direkt", () => {
  it("speichert jede Messung unter ihrem eigenen Zeitpunkt, Wind in m/s und Regen als 10-Minuten-Menge", () => {
    const rows = parseSmn(CSV, ID, NOW - 3 * 3_600_000, NOW);
    expect(rows.map((r) => r.measured_at)).toEqual(["2026-12-03T16:00:00.000Z", "2026-12-03T16:10:00.000Z"]);
    expect(rows[0]).toMatchObject({ station_id: ID, temperature: 2.3, dew_point: 2.2, humidity: 99.2, pressure: 982.6, wind_dir: 160, rain_inc: 0.4 });
    expect(rows[0]!.rain_rate).toBeCloseTo(2.4);
    expect(rows[0]!.wind_speed).toBeCloseTo(2.2 / 3.6);
    expect(rows[0]!.wind_gust).toBeCloseTo(9.7 / 3.6);
  });

  it("lässt fehlenden Regen offen statt 0 zu melden und überspringt leere, zu alte und künftige Zeilen", () => {
    const rows = parseSmn(CSV, ID, NOW - 3 * 3_600_000, NOW);
    expect(rows[1]).toMatchObject({ rain_inc: null, rain_rate: null, temperature: 2.3 });
    expect(rows).toHaveLength(2);
    expect(parseSmn("irgendwas\nohne;Kopf", ID, 0, NOW)).toEqual([]);
  });
});

describe("Zeitfenster der Stunden- und Tageswerte", () => {
  it("beginnt an einer vollen Stunde und an Schweizer Mitternacht des Vortags", () => {
    expect(aggregateSince(NOW)).toEqual({ hourly: "2026-12-03T13:00:00.000Z", daily: "2026-12-01T23:00:00.000Z" });
  });
  it("trifft Mitternacht auch im Sommer und an den Tagen der Zeitumstellung", () => {
    expect(new Date(zurichMidnight("2026-07-01")).toISOString()).toBe("2026-06-30T22:00:00.000Z");
    expect(new Date(zurichMidnight("2026-03-29")).toISOString()).toBe("2026-03-28T23:00:00.000Z");
    expect(new Date(zurichMidnight("2026-10-25")).toISOString()).toBe("2026-10-24T22:00:00.000Z");
    // Kurz nach Mitternacht am Tag nach der Umstellung: der Vortag beginnt noch in Sommerzeit.
    expect(aggregateSince(Date.UTC(2026, 9, 25, 23, 30)).daily).toBe("2026-10-24T22:00:00.000Z");
  });
});
