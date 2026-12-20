import { useRef, useState, type ReactNode } from 'react';
import { TransformWrapper, TransformComponent } from 'react-zoom-pan-pinch';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function ClimateMapZoom({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  const [scale, setScale] = useState(1);
  const contact = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  return <TransformWrapper minScale={1} maxScale={5} wheel={{ step: 0.002 }} doubleClick={{ disabled: true }}
    panning={{ velocityDisabled: true, excluded: ['button', 'climate-station', 'climate-callout'] }}
    onTransform={(_, state) => setScale(state.scale)}>
    {({ zoomIn, zoomOut, resetTransform, setTransform, state }) => <div className="relative min-h-0 overflow-hidden rounded-lg" data-testid="climate-map-zoom" data-scale={scale.toFixed(2)}>
      <div className="absolute right-2 top-2 z-20 flex gap-1 rounded-lg bg-card/95 p-1 shadow-md">
        <Button size="icon" variant="ghost" aria-label="Karte hineinzoomen" className="size-9" disabled={scale >= 4.99} onClick={() => zoomIn(0.35)}><Plus className="size-4" /></Button>
        <Button size="icon" variant="ghost" aria-label="Karte herauszoomen" className="size-9" disabled={scale <= 1.01} onClick={() => zoomOut(0.35)}><Minus className="size-4" /></Button>
        <Button size="icon" variant="ghost" aria-label="Kartenzoom zurücksetzen" className="size-9" onClick={() => resetTransform()}><RotateCcw className="size-4" /></Button>
      </div>
      <div className="h-full outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring" tabIndex={0} role="group" aria-label="Kartenzoom" aria-keyshortcuts="+ - ArrowLeft ArrowRight ArrowUp ArrowDown Home"
        onPointerDown={e => { contact.current = { x: e.clientX, y: e.clientY, moved: !e.isPrimary }; }}
        onPointerMove={e => { const p = contact.current; if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 5) p.moved = true; }}
        onClick={e => {
          if (e.target instanceof Element && e.target.closest('[data-station], [data-testid="climate-callout"], button')) return;
          if (scale <= 1.01 && contact.current && !contact.current.moved) onClose();
          contact.current = null;
        }}
        onKeyDown={e => {
          if (e.target !== e.currentTarget) return;
          if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomIn(0.35); }
          else if (e.key === '-') { e.preventDefault(); zoomOut(0.35); }
          else if (e.key === 'Home') { e.preventDefault(); resetTransform(); }
          else if (scale > 1.01 && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
            e.preventDefault();
            setTransform(state.positionX + (e.key === 'ArrowLeft' ? 40 : e.key === 'ArrowRight' ? -40 : 0), state.positionY + (e.key === 'ArrowUp' ? 40 : e.key === 'ArrowDown' ? -40 : 0), state.scale, 150);
          }
        }}>
        <TransformComponent wrapperStyle={{ width: '100%', height: '100%', touchAction: 'none' }} contentStyle={{ width: '100%', height: '100%' }}>{children}</TransformComponent>
      </div>
    </div>}
  </TransformWrapper>;
}