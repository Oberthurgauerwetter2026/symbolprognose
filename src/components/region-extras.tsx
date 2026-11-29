import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { ArrowUpRight, Camera, Heart, Copy, Check, BookOpen, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { PublicWeatherLayout } from '@/components/public-weather-layout';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogClose } from '@/components/ui/dialog';
import twint from '@/assets/twint.png.asset.json';
import photo0 from '@/assets/region-galerie-0.jpg.asset.json';
import photo1 from '@/assets/region-galerie-1.jpg.asset.json';
import photo2 from '@/assets/region-galerie-2.jpg.asset.json';
import photo3 from '@/assets/region-galerie-3.jpg.asset.json';
import photo4 from '@/assets/region-galerie-4.jpg.asset.json';
import knowledge from '@/data/weather-knowledge.json';

const photos = [photo0, photo1, photo2, photo3, photo4];
const webcams = [
  { name: 'Amriswil', source: 'Oberthurgauer Wetter', url: 'https://www.oberthurgauerwetter.ch/meteopixx/' },
  { name: 'Arbon', source: 'wetter-arbon.ch', url: 'https://www.wetter-arbon.ch' },
  { name: 'Romanshorn', source: 'Gemeindehafen Romanshorn', url: 'https://romanshorn.roundshot.com/' },
  { name: 'Horn', source: 'Bad Horn', url: 'https://www.badhorn.ch/de/webcam/' },
  { name: 'Erlen', source: 'Golfclub Erlen', url: 'https://www.erlengolf.ch/' },
  { name: 'Altnau', source: 'Gemeinde Altnau', url: 'https://www.altnau.ch/cam/altnau-webcam/Live/hafen.jpg' },
  { name: 'Sitterdorf', source: 'Erlebnisflugplatz', url: 'https://erlebnisflugplatz.roundshot.com/' },
  { name: 'Güttingen', source: 'Wasserversorgung Güttingen', url: 'https://www.wvg.ch/webcam.htm' },
  { name: 'Bregenz', source: 'Bregenzer Festspiele', url: 'https://bregenzerfestspiele.com' },
  { name: 'Münsterlingen', source: 'Kantonsspital Münsterlingen', url: 'https://www.stgag.ch/ftp/webcam/ksm/image.jpg' },
];

export function RegionExtras({ onOpen, morph }: { onOpen: (path: string) => void; morph: string | null }) {
  return <section className="py-6" aria-label="Aus der Region">
    <h2 className="mb-4 text-lg font-semibold">Aus der Region</h2>
    <div className="grid grid-cols-2 gap-3 sm:gap-4">
      <Link to="/webcams" viewTransition onClick={() => onOpen('/webcams')} className={`weather-product p-4 sm:p-6${morph === '/webcams' ? ' morph-card' : ''}`}>
        <div className="mb-4 flex items-center justify-between text-accent"><Camera className="size-6" /><ArrowUpRight className="size-4" /></div>
        <h3 className="font-semibold">Webcams</h3><p className="mt-1 text-xs text-muted-foreground">Blicke in unsere Region</p>
      </Link>
      <Link to="/galerie" viewTransition onClick={() => onOpen('/galerie')} className={`weather-product${morph === '/galerie' ? ' morph-card' : ''}`}>
        <img src={photo1.url} alt="Quallenwolken über unserer Region" className="aspect-[2.8] w-full object-cover" loading="lazy" />
        <div className="p-4"><h3 className="flex items-center justify-between font-semibold">Galerie<ArrowUpRight className="size-4 text-accent" /></h3><p className="mt-1 text-xs text-muted-foreground">Wetter in Bildern</p></div>
      </Link>
    </div>
  </section>;
}

export function ExtraPage({ kind }: { kind: 'webcams' | 'galerie' | 'wissen' | 'unterstuetzen' }) {
  const titles = { webcams: 'Webcams aus der Region', galerie: 'Galerie', wissen: 'Wissenswertes', unterstuetzen: 'Oberthurgauer Wetter unterstützen' };
  return <PublicWeatherLayout title={titles[kind]}>
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      {kind === 'webcams' && <><h2 className="mb-6 text-xl font-semibold">See, Landschaft und Wetter</h2><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{webcams.map(cam => <Button asChild key={cam.name} variant="secondary" className="h-auto min-h-24 justify-between gap-3 whitespace-normal p-5"><a href={cam.url} target="_blank" rel="noopener noreferrer"><span className="min-w-0 text-left"><span className="block text-lg font-semibold">{cam.name}</span><span className="mt-1 block text-xs text-muted-foreground">{cam.source}</span></span><ArrowUpRight className="size-4 shrink-0" /></a></Button>)}</div></>}
      {kind === 'galerie' && <Gallery />}
      {kind === 'wissen' && <><header className="mb-8"><BookOpen className="mb-4 size-7 text-accent" /><h2 className="text-xl font-semibold">Unser Wetter verstehen</h2></header><div className="grid gap-3 sm:grid-cols-2">{knowledge.filter(item => item.slug !== 'wissenswertes-ueber').map(item => <Button asChild key={item.slug} variant="secondary" className="h-auto min-h-16 justify-between gap-3 whitespace-normal px-5 py-4"><a href={item.source} target="_blank" rel="noopener noreferrer"><span className="min-w-0 text-left">{item.title}</span><ArrowUpRight className="size-4 shrink-0" /></a></Button>)}</div></>}
      {kind === 'unterstuetzen' && <>
        <header className="mb-10 max-w-2xl"><Heart className="mb-5 size-8 text-accent" /><h2 className="text-2xl font-semibold">Danke für deine Unterstützung.</h2><p className="mt-4 leading-relaxed text-muted-foreground">Mit deinem Beitrag unterstützt du Oberthurgauer Wetter und das Wetterangebot für unsere Region.</p></header>
        <div className="grid gap-8 border-y border-border py-8 sm:grid-cols-2">
          <section><h3 className="mb-5 text-lg font-semibold">TWINT</h3><img src={twint.url} alt="TWINT-Spenden-QR-Code für Oberthurgauer Wetter" width={361} height={600} className="w-60 max-w-full rounded-md" /></section>
          <BankDetails />
        </div>
      </>}
    </div>
  </PublicWeatherLayout>;
}

