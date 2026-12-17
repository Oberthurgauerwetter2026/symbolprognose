/** Explicit shared links keep their selection; a new sums view starts with temperature. */
export function initialSumMetric(metric?: 'temperature' | 'rain' | 'wind') {
  return metric ?? 'temperature';
}

type NamedStation = { id: string; name: string };

/** Readable station addresses; internal measurement ids stay unchanged. */
export function stationLinkName(name: string): string {
  return name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** Old saved ids and new place names both select the same station. */
export function stationFromLink(stations: readonly NamedStation[], value?: string): string | undefined {
  if (!value) return undefined;
  return stations.find(station => station.id === value || stationLinkName(station.name) === value)?.id;
}

export function stationLinkValue(stations: readonly NamedStation[], id: string): string {
  const station = stations.find(station => station.id === id);
  return station ? stationLinkName(station.name) : id;
}