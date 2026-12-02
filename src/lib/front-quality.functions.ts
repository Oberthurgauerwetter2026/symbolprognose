import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { TermRow } from "@/lib/front-quality";
import type { WorkflowRun } from "@/lib/front-quality.server";
import { ARCHIVE_CONFIG_KEY, archiveConfigSchema, storedArchiveConfig, type ArchiveConfig, type StorageReport } from "@/lib/front-archive-config";

const PREFIX = "fronts-archive";
const MAX_TERMS = 480; // 120 Tage zu vier Analysen

export interface ArchiveStatus {
  generated_at: string; version: string; processed: string[]; errors: string[]; archived?: number; pending?: string[];
  charts: { ok: boolean; listed: number; newest: string | null };
  icon: { ok: boolean | null; detail: { run: string; step: number } | string | null };
}
export interface MapStatus {
  generatedAt: string; valid: string; pressureSource: string;
  /** Alle Ebenen aus einem DWD-Lauf? Sonst kamen Isobaren und Niederschlag ersatzweise von Open-Meteo. */
  consistent?: boolean; run?: string | null; stepH?: number | null;
  precipWindow?: { from: string | null; to: string | null; hours: number } | string;
  fronts: { ok: boolean; version?: string | null; run?: string | null; stepH?: number | null; count?: number; types?: Record<string, number>; temporal?: string[]; error?: string };
}
export interface FrontQualityData {
  index: { updated: string | null; versions: Record<string, { first_seen: string }>; terms: TermRow[]; total: number } | null;
  archive: ArchiveStatus | null;
  map: MapStatus | null;
  runs: { map: WorkflowRun | null; archive: WorkflowRun | null };
  storage: StorageReport | null;
  config: ArchiveConfig;
}

/** Frontenarchiv, Kartenlauf und DWD-Versorgung für das interne Qualitätsdashboard. */
export const getFrontQuality = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ password: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }): Promise<FrontQualityData> => {
    const { assertAdmin } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    const { r2Json, lastWorkflowRun } = await import("@/lib/front-quality.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [raw, archive, map, mapRun, archiveRun, storage, stored] = await Promise.all([
      r2Json<{ updated?: string; versions?: Record<string, { first_seen: string; parameters?: unknown }>; terms?: TermRow[] }>(`${PREFIX}/index.json`),
      r2Json<ArchiveStatus>(`${PREFIX}/status.json`),
      r2Json<MapStatus>("maps/europe-pressure-status.json"),
      lastWorkflowRun("pressure-map.yml"),
      lastWorkflowRun("front-archive.yml"),
      r2Json<StorageReport>(`${PREFIX}/storage.json`),
      supabaseAdmin.from("site_content").select("content").eq("key", ARCHIVE_CONFIG_KEY).maybeSingle(),
    ]);
    const terms = raw?.terms ?? [];
    return {
      index: raw ? {
        updated: raw.updated ?? null, total: terms.length, terms: terms.slice(-MAX_TERMS),
        versions: Object.fromEntries(Object.entries(raw.versions ?? {}).map(([k, v]) => [k, { first_seen: v.first_seen }])),
      } : null,
      archive, map, runs: { map: mapRun, archive: archiveRun },
      storage, config: storedArchiveConfig(stored.data?.content),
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

/** Aufbewahrungsfristen, Speicherlimit und geschützte Wetterlagen speichern; wirkt bei der nächsten Bereinigung. */
export const saveFrontArchiveConfig = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ password: z.string().min(1).max(200), config: archiveConfigSchema }).parse(d))
  .handler(async ({ data }): Promise<{ config: ArchiveConfig }> => {
    const { assertAdmin } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const config = storedArchiveConfig(data.config);
    const { error } = await supabaseAdmin.from("site_content").upsert({ key: ARCHIVE_CONFIG_KEY, content: config, updated_at: new Date().toISOString() });
    if (error) throw new Error("Die Einstellungen konnten nicht gespeichert werden.");
    return { config };
  });

/** Speicherbereinigung jetzt starten (läuft im Archivlauf, Ergebnis nach einigen Minuten im Dashboard). */
export const runFrontArchiveCleanup = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ password: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }): Promise<{ ok: boolean; error?: string }> => {
    const { assertAdmin } = await import("@/lib/warnings.server");
    assertAdmin(data.password);
    const { dispatchArchiveCleanup } = await import("@/lib/front-quality.server");
    return dispatchArchiveCleanup();
  });
