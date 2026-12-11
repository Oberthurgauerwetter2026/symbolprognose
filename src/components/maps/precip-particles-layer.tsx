import { useEffect } from "react";
import { useMap } from "react-leaflet";
import L from "leaflet";
import { attachCanvasZoomAnim, detachCanvasZoomAnim } from "./canvas-zoom-anim";
import { maskAt, particleShows, type PrecipMaskStore } from "@/lib/precip-particles";

type Flake = { x: number; y: number; r: number; vy: number; amp: number; freq: number; ph: number; seed: number; a: number; star: boolean };
type Drop = { x: number; y: number; len: number; vy: number; seed: number; a: number };

const FRAME_MS = 30; // ~30 Bilder/s genügen und schonen den Akku
const SLANT = -0.18; // Tropfen fallen leicht schräg

function makeFlake(w: number, h: number): Flake {
  const r = 1.1 + Math.random() * 1.5;
  return {
    x: Math.random() * w,
    y: Math.random() * h,
    r,
    vy: 10 + r * 7 + Math.random() * 5,
    amp: 3 + Math.random() * 6,
    freq: 0.4 + Math.random() * 0.5,
    ph: Math.random() * Math.PI * 2,
    seed: Math.random(),
    a: 0,
    star: r > 2.1,
  };
}

function makeDrop(w: number, h: number): Drop {
  return {
    x: Math.random() * w,
    y: Math.random() * h,
    len: 6 + Math.random() * 4,
    vy: 150 + Math.random() * 80,
    seed: Math.random(),
    a: 0,
  };
}

/**
 * Sanft rieselnde Flocken und fallende Tropfen über den Niederschlagsflächen.
 * Liest nur das gemeldete Abbild; ruht bei trockener Karte, verdecktem Tab
 * und ausserhalb des Bildschirms, und steht still bei «Bewegung reduzieren».
 */
