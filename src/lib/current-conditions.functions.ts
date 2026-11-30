import { createServerFn } from '@tanstack/react-start';
import { parseSunStations, type SunStation } from './current-conditions';
import { parseLayerStations } from './dry-layer';
import { loadOwnColumn, type LayerColumn } from './layer-stations.server';

const BASE = 'https://data.geo.admin.ch';
const layer = (name: string) => `${BASE}/ch.meteoschweiz.messwerte-${name}-10min/ch.meteoschweiz.messwerte-${name}-10min_de.json`;

const read = async (name: string): Promise<unknown> => {
  try {
    const response = await fetch(layer(name), { signal: AbortSignal.timeout(6_000), headers: { accept: 'application/json' } });
    return response.ok ? await response.json() : null;
  } catch { return null; }
};

/** Sonnenscheindauer, Globalstrahlung und Feuchte; jede Messquelle darf unabhängig ausfallen. */
export const getSunStations = createServerFn({ method: 'GET' }).handler(async (): Promise<SunStation[]> => {
  const [sunshine, humidity, radiation] = await Promise.all([read('sonnenscheindauer'), read('luftfeuchtigkeit'), read('globalstrahlung')]);
  return parseSunStations(sunshine, humidity, radiation);
});

/** Feuchte, Temperatur, Regen und Frost-Vorgeschichte der eigenen und der MeteoSchweiz-Stationen auf allen Höhen; ein Ausfall liefert leere Angaben. */
export const getLayerStations = createServerFn({ method: 'GET' }).handler(async (): Promise<LayerColumn> => {
  const [humidity, rain, temperature, own] = await Promise.all([read('luftfeuchtigkeit'), read('niederschlag'), read('lufttemperatur'), loadOwnColumn(Date.now())]);
  const stations = parseLayerStations(humidity, rain, temperature).map(s => ({ ...s, frostHours: own.frost.get(s.id) ?? null }));
  return { stations: [...stations, ...own.stations], soil: own.soil };
});
