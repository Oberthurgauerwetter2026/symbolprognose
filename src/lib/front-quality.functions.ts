import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { TermRow } from "@/lib/front-quality";
import type { WorkflowRun } from "@/lib/front-quality.server";

const PREFIX = "fronts-archive";
const MAX_TERMS = 480; // 120 Tage zu vier Analysen

export interface ArchiveStatus {
  generated_at: string; version: string; processed: string[]; errors: string[]; archived?: number; pending?: string[];
  charts: { ok: boolean; listed: number; newest: string | null };
  icon: { ok: boolean | null; detail: { run: string; step: number } | string | null };
}
export interface MapStatus {
  generatedAt: string; valid: string; pressureSource: string; precipWindow: string;
  fronts: { ok: boolean; version?: string | null; run?: string | null; stepH?: number | null; count?: number; types?: Record<string, number>; temporal?: string[]; error?: string };
}
export interface FrontQualityData {
  index: { updated: string | null; versions: Record<string, { first_seen: string }>; terms: TermRow[]; total: number } | null;
  archive: ArchiveStatus | null;
  map: MapStatus | null;
  runs: { map: WorkflowRun | null; archive: WorkflowRun | null };
}

/** Frontenarchiv, Kartenlauf und DWD-Versorgung für das interne Qualitätsdashboard. */
export const getFrontQuality = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ password: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }): Promise<FrontQualityData> => {
    const { assertAdmin } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    const { r2Json, lastWorkflowRun } = await import("@/lib/front-quality.server");
    const [raw, archive, map, mapRun, archiveRun] = await Promise.all([
      r2Json<{ updated?: string; versions?: Record<string, { first_seen: string; parameters?: unknown }>; terms?: TermRow[] }>(`${PREFIX}/index.json`),
      r2Json<ArchiveStatus>(`${PREFIX}/status.json`),
      r2Json<MapStatus>("maps/europe-pressure-status.json"),
      lastWorkflowRun("pressure-map.yml"),
      lastWorkflowRun("front-archive.yml"),
    ]);
    const terms = raw?.terms ?? [];
    return {
      index: raw ? {
        updated: raw.updated ?? null, total: terms.length, terms: terms.slice(-MAX_TERMS),
        versions: Object.fromEntries(Object.entries(raw.versions ?? {}).map(([k, v]) => [k, { first_seen: v.first_seen }])),
      } : null,
      archive, map, runs: { map: mapRun, archive: archiveRun },
    };
  });

/** Vergleichsbild eines Termins (eigene Fronten über der DWD-Analyse) als Data-URL. */
export const getFrontCompareImage = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({
    password: z.string().min(1).max(200), term: z.string().regex(/^\d{10}$/), version: z.string().regex(/^[\w.+-]{1,40}$/),
    layer: z.enum(["compare", "reference"]),
  }).parse(d))
  .handler(async ({ data }): Promise<{ dataUrl: string | null }> => {
    const { assertAdmin } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    const { r2Object } = await import("@/lib/front-quality.server");
    const key = data.layer === "compare" ? `${PREFIX}/${data.term}/v/${data.version}/compare.png` : `${PREFIX}/${data.term}/v/${data.version}/debug/6-verworfen.png`;
    const res = await r2Object(key);
    if (!res) return { dataUrl: null };
    const { Buffer } = await import("node:buffer");
    return { dataUrl: `data:image/png;base64,${Buffer.from(await res.arrayBuffer()).toString("base64")}` };
  });
