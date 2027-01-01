import { useEffect, useRef, useState } from "react";
import { useMap } from "react-leaflet";
import L from "leaflet";
import type { SatelliteFrame } from "@/lib/satellite.functions";
import {
  satelliteImageVariant,
  satelliteLoadOrder,
  type SatelliteImageBounds,
  type SatelliteVariant,
} from "@/lib/satellite-cache";
import { satelliteFrameOpacity } from "./satellite-frame-cache";

/** Gleichzeitige Bildanfragen, sobald das erste Bild steht. */
const PARALLEL = 4;

interface Entry {
  layer: L.ImageOverlay;
  state: "loading" | "ready" | "failed";
  retried: boolean;
}

/**
 * Vorgeladene Satellitenbilder: zuerst der sichtbare Zeitschritt, dann der Rest.
 * Geladene Bilder bleiben montiert, beim Hin- und Herziehen lädt nichts erneut.
 */
export function SatelliteImageStack({
  frames,
  imageBounds,
  activeIndex,
  onProgress,
  onBroken,
  mountedLoadedRef,
}: {
  frames: SatelliteFrame[];
  imageBounds: SatelliteImageBounds;
  activeIndex: number;
  onProgress: (loadedIndices: number[]) => void;
  /** Kein einziges Bild ladbar ⇒ Karte wechselt auf Live-Kacheln. */
  onBroken: () => void;
  mountedLoadedRef: React.MutableRefObject<Set<number>>;
}) {
  const map = useMap();
  const [variant, setVariant] = useState<SatelliteVariant | null>(null);
  const entries = useRef(new Map<string, Entry>());
  const live = useRef({ urls: [] as string[], active: 0, onProgress, onBroken });
  live.current.onProgress = onProgress;
  live.current.onBroken = onBroken;
  live.current.active = activeIndex;
  const sync = useRef<() => void>(() => {});
  const show = useRef<() => void>(() => {});
  const timers = useRef(new Set<number>());

  // Ausschnitt wählen; nur auf die grosse Fassung hochstufen, nie zurück.
  useEffect(() => {
    const choose = () => {
      const b = map.getBounds();
      const next = satelliteImageVariant([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], imageBounds.compact);
      setVariant((current) => (current === "wide" ? current : next));
    };
    choose();
    map.on("moveend", choose);
    map.on("resize", choose);
    return () => {
      map.off("moveend", choose);
      map.off("resize", choose);
    };
  }, [map, imageBounds.compact]);

  useEffect(() => {
    const store = entries.current;
    const pending = timers.current;
    return () => {
      pending.forEach((t) => window.clearTimeout(t));
      pending.clear();
      // Erst entfernen (löst Leaflets Karten-Listener), dann eigene Listener lösen.
      store.forEach((entry) => {
        entry.layer.remove();
        entry.layer.off();
      });
      store.clear();
    };
  }, [map]);

  const urlKey = variant ? frames.map((f) => f.images?.[variant] ?? "").join("|") : "";

  useEffect(() => {
    if (!variant) return;
    const urls = urlKey.split("|");
    live.current.urls = urls;
    const [west, south, east, north] = imageBounds[variant];
    const bounds = L.latLngBounds([south, west], [north, east]);
    const store = entries.current;

    show.current = () => {
      const target = store.get(live.current.urls[live.current.active] ?? "");
      // Noch nicht geladen ⇒ bisheriges Bild stehen lassen.
      if (!target || target.state !== "ready") return;
      store.forEach((entry) => entry.layer.setOpacity(satelliteFrameOpacity(entry === target, entry.state === "ready")));
    };

    const report = () => {
      const ready = live.current.urls.flatMap((url, i) => (store.get(url)?.state === "ready" ? [i] : []));
      mountedLoadedRef.current = new Set(ready);
      live.current.onProgress(ready);
    };

    const mount = (url: string, retried: boolean) => {
      const layer = L.imageOverlay(url, bounds, { opacity: 0, pane: "tilePane", interactive: false });
      const entry: Entry = { layer, state: "loading", retried };
      store.set(url, entry);
      layer.on("load", () => {
        const done = () => {
          if (store.get(url) !== entry) return;
          entry.state = "ready";
          report();
          show.current();
          sync.current();
        };
        // Vorab dekodieren, damit der erste Bildwechsel nicht ruckelt.
        const image = layer.getElement();
        if (image?.decode) image.decode().then(done, done);
        else done();
      });
      layer.on("error", () => {
        if (store.get(url) !== entry) return;
        entry.state = "failed";
        if (!entry.retried) {
          const t = window.setTimeout(() => {
            timers.current.delete(t);
            if (store.get(url) !== entry) return;
            layer.remove();
            layer.off();
            mount(url, true);
          }, 1500);
          timers.current.add(t);
        } else if (live.current.urls.every((u) => store.get(u)?.state === "failed")) {
          live.current.onBroken();
          return;
        }
        sync.current();
      });
      layer.addTo(map);
    };

    sync.current = () => {
      const list = live.current.urls;
      const values = [...store.values()];
      const limit = values.some((e) => e.state === "ready") ? PARALLEL : 1;
      let loading = values.filter((e) => e.state === "loading").length;
      for (const i of satelliteLoadOrder(list.length, live.current.active)) {
        if (loading >= limit) break;
        const url = list[i];
        if (!url || store.has(url)) continue;
        mount(url, false);
        loading += 1;
      }
    };

    // Herausgefallene Zeitschritte freigeben, neue anhängen.
    store.forEach((entry, url) => {
      if (urls.includes(url)) return;
      entry.layer.remove();
      entry.layer.off();
      store.delete(url);
    });
    report();
    sync.current();
    show.current();
  }, [map, variant, urlKey, imageBounds, mountedLoadedRef]);

  useEffect(() => {
    sync.current();
    show.current();
  }, [activeIndex]);

  return null;
}
