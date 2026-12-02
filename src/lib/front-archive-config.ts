import { z } from 'zod';

/**
 * Aufbewahrung des Frontenarchivs: Einstellungen der Redaktion (site_content `fronten_archiv`)
 * und der Speicherbericht, den die tägliche Bereinigung schreibt
 * (pressure-map-generator/front_retention.py; dort gelten dieselben Grenzen noch einmal).
 */
export const ARCHIVE_CONFIG_KEY = 'fronten_archiv';
/** Die laufende 30-Tage-Prüfung plus Reserve: kürzer lässt sich nichts einstellen. */
export const MIN_DAYS = 35;
export const DEFAULT_ARCHIVE_CONFIG = {
  days: { model: 60, debug: 60, reference: 90, geojson: 365 },
  budget_gb: 3,
  protected_gb: 0.5,
  protected_regimes: [] as number[],
};
export type ArchiveConfig = typeof DEFAULT_ARCHIVE_CONFIG;
export type StorageCategory = 'model' | 'debug' | 'reference' | 'geojson' | 'stats';
export const CATEGORY_LABEL: Record<StorageCategory, string> = {
  model: 'Modellfelder', debug: 'Kontroll- und Vergleichsbilder', reference: 'DWD-Referenzkarten', geojson: 'Fronten (GeoJSON)', stats: 'Kennzahlen',
};

export const archiveConfigSchema = z.object({
  days: z.object({
    model: z.number().int().min(MIN_DAYS).max(3650), debug: z.number().int().min(MIN_DAYS).max(3650),
    reference: z.number().int().min(MIN_DAYS).max(3650), geojson: z.number().int().min(90).max(3650),
  }),
  budget_gb: z.number().min(0.5).max(50),
  protected_gb: z.number().min(0).max(50),
  protected_regimes: z.array(z.number().int().positive()).max(200),
}).refine((c) => c.protected_gb <= c.budget_gb, { message: 'Der Schutz darf das Gesamtlimit nicht übersteigen.' });

/** Gespeicherte Einstellungen; Unbrauchbares fällt auf die Vorgabe zurück. */
export function storedArchiveConfig(raw: unknown): ArchiveConfig {
  const parsed = archiveConfigSchema.safeParse(raw);
  if (!parsed.success) return { ...DEFAULT_ARCHIVE_CONFIG, days: { ...DEFAULT_ARCHIVE_CONFIG.days }, protected_regimes: [] };
  return { ...parsed.data, protected_regimes: [...new Set(parsed.data.protected_regimes)].sort((a, b) => a - b) };
}

export function toggleProtected(config: ArchiveConfig, regime: number): ArchiveConfig {
  const has = config.protected_regimes.includes(regime);
  return { ...config, protected_regimes: has ? config.protected_regimes.filter((r) => r !== regime) : [...config.protected_regimes, regime].sort((a, b) => a - b) };
}

export interface StorageReport {
  generated_at: string; total_bytes: number; budget_bytes: number; level: 'ok' | 'warn80' | 'warn90' | 'over';
  by_category: Record<StorageCategory, { files: number; bytes: number }>;
  history: { day: string; bytes: number }[];
  growth_bytes_per_month: number | null; cost_usd_per_month: number | null; bucket_bytes?: number;
  tariff: { usd_per_gb_month: number; free_gb: number; source: string };
  config: ArchiveConfig; protected_terms: string[];
  /** «reduced»: Limit erreicht und nichts Entbehrliches mehr vorhanden; neue Termine nur mit Fronten und Kennzahlen. */
  archiving?: { mode: 'full' | 'reduced'; since?: string | null };
  /** Selbsttest der Löschfunktion mit eigenen Testdateien (läuft, wenn sich der Bereinigungscode ändert). */
  selftest?: { at: string; ok: boolean; checks: { name: string; ok: boolean }[] };
  last_cleanup: { at: string; daily: boolean; settings_read: boolean; forced: boolean; lapsed_protection: string[]; deleted: Record<string, { files: number; bytes: number }> } | null;
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(0, Math.round(bytes / 1024))} KB`;
}

/** Nächste tägliche Bereinigung: 03:50 UTC (Zeitplan in .github/workflows/front-archive.yml). */
export function nextCleanup(now: Date): Date {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 3, 50));
  if (next.getTime() <= now.getTime()) next.setUTCDate(next.getUTCDate() + 1);
  return next;
}

/** Warnstufe der Auslastung: ab 80 % und ab 90 % des Limits, darüber «überschritten». */
export function usageLevel(total: number, budget: number): StorageReport['level'] {
  const share = budget > 0 ? total / budget : 0;
  return share > 1 ? 'over' : share >= 0.9 ? 'warn90' : share >= 0.8 ? 'warn80' : 'ok';
}

/** Erwarteter Dauerzustand in Bytes, wenn pro Tag vier Termine der gemessenen mittleren Grösse dazukommen. */
export function steadyState(report: StorageReport, terms: number, config: ArchiveConfig): number | null {
  if (terms < 1) return null;
  const perTerm = (c: StorageCategory) => report.by_category[c].bytes / terms;
  return Math.round(4 * (perTerm('model') * config.days.model + perTerm('debug') * config.days.debug + perTerm('reference') * config.days.reference + perTerm('geojson') * config.days.geojson) + report.by_category.stats.bytes);
}
