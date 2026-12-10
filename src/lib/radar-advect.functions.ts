import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { checkAdvectManifest, type AdvectFrame, type AdvectStatus } from "./advect-frames";
import { checkD2Manifest, checkNowcastTest, type D2Frame, type D2Status, type NowcastTest } from "./d2-frames";
import { fetchR2, r2ObjectUrlCandidates } from "./r2-url.server";

async function readJson(path: string): Promise<unknown> {
  const candidates = [
    ...r2ObjectUrlCandidates(process.env["RADAR_MANIFEST_URL"], path),
    ...r2ObjectUrlCandidates(process.env["RADAR_R2_PUBLIC_URL"], path),
    ...r2ObjectUrlCandidates(process.env["R2_PUBLIC_URL"], path),
  ].filter((url, index, all) => all.indexOf(url) === index);
  for (const url of candidates) {
    try {
      const res = await fetchR2(url, { signal: AbortSignal.timeout(8000) });
      if (res.ok) return await res.json();
    } catch {
      // nächster Kandidat
    }
  }
  return null;
}

function toProxy(raw: string): string {
  try {
    const m = new URL(raw).pathname.match(/\/(radar\/[A-Za-z0-9._\-/]+\.png)$/i);
    return m?.[1] ? `/api/public/radar/proxy?path=${encodeURIComponent(m[1])}` : raw;
  } catch {
    return raw;
  }
}

export type AdvectVariant = "standard" | "local";
export type AdvectResult = { frames: AdvectFrame[]; status: AdvectStatus; variant: AdvectVariant };

/**
 * 15-Minuten-Bildfolge der Hybridanimation: nur Bilder desselben bestätigten
 * ICON-CH1-Laufs wie die veröffentlichte Prognose und nicht älter als diese;
 * sonst leer (normale Stundenfolge) samt Grund. «local» ist die getrennte
 * Versuchsfolge (Verlagerung je Niederschlagsgebiet); fehlt sie oder passt
 * sie nicht, gilt die Standardfolge.
 */
export const getAdvectFrames = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ variant: z.enum(["standard", "local"]).default("standard") }).parse(d ?? {}))
  .handler(async ({ data }): Promise<AdvectResult> => {
    const [standard, local, forecast] = await Promise.all([
      readJson("radar/forecast-advect.json"),
      data.variant === "local" ? readJson("radar/forecast-advect-local.json") : Promise.resolve(null),
      readJson("radar/forecast-frames.json"),
    ]);
    const fc = forecast as { generatedAt?: unknown; models?: Record<string, { run?: unknown }> } | null;
    const run = fc?.models?.["icon-ch1"]?.run;
    const identity = {
      run: typeof run === "string" ? run : null,
      generatedAt: typeof fc?.generatedAt === "string" ? fc.generatedAt : null,
    };
    const tried = data.variant === "local" ? checkAdvectManifest(local, identity) : null;
    const used = tried?.status.active ? tried : checkAdvectManifest(standard, identity);
    return {
      frames: used.frames.map((f) => ({ ...f, url: toProxy(f.url) })),
      status: used.status,
      variant: tried?.status.active ? "local" : "standard",
    };
  });

export type D2Result = { frames: D2Frame[]; status: D2Status; nowcast: NowcastTest | null };

/**
 * Bildfolge der Testvariante «ICON-D2 – Native 15 Minuten»: originale
 * Viertelstundenfelder eines bestätigten, aktuellen ICON-D2-Laufs; sonst leer
 * samt Grund (dann gilt die bisherige Prognose).
 */
export const getD2Frames = createServerFn({ method: "GET" }).handler(async (): Promise<D2Result> => {
  const [d2, nowcastRaw] = await Promise.all([readJson("radar/forecast-d2.json"), readJson("radar/nowcast-test.json")]);
  const used = checkD2Manifest(d2, Date.now());
  const nowcast = checkNowcastTest(nowcastRaw);
  return {
    frames: used.frames.map((f) => ({ ...f, url: toProxy(f.url) })),
    status: used.status,
    nowcast: nowcast ? { ...nowcast, frames: nowcast.frames.map((f) => ({ ...f, url: toProxy(f.url) })) } : null,
  };
});