function BankDetails() {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState(false);
  return <section><h3 className="text-lg font-semibold">Banküberweisung</h3><dl className="mt-5 space-y-4"><div><dt className="text-xs text-muted-foreground">IBAN</dt><dd className="mt-1 break-words text-lg font-semibold tabular-nums">CH07 8080 8007 8607 3331 4</dd></div><div><dt className="text-xs text-muted-foreground">Betreff</dt><dd className="mt-1">Spende Oberthurgauer Wetter</dd></div></dl><Button variant="secondary" className="mt-5" onClick={async () => { try { await navigator.clipboard.writeText('CH0780808007860733314'); setCopied(true); setError(false); } catch { setError(true); } }}>{copied ? <Check /> : <Copy />}{copied ? 'IBAN kopiert' : 'IBAN kopieren'}</Button>{error && <p role="status" className="mt-3 text-sm">Bitte die IBAN markieren und kopieren.</p>}</section>;
}

function Gallery() {
  const [selected, setSelected] = useState<number | null>(null);
  const active = selected === null ? null : photos[selected];
  return <>
    <header className="mb-6 flex flex-wrap items-center justify-between gap-4"><h2 className="text-xl font-semibold">Wetter-Impressionen · 2026</h2><Button asChild variant="secondary"><Link to="/foto-einsenden"><Camera />Foto / Video einsenden</Link></Button></header>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{photos.map((photo, index) => <Button key={photo.asset_id} variant="ghost" className="h-auto overflow-hidden rounded-md p-0 hover:bg-transparent" onClick={() => setSelected(index)} aria-label={`Wetterfoto ${index + 1} vergrössern`}><img src={photo.url} alt={`Wetter-Impression aus der Region · 2026 · Bild ${index + 1}`} className="aspect-[4/3] w-full object-cover" loading="lazy" /></Button>)}</div>
    <p className="mt-6 text-sm text-muted-foreground">Oberthurgauer Wetter · <a href="https://www.oberthurgauerwetter.ch/fotos/" target="_blank" rel="noopener noreferrer" className="underline">Fotoarchiv 2012–2026</a> · <a href="https://www.oberthurgauerwetter.ch/videos/" target="_blank" rel="noopener noreferrer" className="underline">Videoarchiv</a></p>
    <Dialog open={active !== null} onOpenChange={open => { if (!open) setSelected(null); }}><DialogContent className="weather-menu max-w-5xl border-border bg-card p-3 [&>button:last-child]:hidden"><DialogTitle className="sr-only">Wetterfoto vergrössert</DialogTitle><DialogDescription className="sr-only">Wetter-Impression aus dem Fotoarchiv von Oberthurgauer Wetter.</DialogDescription><div className="flex items-center justify-between gap-2"><span className="text-sm">{selected === null ? '' : `${selected + 1} / ${photos.length}`} · Oberthurgauer Wetter</span><DialogClose asChild><Button size="icon" variant="ghost" aria-label="Foto schliessen"><X /></Button></DialogClose></div>{active && <img src={active.url} alt="Wetter-Impression aus der Region, unbeschnitten" className="max-h-[72svh] w-full object-contain" />}<div className="flex justify-between"><Button size="icon" variant="secondary" aria-label="Vorheriges Foto" onClick={() => setSelected(index => ((index ?? 0) + photos.length - 1) % photos.length)}><ChevronLeft /></Button><Button size="icon" variant="secondary" aria-label="Nächstes Foto" onClick={() => setSelected(index => ((index ?? 0) + 1) % photos.length)}><ChevronRight /></Button></div></DialogContent></Dialog>
  </>;
}

export function ExtrasFooter() {
  return <nav aria-label="Weitere Rubriken" className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3 text-sm">
    <Link to="/webcams" className="hover:underline">Webcams</Link>
    <Link to="/galerie" className="hover:underline">Galerie</Link>
    <Link to="/wissenswertes" className="hover:underline">Wissenswertes</Link>
    <Link to="/unterstuetzen" className="inline-flex items-center gap-2 hover:underline"><Heart className="size-4" />Unterstützen</Link>
    <Link to="/foto-einsenden" className="hover:underline">Foto / Video einsenden</Link>
    <a href="https://www.oberthurgauerwetter.ch/kontakt/" target="_blank" rel="noopener noreferrer" className="hover:underline">Kontakt</a>
    <a href="https://www.oberthurgauerwetter.ch/impressum/" target="_blank" rel="noopener noreferrer" className="hover:underline">Impressum</a>
  </nav>;
}