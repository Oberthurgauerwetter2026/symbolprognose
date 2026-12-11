import { createFileRoute } from "@tanstack/react-router";
import {
  WeatherIcon,
  PreviousPrecipArtwork,
  IconClear,
  IconClearNight,
  IconMostlyClear,
  IconPartlyCloudy,
  IconCloudy,
  IconFog,
  IconFogKind,
  IconDrizzle,
  IconRain,
  IconSnow,
  IconSleet,
  IconThunderstorm,
  IconSunShower,
  IconSunThunder,
  IconSunSnowThunder,
  IconSnowThunder,
} from "@/components/weather-icons";
import { MCH_CODE_COUNT, mchText as mchLabel } from "@/lib/mch-codes";
import { FOG_LABELS } from "@/lib/fog-engine";
import type { ReactNode } from "react";
import { RadarDropVariants } from "@/components/weather-icons/radar-drop-variants";
import { SunVariants } from "@/components/weather-icons/sun-variants";
import { MoonVariants } from "@/components/weather-icons/moon-variants";

export const Route = createFileRoute("/intern/icons")({
  staticData: { sitemap: false },
  ssr: false,
  component: IconsPage,
  head: () => ({
    meta: [
      { name: "description", content: "Wetterzeichen für die Produkte von Oberthurgauer Wetter." },
      { property: "og:title", content: "Intern · Icon-Katalog · Oberthurgauer Wetter" },
      { property: "og:description", content: "Wetterzeichen für die Produkte von Oberthurgauer Wetter." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { title: "Intern · Icon-Katalog · Oberthurgauer Wetter" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});

function Tile({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-card p-4">
      <div className="flex w-full items-end justify-around gap-3">
        <div className="weather-surface rounded-md bg-background p-3 shadow-sm">{children}</div>
        <div className="weather-dark rounded-md bg-background p-3 shadow-sm">{children}</div>
      </div>
      <div className="text-center">
        <div className="font-mono text-xs font-semibold text-foreground">{label}</div>
        {hint ? <div className="mt-0.5 text-[11px] text-muted-foreground">{hint}</div> : null}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5">
        {children}
      </div>
    </section>
  );
}

const SIZE = 72;

function IconsPage() {
  return (
    <div className="mx-auto max-w-7xl space-y-8 p-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">Wetter-Icon-Katalog</h1>
        <p className="text-sm text-muted-foreground">
          Alle Symbole, die <code className="font-mono">WeatherIcon</code> ausspielen kann — jeweils
          auf hellem und dunklem Hintergrund.
        </p>
      </header>

      <SunVariants />

      <MoonVariants />

      <section className="space-y-3" aria-label="Niederschlagszeichen im Vergleich">
        <h2 className="text-lg font-semibold">Tropfen & Schneekristalle</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Bisher</h3>
            <PreviousPrecipArtwork>
              <Tile label="Regen · Schnee · Schneeregen">
                <div className="flex flex-wrap justify-center"><IconRain size={56} /><IconSnow size={56} /><IconSleet size={56} /></div>
              </Tile>
            </PreviousPrecipArtwork>
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-semibold">Feiner · schwebende Flockenmischung</h3>
            <Tile label="Regen · Schnee · Schneeregen">
              <div className="flex flex-wrap justify-center"><IconRain size={56} /><IconSnow size={56} /><IconSleet size={56} /></div>
            </Tile>
          </div>
        </div>
      </section>

      <RadarDropVariants />

      <Section title="Klar / wenig Wolken">
        <Tile label="IconClear" hint="WMO 0 · Tag">
          <IconClear size={SIZE} />
        </Tile>
        <Tile label="IconClearNight" hint="WMO 0 · Nacht">
          <IconClearNight size={SIZE} />
        </Tile>
        <Tile label="IconMostlyClear" hint="WMO 1 · Tag">
          <IconMostlyClear size={SIZE} isDay />
        </Tile>
        <Tile label="IconMostlyClear" hint="WMO 1 · Nacht">
          <IconMostlyClear size={SIZE} isDay={false} />
        </Tile>
        <Tile label="IconPartlyCloudy" hint="WMO 2 · Tag">
          <IconPartlyCloudy size={SIZE} isDay />
        </Tile>
        <Tile label="IconPartlyCloudy" hint="WMO 2 · Nacht">
          <IconPartlyCloudy size={SIZE} isDay={false} />
        </Tile>
      </Section>

      <Section title="Bewölkt / Nebel">
        <Tile label="IconCloudy" hint="WMO 3">
          <IconCloudy size={SIZE} />
        </Tile>
        <Tile label="IconFog" hint="bisheriges Nebelsymbol">
          <IconFog size={SIZE} />
        </Tile>
        {(["fog", "stratus", "freezing-fog", "fog-patches", "fog-sun"] as const).flatMap((kind) => [true, false].map((day) => (
          <Tile key={`${kind}-${day}`} label={`IconFogKind ${kind}`} hint={`${FOG_LABELS[kind]} · ${day ? "Tag" : "Nacht"}`}>
            <IconFogKind kind={kind} isDay={day} size={SIZE} />
          </Tile>
        )))}
      </Section>

      <Section title="Niederschlag">
        <Tile label="IconDrizzle" hint="WMO 51–57, 80/81 stündl.">
          <IconDrizzle size={SIZE} />
        </Tile>
        <Tile label="IconRain" hint="WMO 61–67, 82 stündl.">
          <IconRain size={SIZE} />
        </Tile>
        <Tile label="IconSunShower" hint="Sonnenschauer">
          <IconSunShower size={SIZE} />
        </Tile>
        <Tile label="IconThunderstorm" hint="WMO 95–99">
          <IconThunderstorm size={SIZE} />
        </Tile>
        <Tile label="IconSunThunder" hint="lokales Gewitter · int. 2">
          <IconSunThunder size={SIZE} intensity={2} />
        </Tile>
        <Tile label="IconSunThunder" hint="int. 3">
          <IconSunThunder size={SIZE} intensity={3} />
        </Tile>
        <Tile label="IconSunThunder" hint="int. 4">
          <IconSunThunder size={SIZE} intensity={4} />
        </Tile>
      </Section>

      <Section title="Winter / Schnee">
        <Tile label="IconSnow" hint="WMO 71–77, 85, 86">
          <IconSnow size={SIZE} />
        </Tile>
        <Tile label="IconSleet" hint="Schneeregen · MCH 17–23">
          <IconSleet size={SIZE} />
        </Tile>
        <Tile label="IconSnowThunder" hint="Wintergewitter">
          <IconSnowThunder size={SIZE} />
        </Tile>
        <Tile label="IconSunSnowThunder" hint="Schnee-Schauer-Gewitter · int. 2">
          <IconSunSnowThunder size={SIZE} intensity={2} />
        </Tile>
        <Tile label="IconSunSnowThunder" hint="int. 3">
          <IconSunSnowThunder size={SIZE} intensity={3} />
        </Tile>
        <Tile label="IconSunSnowThunder" hint="int. 4">
          <IconSunSnowThunder size={SIZE} intensity={4} />
        </Tile>
      </Section>

      <Section title="Dispatcher-Beispiele (WeatherIcon)">
        <Tile label="code=2, low=80%" hint="→ Cloudy via Stockwerke">
          <WeatherIcon code={2} size={SIZE} cloudLow={80} cloudMid={20} cloudHigh={10} />
        </Tile>
        <Tile label="code=2, high=60%" hint="→ MostlyClear (Cirrus)">
          <WeatherIcon code={2} size={SIZE} cloudLow={10} cloudMid={15} cloudHigh={60} />
        </Tile>
        <Tile label="code=3, sun=0.7" hint="→ MostlyClear (Sonnen-Korrektiv)">
          <WeatherIcon code={3} size={SIZE} sunshineRatio={0.7} scope="daily" />
        </Tile>
        <Tile label="code=61, sun=0.4" hint="→ SunShower stündlich">
          <WeatherIcon code={61} size={SIZE} sunshineRatio={0.4} precip={0.3} scope="hourly" />
        </Tile>
        <Tile label="daily wet + sun" hint="→ SunShower täglich">
          <WeatherIcon
            code={80}
            size={SIZE}
            scope="daily"
            precipHours={3}
            precip={4}
            sunshineRatio={0.4}
          />
        </Tile>
      </Section>

      <Section title="MCH-Pictogramme · Tag (1–42)">
        {Array.from({ length: MCH_CODE_COUNT }, (_, i) => i + 1).map((code) => (
          <Tile key={`d-${code}`} label={`MCH ${code}`} hint={mchLabel(code)}>
            <WeatherIcon code={0} mchCode={code} size={SIZE} />
          </Tile>
        ))}
      </Section>

      <Section title="MCH-Pictogramme · Nacht (101–142)">
        {Array.from({ length: MCH_CODE_COUNT }, (_, i) => 100 + i + 1).map((code) => (
          <Tile key={`n-${code}`} label={`MCH ${code}`} hint={mchLabel(code)}>
            <WeatherIcon code={0} mchCode={code} size={SIZE} />
          </Tile>
        ))}
      </Section>
    </div>
  );
}
