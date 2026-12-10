import { describe, expect, it } from "vitest";
import { advectedOnly, checkAdvectManifest, mergeAdvectFrames, usableAdvectFrames, type AdvectFrame } from "./advect-frames";

const iso = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 10, h, m)).toISOString().replace(".000Z", "Z");
const RUN = "2026-12-10T03:00:00Z";
const NOW = Date.UTC(2026, 11, 10, 5, 30);

const hour = (h: number, source = "icon-ch1"): { t: string; source: string; precipUrl: string; computed?: boolean } => ({ t: iso(h), source, precipUrl: `regular-${h}` });
const original = (h: number): AdvectFrame => ({ t: iso(h), url: `clean-${h}`, kind: "original", hour: iso(h) });
const quarters = (h: number): AdvectFrame[] =>
  [15, 30, 45].map((m) => ({ t: iso(h, m), url: `mid-${h}-${m}`, kind: "computed" as const, hour: iso(h) }));

describe("checkAdvectManifest", () => {
  const FORECAST_AT = new Date(NOW - 20 * 60_000).toISOString();
  const forecast = { run: RUN, generatedAt: FORECAST_AT };
  const manifest = (over: Record<string, unknown> = {}) => ({
    experimental: true, run: RUN, runStatus: "confirmed",
    generatedAt: new Date(NOW - 10 * 60_000).toISOString(), frames: [original(6), ...quarters(6)],
    hours: [{ t: iso(6), mode: "advected" }, { t: iso(7), mode: "scalar" }, { t: iso(8), mode: "scalar" }, { t: iso(9), mode: "last" }],
    ...over,
  });
  it("accepts frames of the same confirmed model run and reports the methods", () => {
    const got = checkAdvectManifest(manifest(), forecast);
    expect(got.frames).toHaveLength(4);
    expect(got.status).toMatchObject({ active: true, reason: null, run: RUN, advected: 1, scalar: 2 });
  });
  it("stays valid between model runs however old it is", () => {
    // Zwischen zwei ICON-CH1-Läufen liegen drei Stunden: die Folge bleibt gültig,
    // solange sie zum selben Lauf und zur gezeigten Prognose gehört.
    const built = new Date(NOW - 170 * 60_000).toISOString();
    const got = checkAdvectManifest(manifest({ generatedAt: built }), { run: RUN, generatedAt: new Date(NOW - 178 * 60_000).toISOString() });
    expect(got.status.active).toBe(true);
  });
  it("never mixes model runs", () => {
    expect(checkAdvectManifest(manifest(), { ...forecast, run: "2026-12-10T06:00:00Z" }).status.reason).toBe("other-run");
    expect(checkAdvectManifest(manifest({ runStatus: "derived" }), forecast).status.reason).toBe("run-unconfirmed");
    expect(checkAdvectManifest(manifest(), { ...forecast, run: null }).status.reason).toBe("no-forecast-run");
    expect(usableAdvectFrames(manifest(), { ...forecast, run: "2026-12-10T06:00:00Z" })).toEqual([]);
  });
  it("rejects frames built before the shown forecast", () => {
    const old = manifest({ generatedAt: new Date(Date.parse(FORECAST_AT) - 30 * 60_000).toISOString() });
    expect(checkAdvectManifest(old, forecast)).toMatchObject({ frames: [], status: { active: false, reason: "older-than-forecast" } });
  });
  it("names the reason for missing or malformed data", () => {
    expect(checkAdvectManifest(null, forecast).status.reason).toBe("no-manifest");
    expect(checkAdvectManifest(manifest({ frames: [{ t: "x", url: 1 }] }), forecast).status.reason).toBe("no-frames");
    expect(checkAdvectManifest(manifest({ generatedAt: "x" }), forecast).status.reason).toBe("no-frames");
  });
});

describe("mergeAdvectFrames", () => {
  type F = { t: string; source: string; precipUrl: string; computed?: boolean };
  const measured: F = { t: iso(5, 30), source: "radar", precipUrl: "radar" };
  const nowcast: F = { t: iso(5, 45), source: "nowcast", precipUrl: "nowcast" };
  it("leaves the frames untouched without test images", () => {
    const frames = [measured, hour(6), hour(7)];
    expect(mergeAdvectFrames(frames, [])).toEqual(frames);
  });
  it("replaces model hours and inserts the three computed frames between them", () => {
    const out = mergeAdvectFrames([measured, nowcast, hour(6), hour(7)], [original(6), ...quarters(6), original(7)]);
    expect(out.map((f) => [f.t.slice(11, 16), f.precipUrl, f.computed === true])).toEqual([
      ["05:30", "radar", false], ["05:45", "nowcast", false], ["06:00", "clean-6", false],
      ["06:15", "mid-6-15", true], ["06:30", "mid-6-30", true], ["06:45", "mid-6-45", true],
      ["07:00", "clean-7", false],
    ]);
  });
  it("keeps the original hour standing when no motion was confirmed", () => {
    const out = mergeAdvectFrames([hour(6), hour(7)], [original(6), original(7)]);
    expect(out.map((f) => f.precipUrl)).toEqual(["clean-6", "clean-7"]);
  });
  it("never touches measurement, nowcast or ICON-CH2", () => {
    const ch2 = hour(7, "icon-ch2");
    const out = mergeAdvectFrames([measured, nowcast, hour(6), ch2], [original(6), ...quarters(6), original(7)]);
    expect(out).toEqual([measured, nowcast, { ...hour(6), precipUrl: "clean-6" }, ch2]);
  });
  it("needs the complete set of in-between frames and both hours", () => {
    expect(mergeAdvectFrames([hour(6), hour(7)], [original(6), ...quarters(6).slice(0, 2), original(7)]).map((f) => f.precipUrl))
      .toEqual(["clean-6", "clean-7"]);
    expect(mergeAdvectFrames([hour(6), hour(7)], [original(6), ...quarters(6)]).map((f) => f.precipUrl))
      .toEqual(["clean-6", "regular-7"]);
    expect(mergeAdvectFrames([hour(6), hour(8)], [original(6), ...quarters(6), original(8)]).map((f) => f.precipUrl))
      .toEqual(["clean-6", "clean-8"]);
  });
});

describe("advectedOnly", () => {
  it("keeps original hours and proven displacement, drops amount-only states", () => {
    const frames: AdvectFrame[] = [
      original(6), ...quarters(6).map((f) => ({ ...f, method: "advected" as const })),
      original(7), ...quarters(7).map((f) => ({ ...f, method: "scalar" as const })),
      original(8),
    ];
    const kept = advectedOnly(frames);
    expect(kept.filter((f) => f.kind === "computed").map((f) => f.hour)).toEqual([iso(6), iso(6), iso(6)]);
    expect(kept.filter((f) => f.kind === "original")).toHaveLength(3);
    // Die Methode übersteht das Einlesen des Manifests.
    const manifest = { experimental: true, run: RUN, runStatus: "confirmed", generatedAt: new Date(NOW).toISOString(), frames };
    expect(usableAdvectFrames(manifest, { run: RUN, generatedAt: null }).filter((f) => f.method === "scalar")).toHaveLength(3);
  });
});
