import { useEffect, useState } from "react";
import { IconClearNight, IconFogKind, IconMostlyClear, IconPartlyCloudy } from "@/components/weather-icons";
import { CurrentMoonPhase, MoonArtworkPreview, type MoonArtwork } from "./moon-artwork";
import { currentMoonLight } from "./moon-shape";

const VARIANTS: { variant: MoonArtwork; label: string }[] = [
  { variant: "previous", label: "Bisher" },
  { variant: "crescent", label: "A · Randlose Sichel · gewählt" },
  { variant: "star", label: "B · Sternchen & feine Krater" },
  { variant: "glow", label: "C · Sichel mit Lichtschein" },
];

function Samples() {
  return (
    <div className="flex min-w-0 flex-col items-center gap-3 py-4">
      <IconClearNight size={88} />
      <div className="flex items-center justify-center gap-1">
        <IconMostlyClear size={38} isDay={false} />
        <IconPartlyCloudy size={38} isDay={false} />
      </div>
      <div className="flex items-center justify-center gap-3">
        <IconClearNight size={24} /><IconPartlyCloudy size={24} isDay={false} />
      </div>
    </div>
  );
}

export function MoonVariants() {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => setNow(Date.now()), []);
  return (
    <section className="space-y-3" aria-label="Mondvarianten im Vergleich">
      <h2 className="text-lg font-semibold">Mond · Varianten</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {VARIANTS.map(({ variant, label }) => (
          <div key={label} className="min-w-0 space-y-2">
            <h3 className="text-sm font-semibold">{label}</h3>
            <MoonArtworkPreview variant={variant}>
              <div className="grid grid-cols-2 overflow-hidden rounded-md border border-border">
                <div className="weather-surface bg-background"><Samples /></div>
                <div className="weather-dark bg-background"><Samples /></div>
              </div>
            </MoonArtworkPreview>
          </div>
        ))}
      </div>
      <section aria-label="Aktuelle Mondphase und Phasenbeispiele" className="weather-dark space-y-4 rounded-md bg-background p-4 text-foreground">
        <h3 className="text-sm font-semibold">Ist-Zustand · Mondphase mit zartem Glow</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            { label: "Neumond · Da-Vinci-Glow", fraction: 0, waxing: true },
            { label: "Zunehmende Sichel", fraction: 0.15, waxing: true },
            { label: "Halbmond", fraction: 0.5, waxing: true },
            { label: "Vollmond", fraction: 1, waxing: true },
          ].map(({ label, ...light }) => <div key={label} className="text-center text-xs">
            <CurrentMoonPhase light={light}><IconClearNight size={88} /></CurrentMoonPhase>
            <div>{label}</div>
          </div>)}
        </div>
        {now !== null && <div aria-label="Mondphase jetzt" className="flex flex-wrap items-center gap-4 text-xs">
          <CurrentMoonPhase light={currentMoonLight(now)}>
            <IconClearNight size={88} /><IconPartlyCloudy size={64} isDay={false} /><IconFogKind size={64} kind="fog" isDay={false} />
          </CurrentMoonPhase>
          <span>Jetzt · {Math.round(currentMoonLight(now).fraction * 100)} % beleuchtet</span>
        </div>}
        <p className="text-xs text-muted-foreground">In der Symbolprognose bleibt A eine feste Sichel ohne Glow oder Phasenverlauf.</p>
      </section>
    </section>
  );
}
