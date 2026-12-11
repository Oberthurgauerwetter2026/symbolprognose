/**
 * Freigabe des Reiters «Rekorde» unter Messwerte. Solange kein Datum gesetzt ist, sehen ihn nur
 * Geräte mit gespeichertem Redaktions-Login. Mit Datum (ISO) ist er ab dann öffentlich und trägt
 * für RECORDS_NEW_DAYS Tage das Zeichen «Neu», das danach von selbst verschwindet.
 */
export const RECORDS_RELEASE: string | null = null;
export const RECORDS_NEW_DAYS = 30;

export function recordsPublic(now: number, release: string | null = RECORDS_RELEASE): boolean {
  if (!release) return false;
  const start = Date.parse(release);
  return Number.isFinite(start) && now >= start;
}

export function recordsNew(now: number, release: string | null = RECORDS_RELEASE, days: number = RECORDS_NEW_DAYS): boolean {
  return recordsPublic(now, release) && now < Date.parse(release ?? '') + days * 86_400_000;
}
