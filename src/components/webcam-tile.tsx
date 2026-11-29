import { useEffect, useState, type ReactNode } from 'react';
import { Link } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Camera, Pause, Play } from 'lucide-react';
import { webcamsQuery } from '@/lib/site-content.functions';

const STEP_MS = 7000;

/** Webcam-Kachel der Startseite: zeigt reihum das aktuelle Bild einer Kamera; anhaltbar, ohne Autostart bei reduzierter Bewegung. */
export function WebcamTile({ className, onOpen, renderTitle }: { className: string; onOpen: () => void; renderTitle: (hint: string) => ReactNode }) {
  const { data } = useQuery(webcamsQuery());
  const [failed, setFailed] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const cams = (data ?? []).filter((cam) => !failed.includes(cam.image_url));
  // Erst nach dem Laden entscheiden: der Server kennt die Bewegungseinstellung des Besuchers nicht.
  useEffect(() => { setPlaying(!window.matchMedia('(prefers-reduced-motion: reduce)').matches); }, []);
  useEffect(() => {
    if (!playing || cams.length < 2) return;
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') setIndex((current) => current + 1); }, STEP_MS);
    return () => window.clearInterval(id);
  }, [playing, cams.length]);
  const cam = cams.length ? cams[index % cams.length] : undefined;
  return <div className={`${className} relative`}>
    <Link to="/webcams" viewTransition onClick={onOpen} className="absolute inset-0 z-[1]" aria-label="Webcams öffnen" />
    <div className="weather-product-image bg-(--overview-station)">
      {cam
        ? <img key={cam.image_url} src={cam.image_url} alt={`Aktuelles Bild der Webcam ${cam.name}`} width={640} height={360} loading="lazy" decoding="async" referrerPolicy="no-referrer" className="absolute inset-0" style={{ objectPosition: `${cam.focus}% 50%` }} onError={() => setFailed((list) => [...list, cam.image_url])} />
        : <div className="grid h-full place-items-center text-accent"><Camera className="size-10" aria-hidden /></div>}
      {cams.length > 1 && <button type="button" onClick={() => setPlaying((on) => !on)} className="absolute right-2 top-2 z-10 grid size-8 place-items-center rounded-full bg-black/55 text-white hover:bg-black/75" aria-label={playing ? 'Bildwechsel anhalten' : 'Bildwechsel starten'} title={playing ? 'Bildwechsel anhalten' : 'Bildwechsel starten'}>{playing ? <Pause className="size-4" /> : <Play className="size-4" />}</button>}
    </div>
    {renderTitle(cam ? `Live · ${cam.name}` : 'Blicke in unsere Region')}
  </div>;
}
