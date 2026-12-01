import { describe, expect, it } from "vitest";
import { mergeReading, parseNum, planIngest, pushLink, type RawValues } from "./station-ingest";

const none: RawValues = { temp: null, dewpt: null, hum: null, press: null, rain_rate: null, rain_day: null, wind: null, gust: null, gust_day: null, dir: null };
const noon = new Date("2026-12-01T11:07:30Z");

describe("Meteobridge-Empfang", () => {
  it("wertet leere Felder und nicht aufgelöste Platzhalter nicht als Messwert", () => {
    expect(parseNum("[th0temp-act]")).toBeNull();
    expect(parseNum("---")).toBeNull();
    expect(parseNum("")).toBeNull();
    expect(parseNum("-3.1")).toBe(-3.1);
  });

  it("zählt Regen als Zuwachs der Tagessumme seit dem letzten Paket", () => {
    const plan = planIngest({ rain_daily: 2.4, wind_gust_daily: null, measured_at: "2026-12-01T11:02:00Z" }, { ...none, rain_day: 3.0 }, noon);
    expect(plan.rainInc).toBeCloseTo(0.6);
    expect(plan.update["rain_daily"]).toBe(3.0);
  });

  it("zählt nach Mitternacht die neue Tagessumme ganz und nie einen negativen Zuwachs", () => {
    const afterMidnight = new Date("2026-12-01T23:03:00Z"); // 00:03 Schweizer Zeit
    expect(planIngest({ rain_daily: 8, wind_gust_daily: null, measured_at: "2026-12-01T22:58:00Z" }, { ...none, rain_day: 0.2 }, afterMidnight).rainInc).toBe(0.2);
    expect(planIngest({ rain_daily: 8, wind_gust_daily: null, measured_at: "2026-12-01T11:02:00Z" }, { ...none, rain_day: 7.5 }, noon).rainInc).toBe(0);
  });

  it("führt die stärkste Böe des Tages nach und legt das Paket ins 10-Minuten-Fenster", () => {
    const plan = planIngest({ rain_daily: null, wind_gust_daily: 41, measured_at: "2026-12-01T11:02:00Z" }, { ...none, gust: 35 }, noon);
    expect(plan.update["wind_gust_daily"]).toBe(41);
    expect(plan.update["wind_gust"]).toBe(35);
    expect(plan.bucketIso).toBe("2026-12-01T11:00:00.000Z");
    expect(plan.rainInc).toBeNull();
  });

  it("summiert Regen im selben Fenster und behält fehlende Werte", () => {
    const merged = mergeReading({ temperature: 4.1, dew_point: 2, humidity: 90, pressure: 1012, rain_rate: 0, rain_inc: 0.4, wind_speed: 3, wind_gust: 9, wind_dir: 250 }, { ...none, temp: 4.3 }, 0.2);
    expect(merged.temperature).toBe(4.3);
    expect(merged.humidity).toBe(90);
    expect(merged.rain_inc).toBeCloseTo(0.6);
  });

  it("baut die Sendeadresse mit Schlüssel und Geräte-Platzhaltern", () => {
    const link = pushLink("https://oberthurgauerwetter.ch", "abc");
    expect(link.startsWith("https://oberthurgauerwetter.ch/api/public/meteobridge?token=abc&temp=[th0temp-act]")).toBe(true);
    expect(link).toContain("rain_day=[rain0total-daysum]");
  });
});
