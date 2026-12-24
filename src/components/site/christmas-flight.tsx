import { useEffect, useId, useState, type CSSProperties } from 'react';
import { Pause, Play } from 'lucide-react';
import { christmasFlightLive, type ChristmasFlightSettings } from '@/lib/christmas-flight';
import sleigh from '@/assets/weihnachtsmann-goldener-schlitten.png.asset.json';

// Image coordinates normalized to 1000 × 333⅓. Keep the original artwork;
// articulate its four leg pairs at the hips/shoulders, not the entire deer.
const LEG_PAIRS = [
  { path: 'M512 226 L552 238 L495 273 L466 307 L422 298 L451 265 L477 226 Z', x: 507, y: 229, delay: 0 },
  { path: 'M668 211 L718 214 L724 241 L691 280 L644 287 L646 263 L674 236 Z', x: 679, y: 218, delay: -.7 },
  { path: 'M750 229 L784 242 L749 273 L705 309 L670 298 L684 269 L714 235 Z', x: 745, y: 237, delay: -.22 },
  { path: 'M881 208 L933 210 L940 240 L913 280 L864 286 L866 265 L895 237 Z', x: 898, y: 218, delay: -.92 },
];

function WalkingSleigh() {
  const id = useId();
  return <svg className="christmas-flight-art" viewBox="0 0 1000 333.333" aria-hidden="true" focusable="false">
    <defs>
      <mask id={`${id}-body`} maskUnits="userSpaceOnUse" x="0" y="0" width="1000" height="334">
        <rect width="1000" height="334" fill="white" />
        {LEG_PAIRS.map((leg, i) => <path key={i} d={leg.path} fill="black" />)}
      </mask>
      {LEG_PAIRS.map((leg, i) => <clipPath key={i} id={`${id}-leg-${i}`}><path d={leg.path} /></clipPath>)}
    </defs>
    {LEG_PAIRS.map((leg, i) => <g key={i} className="christmas-flight-legs" data-testid="christmas-flight-legs" style={{ transformOrigin: `${leg.x}px ${leg.y}px`, animationDelay: `${leg.delay}s` }}>
      <image href={sleigh.url} width="1000" height="333.333" clipPath={`url(#${id}-leg-${i})`} />
    </g>)}
    <image href={sleigh.url} width="1000" height="333.333" mask={`url(#${id}-body)`} />
  </svg>;
}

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
      <WalkingSleigh />
    </div></div>
    {!calm && <button type="button" className="christmas-flight-toggle" aria-label={paused ? 'Weihnachtsanimation fortsetzen' : 'Weihnachtsanimation anhalten'} onClick={() => setPaused(p => !p)}>{paused ? <Play aria-hidden /> : <Pause aria-hidden />}</button>}
  </div>;
}
