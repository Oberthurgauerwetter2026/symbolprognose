import { createFileRoute, ClientOnly } from '@tanstack/react-router';
import { lazy, Suspense } from 'react';
import { useAdminTheme } from '@/components/admin/use-admin-theme';
import type { TileId } from '@/components/admin/atmosphere-panel';

const AtmospherePanel = lazy(() => import('@/components/admin/atmosphere-panel'));

/** Adressname je Kachel für `?kachel=`: öffnet dieses Produkt von Anfang an vergrössert. */
const TILES: Record<string, TileId> = { saeule: 'column', wind: 'wind', wolken: 'moist', temperatur: 'temp', theta: 'theta', tief: 'low', schnee: 'snow', skewt: 'skewt', hodograph: 'hodo' };

/** Atmosphärenanalyse zum Einbetten in die eigene Wetter-Arbeitsfläche: nirgends verlinkt, ohne Anmeldung, weil ein fremdes Fenster die Redaktionsanmeldung nicht kennt. */
export const Route = createFileRoute('/embed/sounding')({
  staticData: { sitemap: false },
  ssr: false,
  validateSearch: (raw: Record<string, unknown>): { kachel?: string } => {
    const kachel = raw['kachel'];
    return typeof kachel === 'string' && Object.hasOwn(TILES, kachel) ? { kachel } : {};
  },
  head: () => ({ meta: [
    { title: 'Atmosphärenanalyse · Oberthurgauer Wetter' },
    { name: 'description', content: 'Wind auf den Höhenebenen, Wolken und Feuchte, Temperatur und Sounding mit Gewitterkennzahlen aus ICON-D2.' },
    { property: 'og:title', content: 'Atmosphärenanalyse · Oberthurgauer Wetter' },
    { property: 'og:description', content: 'Modellprofile für Güttingen und Umgebung.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' },
    { name: 'robots', content: 'noindex, nofollow' },
  ] }),
  component: EmbedSoundingPage,
});

function EmbedSoundingPage() {
  const { kachel } = Route.useSearch();
  useAdminTheme();
  const start = kachel ? TILES[kachel] : undefined;
  return <main className="min-h-svh bg-background p-2 text-foreground lg:flex lg:h-svh lg:flex-col lg:overflow-hidden">
    <h1 className="sr-only">Atmosphärenanalyse</h1>
    <div className="min-h-0 flex-1">
      <ClientOnly><Suspense fallback={<p role="status">Atmosphäre wird geladen …</p>}>{start ? <AtmospherePanel start={start} /> : <AtmospherePanel />}</Suspense></ClientOnly>
    </div>
  </main>;
}
