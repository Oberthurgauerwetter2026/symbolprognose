/**
 * Testwarnungen: nur auf den Seiten der neuen Wetter-App sichtbar.
 * Bewusst eine Positivliste – jede Einbettung, jede interne Vorschau und jede ältere
 * Einzelseite bleibt ohne eigene Anpassung frei von Testwarnungen.
 */
export function showsTestWarnings(pathname: string): boolean {
  return pathname === "/" || pathname.startsWith("/karten/");
}
