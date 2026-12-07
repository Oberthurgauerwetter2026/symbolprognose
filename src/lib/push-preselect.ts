/**
 * Vorauswahl beim Abonnieren: die auf der Karte gewählte Gemeinde kommt zu den
 * bereits abonnierten hinzu, ersetzt sie aber nie.
 */
export function preselectRegions(
  saved: readonly string[],
  id: string | null | undefined,
  valid: readonly string[],
): { regionIds: string[]; added: boolean } {
  if (!id || !valid.includes(id) || saved.includes(id)) return { regionIds: [...saved], added: false };
  return { regionIds: [...saved, id], added: true };
}
