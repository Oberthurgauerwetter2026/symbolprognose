import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cache: vi.fn(),
  region: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    inputValidator: () => ({ handler: (fn: unknown) => fn }),
  }),
}));
vi.mock("@tanstack/react-start/server", () => ({ setResponseHeader: vi.fn() }));
vi.mock("./openmeteo-cache.server", () => ({
  getOpenMeteoCache: mocks.cache,
  getRadarRegionMax: mocks.region,
}));
vi.mock("./r2-url.server", () => ({
  fetchR2: mocks.fetch,
  r2ObjectUrlCandidates: (_base: unknown, path: string) => [`https://example.test/${path}`],
}));

import { getRadarFrames } from "./radar.functions";

const NOW = Date.parse("2026-12-13T00:10:00Z");
const RUN = Date.parse("2026-12-12T21:00:00Z");
const END = RUN + 48 * 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
const bbox = { minLat: 46.6, maxLat: 48.6, minLon: 7.4, maxLon: 11.6 };
const modelFrames = Array.from({ length: 192 }, (_, i) => ({
  t: iso(RUN + (i + 1) * 900_000),
  source: "icon-d2",
  precipUrl: `https://example.test/radar/forecast-d2/frame-${i}.png`,
}));

describe("DWD-only radar server payload", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mocks.region.mockResolvedValue(null);
    mocks.cache.mockResolvedValue(null);
    mocks.fetch.mockImplementation(async (url: string) => new Response(JSON.stringify(
      url.endsWith("/forecast-frames.json")
        ? { bbox, generatedAt: iso(NOW), coverage: 100, frames: modelFrames,
            horizon: { end: iso(END) }, validation: { status: "ok" },
            models: { "icon-d2": { used: true, run: iso(RUN), runStatus: "confirmed",
              firstFrame: modelFrames[0]?.t, lastFrame: iso(END) } } }
        : { bbox, generatedAt: iso(NOW), frames: [{ t: iso(NOW - 300_000),
            precipUrl: "https://example.test/radar/measurement.png" }] },
    )));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("keeps every native quarter hour up to run +48 h without an Open-Meteo cache", async () => {
    const payload = await getRadarFrames({ data: { extended: false } });
    const forecast = payload.frames.filter((f) => f.source !== "radar");
    expect(forecast).toHaveLength(modelFrames.filter((f) => Date.parse(f.t) > NOW).length);
    expect(forecast[0]?.t).toBe("2026-12-13T00:15:00Z");
    expect(forecast.at(-1)?.t).toBe(iso(END));
    expect(forecast.every((f) => f.source === "icon-d2" && f.values.length === 0)).toBe(true);
    expect(forecast[0]?.precipUrl).toContain("radar%2Fforecast-d2%2F");
    expect(payload.hasRealRadar).toBe(true);
    expect(payload.warning).toBeUndefined();
    if (!("forecastInfo" in payload)) throw new Error("DWD forecast metadata missing");
    expect(payload.forecastInfo?.models.map((m) => m.id)).toEqual(["icon-d2"]);
  });

  it("preserves measurement and stationary five-minute nowcast before the DWD handover", async () => {
    mocks.region.mockResolvedValue({ t: iso(NOW - 300_000), motion: { kmh: 0, dirFromDeg: 0 },
      phaseField: { t: iso(NOW - 300_000), url: "https://example.test/radar/phase/current.png" } });
    const payload = await getRadarFrames({ data: { extended: true } });
    const nowcast = payload.frames.filter((f) => f.source === "nowcast");
    expect(payload.frames.find((f) => f.source === "radar")?.t).toBe(iso(NOW - 300_000));
    expect(nowcast[0]?.t).toBe("2026-12-13T00:15:00Z");
    expect(nowcast.at(-1)?.t).toBe("2026-12-13T01:55:00Z");
    expect(nowcast.every((f) => f.intensityFactor === 1)).toBe(true);
    expect(nowcast.every((f) => f.phaseUrl === "/api/public/radar/proxy?path=radar%2Fphase%2Fcurrent.png")).toBe(true);
    const forecast = payload.frames.filter((f) => f.source === "icon-d2");
    expect(forecast[0]?.t).toBe("2026-12-13T02:00:00Z");
    expect(forecast.at(-1)?.t).toBe(iso(END));
  });

  it("never attaches cached CH1/CH2 amounts or a CH2 extension to DWD images", async () => {
    const points = Array.from({ length: 22 * 36 }, (_, i) => ({
      lat: bbox.minLat + Math.floor(i / 36) * (bbox.maxLat - bbox.minLat) / 21,
      lon: bbox.minLon + (i % 36) * (bbox.maxLon - bbox.minLon) / 35,
    }));
    const time = [iso(NOW + 3_600_000).slice(0, -1), iso(END + 3_600_000).slice(0, -1)];
    mocks.cache.mockResolvedValue({ grid: { points },
      phase1: points.map(() => ({ minutely_15: { time, precipitation: [8, 8] } })),
      phase2: points.map(() => ({ hourly: { time, precipitation: [9, 9] } })),
    });
    const payload = await getRadarFrames({ data: { extended: false } });
    const forecast = payload.frames.filter((f) => f.source !== "radar");
    expect(forecast.every((f) => f.source === "icon-d2" && f.values.length === 0)).toBe(true);
    expect(forecast.at(-1)?.t).toBe(iso(END));
  });
});