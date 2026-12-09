import { useEffect, useState } from "react";
import type { FluidStats } from "./radar-fluid-layer";

/**
 * Messwerte der Hybrid-Testvariante auf genau diesem Gerät (Speicher,
 * Bildrate, Ladezeit). Reine Anzeige im Zahnrad-Menü; liest einmal je Sekunde.
 */
export function FluidStatsLine({ read }: { read: { current: (() => FluidStats) | null } }) {
  const [s, setS] = useState<FluidStats | null>(null);
  useEffect(() => {
    const tick = () => setS(read.current ? read.current() : null);
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [read]);
  if (!s) return null;
  return (
    <p className="mt-1.5 text-[11px] leading-snug text-neutral-600" data-testid="fluid-stats">
      Messwerte dieses Geräts: {s.textures} von {s.total} Bildern im Grafikspeicher ({s.megabytes.toLocaleString("de-CH")} MB,
      Spitze {s.peak}) · {s.fps > 0 ? `${s.fps} Bilder/s, ${s.slow} lange` : "Bildrate: Film abspielen"} · Laden Ø {s.loadMs} ms
      {s.firstMs !== null ? ` · erstes Bild nach ${(s.firstMs / 1000).toLocaleString("de-CH", { maximumFractionDigits: 1 })} s` : ""} ·
      Wartepausen {s.waits}
    </p>
  );
}
