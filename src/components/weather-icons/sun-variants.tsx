import { IconClear, IconMostlyClear, IconPartlyCloudy, IconSunShower } from "@/components/weather-icons";
import { SunArtworkPreview, type SunArtwork } from "./sun-artwork";

const VARIANTS: { variant: SunArtwork | null; label: string }[] = [
  { variant: "previous", label: "Bisher" },
  { variant: "needle", label: "A · Filigrane Nadelstrahlen" },
  { variant: "halo", label: "B · Lichtring" },
  { variant: "brilliance", label: "C · Brillanz-Strahlen · Gewählt" },
];

function Samples() {
  return (
    <div className="flex min-w-0 flex-col items-center gap-3 py-4">
      <IconClear size={88} />
      <div className="flex items-center justify-center gap-1">
        <IconMostlyClear size={38} />
        <IconPartlyCloudy size={38} />
        <IconSunShower size={38} />
      </div>
      <div className="flex items-center justify-center gap-3">
        <IconClear size={24} /><IconPartlyCloudy size={24} />
      </div>
    </div>
  );
}

export function SunVariants() {
  return (
    <section className="space-y-3" aria-label="Sonnenvarianten im Vergleich">
      <h2 className="text-lg font-semibold">Sonne · Varianten</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {VARIANTS.map(({ variant, label }) => {
          const samples = (
            <div className="grid grid-cols-2 overflow-hidden rounded-md border border-border">
              <div className="weather-surface bg-background"><Samples /></div>
              <div className="weather-dark bg-background"><Samples /></div>
            </div>
          );
          return (
            <div key={label} className="min-w-0 space-y-2">
              <h3 className="text-sm font-semibold">{label}</h3>
              {variant ? <SunArtworkPreview variant={variant}>{samples}</SunArtworkPreview> : samples}
            </div>
          );
        })}
      </div>
    </section>
  );
}