export function PrecipParticlesLayer({ store }: { store: PrecipMaskStore }) {
  const map = useMap();

  useEffect(() => {
    const pane = map.getPanes().overlayPane;
    const cv = L.DomUtil.create("canvas", "radar-particles") as HTMLCanvasElement;
    cv.style.position = "absolute";
    cv.style.pointerEvents = "none";
    cv.style.zIndex = "470";
    cv.setAttribute("aria-hidden", "true");
    pane.appendChild(cv);
    attachCanvasZoomAnim(map, cv, () => {});

    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const palette = getComputedStyle(cv);
    const dropColor = palette.getPropertyValue("--wx-particle-drop").trim();
    const dropEdge = palette.getPropertyValue("--wx-particle-drop-edge").trim();
    const snowColor = palette.getPropertyValue("--wx-snow").trim();
    const snowEdge = palette.getPropertyValue("--wx-particle-snow-edge").trim();
    let flakes: Flake[] = [];
    let drops: Drop[] = [];
    let viewW = 0;
    let viewH = 0;
    let dpr = 1;
    let raf: number | null = null;
    let last = 0;
    let time = 0;
    let onScreen = true;

    const layout = () => {
      const size = map.getSize();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      if (size.x !== viewW || size.y !== viewH || cv.width !== Math.round(size.x * dpr)) {
        viewW = size.x;
        viewH = size.y;
        cv.width = Math.round(viewW * dpr);
        cv.height = Math.round(viewH * dpr);
        cv.style.width = viewW + "px";
        cv.style.height = viewH + "px";
        const area = viewW * viewH;
        const nFlakes = Math.round(Math.max(120, Math.min(700, area / 1000)));
        const nDrops = Math.round(Math.max(150, Math.min(900, area / 900)));
        flakes = Array.from({ length: nFlakes }, () => makeFlake(viewW, viewH));
        drops = Array.from({ length: nDrops }, () => makeDrop(viewW, viewH));
      }
      L.DomUtil.setPosition(cv, map.containerPointToLayerPoint([0, 0]));
    };

    const draw = (dt: number, settle: boolean) => {
      const ctx = cv.getContext("2d");
      const mask = store.mask;
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, viewW, viewH);
      if (!mask || !mask.any) return;
      time += dt;
      const kFlake = settle ? 1 : Math.min(1, dt * 5);
      const kDrop = settle ? 1 : Math.min(1, dt * 12);

      // Tropfen
      ctx.lineCap = "round";
      for (let i = 0; i < drops.length; i++) {
        const d = drops[i];
        if (!d) continue;
        d.y += d.vy * dt;
        d.x += d.vy * SLANT * dt;
        if (d.y > viewH + 12) { d.y = -12; d.x = Math.random() * (viewW + 60); }
        if (d.x < -12) d.x += viewW + 24;
        const show = particleShows("drop", maskAt(mask, d.x, d.y), d.seed, i);
        d.a += ((show ? 1 : 0) - d.a) * kDrop;
        if (d.a < 0.04) continue;
        const x2 = d.x - SLANT * d.len;
        const y2 = d.y - d.len;
        // «Feine Nadel»: hairline fall streak with a subtle water-blue tip.
        ctx.globalAlpha = d.a * 0.34;
        ctx.strokeStyle = dropEdge;
        ctx.lineWidth = 1.05;
        ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.globalAlpha = d.a * 0.78;
        ctx.strokeStyle = dropColor;
        ctx.lineWidth = 0.45;
        ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - SLANT * 1.2, d.y - 1.2); ctx.stroke();
      }

      // Flocken
      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        if (!f) continue;
        f.y += f.vy * dt;
        if (f.y > viewH + 8) { f.y = -8; f.x = Math.random() * viewW; }
        const x = f.x + Math.sin(f.ph + time * f.freq * Math.PI * 2) * f.amp;
        const show = particleShows("flake", maskAt(mask, x, f.y), f.seed, i);
        f.a += ((show ? 1 : 0) - f.a) * kFlake;
        if (f.a < 0.04) continue;
        if (f.star) {
          const arm = f.r * 1.9;
          const rot = f.ph + time * 0.35;
          for (let pass = 0; pass < 2; pass++) {
            ctx.globalAlpha = f.a * (pass === 0 ? 0.4 : 0.97);
            ctx.strokeStyle = pass === 0 ? snowEdge : snowColor;
            ctx.lineWidth = pass === 0 ? 1.3 : 0.65;
            ctx.beginPath();
            for (let k = 0; k < 3; k++) {
              const ang = rot + (k * Math.PI) / 3;
              const dx = Math.cos(ang) * arm;
              const dy = Math.sin(ang) * arm;
              ctx.moveTo(x - dx, f.y - dy);
              ctx.lineTo(x + dx, f.y + dy);
              for (const sign of [-1, 1]) {
                const cx = x + dx * 0.55 * sign;
                const cy = f.y + dy * 0.55 * sign;
                for (const side of [-1, 1]) {
                  const branch = ang + (side * Math.PI) / 4;
                  ctx.moveTo(cx, cy);
                  ctx.lineTo(cx + Math.cos(branch) * arm * 0.28 * sign, cy + Math.sin(branch) * arm * 0.28 * sign);
                }
              }
            }
            ctx.stroke();
          }
        } else {
          ctx.globalAlpha = f.a * 0.4;
          ctx.fillStyle = snowEdge;
          ctx.beginPath(); ctx.arc(x, f.y, f.r * 0.65 + 0.35, 0, Math.PI * 2); ctx.fill();
          ctx.globalAlpha = f.a * 0.97;
          ctx.fillStyle = snowColor;
          ctx.beginPath(); ctx.arc(x, f.y, f.r * 0.65, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };

    const tick = (now: number) => {
      raf = null;
      if (!shouldRun()) { return; }
      const elapsed = now - last;
      if (elapsed >= FRAME_MS) {
        draw(Math.min(0.06, elapsed / 1000), false);
        last = now;
      }
      raf = requestAnimationFrame(tick);
    };
    const shouldRun = () => !calm && onScreen && !document.hidden && !!store.mask?.any;
    const sync = () => {
      layout();
      if (calm || !store.mask?.any) {
        if (raf !== null) { cancelAnimationFrame(raf); raf = null; }
        draw(0, true);
        return;
      }
      if (raf === null && shouldRun()) {
        last = performance.now();
        draw(0, true);
        raf = requestAnimationFrame(tick);
      }
    };

    store.onChange = sync;
    const onVisibility = () => sync();
    document.addEventListener("visibilitychange", onVisibility);
    map.on("resize", sync);
    const io = typeof IntersectionObserver !== "undefined"
      ? new IntersectionObserver((entries) => {
          onScreen = entries.some((e) => e.isIntersecting);
          sync();
        })
      : null;
    io?.observe(map.getContainer());
    sync();

    return () => {
      if (store.onChange === sync) store.onChange = null;
      if (raf !== null) cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
      map.off("resize", sync);
      io?.disconnect();
      detachCanvasZoomAnim(cv);
      cv.remove();
    };
  }, [map, store]);

  return null;
}
