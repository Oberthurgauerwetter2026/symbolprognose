import { createServerFn } from "@tanstack/react-start";
import { usableAdvectFrames, type AdvectFrame } from "./advect-frames";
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

/**
 * Testbildfolge der Varianten «Natürlich – Hybrid Test» und «Natürlich – Advektion Test»: nur Bilder desselben bestätigten
 * ICON-CH1-Laufs wie die veröffentlichte Prognose; sonst leer (normale Stundenfolge).
 */
export const getAdvectFrames = createServerFn({ method: "GET" }).handler(async (): Promise<{ frames: AdvectFrame[] }> => {
  const [advect, forecast] = await Promise.all([
    readJson("radar/forecast-advect.json"),
    readJson("radar/forecast-frames.json"),
  ]);
  const models = (forecast as { models?: Record<string, { run?: unknown }> } | null)?.models;
  const run = models?.["icon-ch1"]?.run;
  const frames = usableAdvectFrames(advect, typeof run === "string" ? run : null, Date.now());
  return { frames: frames.map((f) => ({ ...f, url: toProxy(f.url) })) };
});
