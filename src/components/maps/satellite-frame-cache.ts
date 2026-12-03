/** Ein Zeitschritt darf erst sichtbar werden, wenn seine Kacheln geladen sind. */
export function satelliteFrameOpacity(active: boolean, loaded: boolean): number {
  return active && loaded ? 1 : 0;
}

/**
 * Auf dem Handy bleiben einmal geladene App-Zeitschritte montiert. Dadurch
 * überstehen sie auch ein schnelles Hin- und Herziehen über das normale
 * Lade-Fenster hinaus; bestehende Einbettungen behalten ihre Speicherbremse.
 */
export function shouldRetainSatelliteFrame(
  inWindow: boolean,
  everLoaded: boolean,
  retainLoaded: boolean,
): boolean {
  return inWindow || (retainLoaded && everLoaded);
}
