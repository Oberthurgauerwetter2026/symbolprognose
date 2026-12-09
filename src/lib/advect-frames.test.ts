import { describe, expect, it } from "vitest";
import { advectedOnly, mergeAdvectFrames, usableAdvectFrames, type AdvectFrame } from "./advect-frames";

const iso = (h: number, m = 0) => new Date(Date.UTC(2026, 11, 10, h, m)).toISOString().replace(".000Z", "Z");
const RUN = "2026-12-10T03:00:00Z";
const NOW = Date.UTC(2026, 11, 10, 5, 30);

const hour = (h: number, source = "icon-ch1"): { t: string; source: string; precipUrl: string; computed?: boolean } => ({ t: iso(h), source, precipUrl: `regular-${h}` });
const original = (h: number): AdvectFrame => ({ t: iso(h), url: `clean-${h}`, kind: "original", hour: iso(h) });
const quarters = (h: number): AdvectFrame[] =>
  [15, 30, 45].map((m) => ({ t: iso(h, m), url: `mid-${h}-${m}`, kind: "computed" as const, hour: iso(h) }));

describe("usableAdvectFrames", () => {
  const manifest = (over: Record<string, unknown> = {}) => ({
    experimental: true, run: RUN, runStatus: "confirmed",
    generatedAt: new Date(NOW - 10 * 60_000).toISOString(), frames: [original(6), ...quarters(6)], ...over,
  });
  it("accepts frames of the same confirmed model run", () => {
    expect(usableAdvectFrames(manifest(), RUN, NOW)).toHaveLength(4);
  });
  it("never mixes model runs", () => {
    expect(usableAdvectFrames(manifest(), "2026-12-10T06:00:00Z", NOW)).toEqual([]);
    expect(usableAdvectFrames(manifest({ runStatus: "derived" }), RUN, NOW)).toEqual([]);
    expect(usableAdvectFrames(manifest(), null, NOW)).toEqual([]);
  });
  it("drops stale or malformed data", () => {
    expect(usableAdvectFrames(manifest({ generatedAt: new Date(NOW - 60 * 60_000).toISOString() }), RUN, NOW)).toEqual([]);
    expect(usableAdvectFrames(null, RUN, NOW)).toEqual([]);
    expect(usableAdvectFrames(manifest({ frames: [{ t: "x", url: 1 }] }), RUN, NOW)).toEqual([]);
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
    expect(usableAdvectFrames(manifest, RUN, NOW).filter((f) => f.method === "scalar")).toHaveLength(3);
  });
});
