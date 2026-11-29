import { createServerFn } from '@tanstack/react-start';
import { parseSunStations, type SunStation } from './current-conditions';

const BASE = 'https://data.geo.admin.ch';
const layer = (name: string) => `${BASE}/ch.meteoschweiz.messwerte-${name}-10min/ch.meteoschweiz.messwerte-${name}-10min_de.json`;

/** Aktuelle Sonnenscheindauer und Feuchte der MeteoSchweiz-Stationen in der Ostschweiz; ein Ausfall liefert eine leere Liste. */
export const getSunStations = createServerFn({ method: 'GET' }).handler(async (): Promise<SunStation[]> => {
  const read = async (name: string): Promise<unknown> => {
    try {
      const response = await fetch(layer(name), { signal: AbortSignal.timeout(6_000), headers: { accept: 'application/json' } });
      return response.ok ? await response.json() : null;
    } catch { return null; }
  };
  const [sunshine, humidity] = await Promise.all([read('sonnenscheindauer'), read('luftfeuchtigkeit')]);
  return parseSunStations(sunshine, humidity);
});
