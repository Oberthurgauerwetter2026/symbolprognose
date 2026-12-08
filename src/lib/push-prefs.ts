/**
 * Persönliche Einstellungen eines Warn-Abos: Mindeststufe und Gefahren.
 * Rein und getestet; Browser und Server teilen dieselben Regeln.
 */
import { HAZARDS, type HazardId, type WarnLevel } from "@/lib/warnings-config";

export const HAZARD_IDS: HazardId[] = HAZARDS.map((h) => h.id);
/** Vorauswahl der Startseiten-Kachel für neue Abos. */
export const DEFAULT_MIN_LEVEL: WarnLevel = 2;
/** Abos ohne Angabe (ältere, Warnkarte) erhalten wie bisher jede Stufe. */
export const LEGACY_MIN_LEVEL: WarnLevel = 1;

export type SubscriptionStatus = 'loading' | 'unknown' | 'off' | 'active' | 'broken';

/** Gemeinde-Einstieg nur ohne bestätigtes aktives Geräte-Abo; ungeprüfte Abos nicht bewerben. */
export function showSubscriptionEntry(status: SubscriptionStatus): boolean {
  return status === 'off' || status === 'broken';
}

export function toMinLevel(value: unknown): WarnLevel {
  return value === 2 || value === 3 ? value : LEGACY_MIN_LEVEL;
}

/** Gültige Gefahren ohne Doppelte; `null` heisst alle (auch künftige). */
export function normalizeHazards(list: readonly unknown[] | null | undefined): HazardId[] | null {
  if (!list) return null;
  const chosen = HAZARD_IDS.filter((id) => list.includes(id));
  return chosen.length === HAZARD_IDS.length ? null : chosen;
}

/** Nur ausdrücklich mitgegebene Einstellungen ändern ein Abo; Ungültiges wird abgelehnt. */
export function subscriptionPrefs(minLevel: unknown, hazards: unknown): { min_level?: WarnLevel; hazards?: HazardId[] | null } {
  const out: { min_level?: WarnLevel; hazards?: HazardId[] | null } = {};
  if (minLevel !== undefined) {
    if (minLevel !== 1 && minLevel !== 2 && minLevel !== 3) throw new Error("Ungültige Warnstufe");
    out.min_level = minLevel;
  }
  if (hazards !== undefined) {
    if (hazards !== null && !Array.isArray(hazards)) throw new Error("Ungültige Gefahren");
    const chosen = normalizeHazards(hazards as unknown[] | null);
    if (chosen && chosen.length === 0) throw new Error("Mindestens eine Gefahr wählen");
    out.hazards = chosen;
  }
  return out;
}

/** Entscheidet, ob ein Abo eine Warnung erhält: Stufe ab Mindeststufe und Gefahr gewählt. */
export function wantsWarning(
  sub: { min_level?: number | null; hazards?: readonly string[] | null },
  warning: { level: number; hazard: string },
): boolean {
  if (warning.level < toMinLevel(sub.min_level)) return false;
  return !sub.hazards || sub.hazards.includes(warning.hazard);
}

export function hazardsLabel(hazards: readonly HazardId[] | null): string {
  if (!hazards || hazards.length === HAZARD_IDS.length) return "Alle Gefahren";
  if (hazards.length === 0) return "Keine Gefahr gewählt";
  const names = HAZARDS.filter((h) => hazards.includes(h.id)).map((h) => h.label);
  return names.length <= 2 ? names.join(", ") : `${names.length} Gefahren`;
}

export function regionsLabel(names: readonly string[]): string {
  if (names.length === 0) return "Gemeinde wählen";
  if (names.length <= 2) return names.join(", ");
  return `${names[0]} +${names.length - 1}`;
}

/** Statuszeile: «Amriswil · Ab Stufe 2 · Alle Gefahren». */
export function prefsSummary(names: readonly string[], minLevel: WarnLevel, hazards: readonly HazardId[] | null): string {
  return `${regionsLabel(names)} · Ab Stufe ${minLevel} · ${hazardsLabel(hazards)}`;
}
