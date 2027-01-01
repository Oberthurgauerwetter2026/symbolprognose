import { r2ObjectUrlCandidates } from "@/lib/r2-url.server";

function candidates(key: string): string[] {
  return [
    ...r2ObjectUrlCandidates(process.env["R2_PUBLIC_URL"], key),
    ...r2ObjectUrlCandidates(process.env["RADAR_R2_PUBLIC_URL"], key),
  ].filter((url, index, all) => all.indexOf(url) === index);
}

/** Erste erfolgreiche Antwort aus dem Bildspeicher; `null`, wenn keine. */
export async function fetchSatelliteObject(key: string, cacheSeconds: number): Promise<Response | null> {
  for (const url of candidates(key)) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(4000),
        cf: { cacheTtl: cacheSeconds },
      } as RequestInit);
      if (res.ok) return res;
    } catch (error) {
      console.warn(`[satellite] ${key}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return null;
}
