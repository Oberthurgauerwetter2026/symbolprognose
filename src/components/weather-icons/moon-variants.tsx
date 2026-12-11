import { IconClearNight, IconMostlyClear, IconPartlyCloudy } from "@/components/weather-icons";
import { MoonArtworkPreview, type MoonArtwork } from "./moon-artwork";

const VARIANTS: { variant: MoonArtwork; label: string }[] = [
  { variant: "previous", label: "Bisher" },
  { variant: "crescent", label: "A · Brillanz-Sichel" },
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
    </section>
  );
}
