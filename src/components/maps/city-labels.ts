import { OBERTHURGAU_PLACES } from "@/data/oberthurgau-places";
import { REFERENCE_CITIES, REFERENCE_PEAKS } from "@/data/reference-cities";
import { SURROUNDING_MAP_PLACES } from "@/data/surrounding-map-places";
import {
  cityLabelWidth,
  declutterLabels,
  peakLabelWidth,
  PEAK_ANCHOR_X,
  PEAK_ANCHOR_Y,
  type DeclutterCandidate,
} from "./label-declutter";

export type Tier = "large" | "medium" | "local";

export type Label = {
  name: string;
  lat: number;
  lon: number;
  tier: Tier;
  kind: "city" | "peak";
  elev?: number;
  /** Versatz des Namens in CSS-Pixeln (nur Gipfel). */
  dx?: number;
  dy?: number;
};

/**
 * Orts-Label für einen gegebenen Zoom: Referenzstädte, Gipfel, die Orte des
 * Oberthurgaus und — ab Zoom 10.5 — die Orte im weiteren Umkreis bis 20 km.
 *
 * Die Reihenfolge der Eingabe ist die Reihenfolge der Ausgabe; die Priorität
 * entscheidet, wer weicht: grosse Städte zuerst, dann mittlere Städte, dann
 * Gipfel, dann die eigenen Orte, zuletzt der Umkreis.
 */
export function buildCityLabels(z: number): Label[] {
  const seen = new Set<string>();
  const out: DeclutterCandidate<Label>[] = [];

  const add = (
    name: string,
    lat: number,
    lon: number,
    tier: Tier,
    kind: Label["kind"],
    priority: number,
    width: number,
    elev?: number,
    dx?: number,
    dy?: number,
  ) => {
    if (seen.has(name)) return;
    seen.add(name);
    out.push({
      item: { name, lat, lon, tier, kind, elev, dx, dy },
      lat,
      lon,
      width,
      priority,
      anchorX: kind === "peak" ? PEAK_ANCHOR_X + (dx ?? 0) : undefined,
      anchorY: kind === "peak" ? PEAK_ANCHOR_Y + (dy ?? 0) : undefined,
    });
  };

  for (const c of REFERENCE_CITIES) {
    if (z >= c.minZoom) {
      add(
        c.name,
        c.lat,
        c.lon,
        c.tier,
        "city",
        c.tier === "large" ? 0 : 1,
        cityLabelWidth(c.name, c.tier),
      );
    }
  }

  for (const p of REFERENCE_PEAKS) {
    if (z >= p.minZoom) {
      add(
        p.name,
        p.lat,
        p.lon,
        "local",
        "peak",
        2,
        peakLabelWidth(p.name, p.elev),
        p.elev,
        p.labelDx,
        p.labelDy,
      );
    }
  }

  for (const p of OBERTHURGAU_PLACES) {
    if (z >= (p.minZoom ?? 10.5)) {
      add(
        p.name,
        p.lat,
        p.lon,
        "local",
        "city",
        3,
        cityLabelWidth(p.name, "local"),
      );
    }
  }

  // Orte im weiteren Umkreis: erscheinen beim Hineinzoomen und weichen allen anderen.
  for (const p of SURROUNDING_MAP_PLACES) {
    if (z >= (p.minZoom ?? 10.5)) {
      add(
        p.name,
        p.lat,
        p.lon,
        "local",
        "city",
        4,
        cityLabelWidth(p.name, "local"),
      );
    }
  }

  return declutterLabels(out, z);
}
