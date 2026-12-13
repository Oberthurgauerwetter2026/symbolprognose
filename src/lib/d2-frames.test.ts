import { describe, expect, it } from "vitest";
import { checkD2Manifest, checkNowcastTest, D2_MAX_RUN_AGE_MS, mergeD2Frames, mergeTestNowcast, nowcastMethodText, radarModelSource, radarModelSlot } from "./d2-frames";

const RUN = Date.parse("2026-12-10T18:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString().replace(".000Z", "Z");
const d2 = (fromMin: number, n: number) =>
  Array.from({ length: n }, (_, k) => ({ t: iso(RUN + (fromMin + 15 * k) * 60_000), url: `u${fromMin + 15 * k}` }));
const manifest = (frames: unknown[], extra: Record<string, unknown> = {}) => ({
  experimental: true, model: "icon-d2", runStatus: "confirmed", run: iso(RUN), generatedAt: iso(RUN + 5_400_000), frames, ...extra,
});

describe("checkD2Manifest", () => {
  it("accepts a confirmed current run", () => {
    const r = checkD2Manifest(manifest(d2(60, 8)), RUN + 2 * 3_600_000);
    expect(r.status.active).toBe(true);
    expect(r.frames).toHaveLength(8);
    expect(r.status.end).toBe(iso(RUN + 165 * 60_000));
  });
  it("rejects a missing, foreign or stale manifest", () => {
    expect(checkD2Manifest(null, RUN).status.reason).toBe("no-manifest");
    expect(checkD2Manifest(manifest(d2(60, 8), { model: "icon-ch1" }), RUN).status.reason).toBe("no-manifest");
    expect(checkD2Manifest(manifest(d2(60, 8), { runStatus: "derived" }), RUN).status.reason).toBe("no-manifest");
    expect(checkD2Manifest(manifest(d2(60, 8)), RUN + D2_MAX_RUN_AGE_MS + 1).status.reason).toBe("stale-run");
  });
  it("keeps only the gapless start", () => {
    const frames = [...d2(60, 5), ...d2(180, 4)];
    expect(checkD2Manifest(manifest(frames), RUN + 3_600_000).frames).toHaveLength(5);
    expect(checkD2Manifest(manifest(d2(60, 3)), RUN + 3_600_000).status.reason).toBe("no-frames");
  });
});

describe("mergeD2Frames", () => {
  const h = (hours: number, source: string) => ({ t: iso(RUN + hours * 3_600_000), source, precipUrl: `${source}-${hours}` });
  const base = [
    { t: iso(RUN + 110 * 60_000), source: "radar", precipUrl: "r" },
    { t: iso(RUN + 115 * 60_000), source: "nowcast", precipUrl: "n" },
    h(2, "icon-ch1"), h(3, "icon-ch1"), h(4, "icon-ch2"), h(5, "icon-ch2"),
  ];
  it("replaces only the model part up to the last ICON-D2 frame", () => {
    const out = mergeD2Frames(base, d2(60, 9)); // 19:00 … 21:00, Übergabe um 20:00
    expect(out.map((f) => f.source)).toEqual(["radar", "nowcast", "icon-d2", "icon-d2", "icon-d2", "icon-d2", "icon-d2", "icon-ch2", "icon-ch2"]);
    expect(out[2]).toMatchObject({ t: iso(RUN + 2 * 3_600_000), precipUrl: "u120" });
    expect(out[6]).toMatchObject({ t: iso(RUN + 3 * 3_600_000), precipUrl: "u180" });
    expect(out.slice(0, 2)).toEqual(base.slice(0, 2));
    expect(out.slice(-2)).toEqual(base.slice(-2));
  });
  it("leaves everything unchanged without a frame at the handover", () => {
    expect(mergeD2Frames(base, d2(135, 9))).toEqual(base);
    expect(mergeD2Frames(base, [])).toEqual(base);
    expect(mergeD2Frames(base.slice(0, 2), d2(60, 9))).toEqual(base.slice(0, 2));
  });
});

describe("nowcast test frames", () => {
  const src = iso(RUN);
  const step = (min: number, source = "nowcast") => ({ t: iso(RUN + min * 60_000), source, sourceT: src, precipUrl: `std${min}` });
  const frames = [{ t: src, source: "radar", precipUrl: "r" }, step(5), step(10), { t: iso(RUN + 3_600_000), source: "icon-ch1", precipUrl: "m" }];
  const test = (extra: Record<string, unknown> = {}) => checkNowcastTest({
    experimental: true, method: "speed-lookback", sourceT: src, factor: 0.5, lookbackMin: 30,
    frames: [5, 10, 15].map((m) => ({ t: iso(RUN + m * 60_000), precipUrl: `test${m}` })), ...extra,
  });
  it("replaces every nowcast step from the same measurement", () => {
    const out = mergeTestNowcast(frames, test());
    expect(out.applied).toBe(true);
    expect(out.frames.map((f) => f.precipUrl)).toEqual(["r", "test5", "test10", "m"]);
    expect(nowcastMethodText(test(), true)).toContain("50 %");
  });
  it("keeps the standard nowcast when measurement or coverage differ", () => {
    expect(mergeTestNowcast(frames, test({ sourceT: iso(RUN - 300_000) })).applied).toBe(false);
    expect(mergeTestNowcast([...frames.slice(0, 3), step(20)], test()).frames[1]?.precipUrl).toBe("std5");
    expect(mergeTestNowcast(frames, null).applied).toBe(false);
    expect(test({ factor: 1.4 })).toBeNull();
    expect(nowcastMethodText(null, false)).toContain("Standard");
  });
});

describe("DWD standard radar payload", () => {
  it("accepts the productive non-experimental D2 manifest", () => {
    expect(checkD2Manifest(manifest(d2(60, 8), { experimental: false }), RUN + 3_600_000).status.active).toBe(true);
  });
  it("keeps native quarter hours without relabelling them as CH2", () => {
    expect(radarModelSource("icon-d2")).toBe("icon-d2");
    expect(radarModelSlot(RUN + 15 * 60_000, true)).toBe(true);
    expect(radarModelSlot(RUN + 15 * 60_000, false)).toBe(false);
    expect(radarModelSlot(RUN + 5 * 60_000, true)).toBe(false);
  });
});
