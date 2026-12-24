import { useEffect, useState, type CSSProperties } from 'react';
import { Pause, Play } from 'lucide-react';
import { christmasFlightLive, type ChristmasFlightSettings } from '@/lib/christmas-flight';
import sleigh from '@/assets/weihnachtsmann-goldener-schlitten.png.asset.json';

/** Decoration only: never intercept map or location interactions. */
export function ChristmasFlight({ settings, preview = false }: { settings: ChristmasFlightSettings; preview?: boolean }) {
  const [live, setLive] = useState(false);
  const [paused, setPaused] = useState(false);
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    const update = () => setLive(preview || christmasFlightLive(settings, Date.now()));
    update();
    const timer = window.setInterval(update, 30_000);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const reduce = () => setCalm(motion.matches);
    reduce(); motion.addEventListener('change', reduce);
    document.addEventListener('visibilitychange', update);
    return () => { clearInterval(timer); motion.removeEventListener('change', reduce); document.removeEventListener('visibilitychange', update); };
  }, [settings.active, settings.year, preview]);
  if (!live) return null;
  return <div className="christmas-flight" data-testid="christmas-flight" data-paused={paused || calm ? 'true' : 'false'}>
    <div className="christmas-flight-track" aria-hidden="true"><div className="christmas-flight-team">
      <svg className="christmas-flight-trail" viewBox="0 0 130 65" fill="none">
        {Array.from({ length: 17 }, (_, i) => <g key={i} className="christmas-flight-flake" style={{ animationDelay: `${-i * .31}s`, '--flake-drift': `${12 + i % 4 * 3}px` } as CSSProperties} transform={`translate(${8 + i * 7},${12 + (i * 17) % 36})`} opacity={.2 + i / 24}>
          {i % 3 === 0 ? <circle r="1.2" fill="currentColor" /> : <g stroke="currentColor" strokeWidth=".6" strokeLinecap="round">{[0, 60, 120].map(angle => <path key={angle} transform={`rotate(${angle})`} d="M-3.6 0H3.6 M-2.1 0l-.8-.8 M-2.1 0l-.8.8 M2.1 0l.8-.8 M2.1 0l.8.8" />)}</g>}
        </g>)}
      </svg>
      <img src={sleigh.url} alt="" width={2160} height={720} draggable={false} />
    </div></div>
    {!calm && <button type="button" className="christmas-flight-toggle" aria-label={paused ? 'Weihnachtsanimation fortsetzen' : 'Weihnachtsanimation anhalten'} onClick={() => setPaused(p => !p)}>{paused ? <Play aria-hidden /> : <Pause aria-hidden />}</button>}
  </div>;
}
