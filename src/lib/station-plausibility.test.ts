import { describe, expect, it } from "vitest";
import { cleanRaw, cleanRow } from "./station-plausibility";
import type { RawValues } from "./station-ingest";

const raw = (over: Partial<RawValues>): RawValues => ({ temp: null, dewpt: null, hum: null, press: null, rain_rate: null, rain_day: null, wind: null, gust: null, gust_day: null, dir: null, ...over });

describe("Plausibilitätsprüfung der Stationswerte", () => {
  it("leert den Zählerüberlauf von Amriswil 2019 und behält die übrigen Werte der Zeile", () => {
    const { row, dropped } = cleanRow({ station_id: "a", measured_at: "2019-10-17T10:00:00Z", temperature: 21474842.2, humidity: 81, wind_gust: 214748364, rain_inc: 0.2 }, "readings");
    expect(row).toEqual({ station_id: "a", measured_at: "2019-10-17T10:00:00Z", temperature: null, humidity: 81, wind_gust: null, rain_inc: 0.2 });
    expect(dropped).toEqual(["temperature", "wind_gust"]);
  });

  it("lässt echte Extremwerte und fehlende Werte unberührt", () => {
    const real = { temperature: 38.3, dew_point: -44.1, humidity: 2, pressure: 931.8, wind_gust: 30.8, wind_dir: 0, rain_inc: null };
    expect(cleanRow(real, "readings")).toEqual({ row: real, dropped: [] });
    const day = { temp_min: -15.1, temp_max: 38.3, wind_dir_avg: -179.9, rain_sum: 81.8 };
    expect(cleanRow(day, "daily")).toEqual({ row: day, dropped: [] });
  });

  it("entfernt bei Tageswerten auch den Zeitpunkt des unplausiblen Extrems", () => {
    const { row } = cleanRow({ day: "2019-10-17", temp_avg: 418.4, temp_min: -6.5, temp_min_at: "2019-10-17T05:00:00Z", temp_max: 21474842.2, temp_max_at: "2019-10-17T10:00:00Z", humidity_avg: 1091279 }, "daily");
    expect(row).toEqual({ day: "2019-10-17", temp_avg: null, temp_min: -6.5, temp_min_at: "2019-10-17T05:00:00Z", temp_max: null, temp_max_at: null, humidity_avg: null });
  });

  it("verwirft negative Regenmengen und Feuchte über 100 %", () => {
    expect(cleanRow({ rain_inc: -0.2, humidity: 100.5, rain_rate: 76000 }, "readings").dropped).toEqual(["humidity", "rain_rate", "rain_inc"]);
  });

  it("behandelt unplausible Werte im Messpaket als nicht gesendet", () => {
    const { values, dropped } = cleanRaw(raw({ temp: 2147483.6, hum: 87, rain_day: 3.4, gust_day: 214748364 }));
    expect(values).toEqual(raw({ hum: 87, rain_day: 3.4 }));
    expect(dropped).toEqual(["temp", "gust_day"]);
  });
});
