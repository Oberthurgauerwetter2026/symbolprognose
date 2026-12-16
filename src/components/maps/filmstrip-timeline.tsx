import { useEffect, useMemo, useRef, useState } from "react";

import { haptic, hapticsAvailable } from "@/lib/haptics";
import type { Playhead } from "./radar-playback";
import { ownsArrowKeys, timeKeyStep } from "@/lib/keyboard-nav";


/**
 * Wiederverwendbarer Filmstrip aus dem Niederschlagsradar.
 * Scrollender Streifen mit fixer Mittellinie, Bubble oben,
 * Stunden-/10-min-Ticks, Tageswechsel-Marker sowie optionalem
 * Messungs-/Prognose-Band (nowMs-Split).
 */

export type FilmstripFrame = { ms: number };

export type FilmstripBandMode = "measurement-forecast" | "measurement-only" | "forecast-only";

const DEFAULT_MEASUREMENT_COLOR = "#9ca3af";
const DEFAULT_FORECAST_COLOR = "#2561a1";

export function FilmstripTimeline({
  frames,
  idx,
  onChange,
  onScrubMs,
  isMobile,
  playing = false,
  visualMs,
  color,
  bandMode,
  bandColors,
  formatBubble,
  ariaLabel,
  compressAfterMs,
  compressedPxPerHour,
  nowcastEndMs,
  playhead,
  snapLabel = false,
  labelMs,
  compact = false,
}: {
  /** Smaller time label row; keeps the draggable band unchanged. */
  compact?: boolean;
  frames: FilmstripFrame[];
  idx: number;
  onChange: (i: number) => void;
  onScrubMs?: (ms: number | null) => void;
  isMobile: boolean;
  playing?: boolean;
  visualMs?: number | null;
  color: string;
  bandMode: FilmstripBandMode;
  bandColors?: { measurement?: string; forecast?: string };
  formatBubble: (d: Date) => string;
  ariaLabel: string;
  /** Ab dieser Zeit wird der Strip enger (z. B. reine Stundenprognose). */
  compressAfterMs?: number;
  compressedPxPerHour?: number;
  /** Ende des Radar-Nowcasts; danach wird das Band als Modellprognose markiert. */
  nowcastEndMs?: number;
  /** Stufenlose Abspielzeit (App-Radar): Streifen und Uhrzeit folgen ihr ohne Einrasten. */
  playhead?: Playhead;
  /** Beim Ziehen nur echte Zeitschritte als Uhrzeit zeigen (Original-Modellstunden). */
  snapLabel?: boolean;
  /** Uhrzeit des tatsächlich gezeigten Zustands zur Abspielzeit (Variante «Klar»). */
  labelMs?: (ms: number) => number;
}) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  const bubbleRef = useRef<HTMLSpanElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerW, setContainerW] = useState(0);

  useEffect(() => {
    if (!containerRef.current) return;
    setContainerW(containerRef.current.getBoundingClientRect().width);
    const ro = new ResizeObserver((entries) => {
      const e = entries[0];
      if (e) setContainerW(e.contentRect.width);
    });
    ro.observe(containerRef.current);
    return () => ro.disconnect();
  }, []);

  // Breiter Massstab: 5-min-Schritt ≈ 8 px (mobil), 15-min ≈ 24 px.
  const PX_PER_HOUR = isMobile ? 96 : 120;
  const times = useMemo(() => frames.map((f) => f.ms), [frames]);
  const tMin = times[0] ?? 0;
  const tMax = times[times.length - 1] ?? 1;
  const nowMs = Date.now();
  const H = 3_600_000;
  const cAt =
    compressAfterMs != null ? Math.max(tMin, Math.min(tMax, compressAfterMs)) : tMax;
  const C_PX = compressedPxPerHour ?? (isMobile ? 36 : 44);
  const xAtC = ((cAt - tMin) / H) * PX_PER_HOUR;
  const msToX = (ms: number) =>
    ms <= cAt ? ((ms - tMin) / H) * PX_PER_HOUR : xAtC + ((ms - cAt) / H) * C_PX;
  const xToMs = (x: number) =>
    x <= xAtC ? tMin + (x / PX_PER_HOUR) * H : cAt + ((x - xAtC) / C_PX) * H;
  const totalWidth = msToX(tMax);

  const hours = useMemo(() => {
    const start = Math.ceil(tMin / 3_600_000) * 3_600_000;
    const out: { ms: number; left: number; hour: number; label: boolean }[] = [];
    for (let t = start; t <= tMax; t += 3_600_000) {
      const hour = new Date(t).getHours();
      out.push({ ms: t, left: msToX(t), hour, label: t <= cAt || hour % 2 === 0 });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tMin, tMax, PX_PER_HOUR, cAt, C_PX]);

  // Feste 10-min-Teilstriche (auch im stündlichen Prognoseteil);
  // volle Stunden haben eigene Striche.
  const ticks10 = useMemo(() => {
    const out: { left: number }[] = [];
    const step = 600_000;
    const start = Math.ceil(tMin / step) * step;
    for (let t = start; t <= Math.min(tMax, cAt); t += step) {
      if (new Date(t).getMinutes() === 0) continue;
      out.push({ left: msToX(t) });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tMin, tMax, PX_PER_HOUR, cAt]);

  const dayBreaks = hours.filter((h) => h.hour === 0);

  const [dragMs, setDragMs] = useState<number | null>(null);
  const dragging = dragMs !== null;
  const lastSentIdxRef = useRef<number>(idx);
  const lastHapticIdxRef = useRef<number>(-1);
  useEffect(() => {
    if (!dragging) {
      lastSentIdxRef.current = idx;
      lastHapticIdxRef.current = idx;
    }
  }, [dragging, idx]);

  const nearestIndexForMs = (target: number): number => {
    let best = 0;
    let bestDt = Infinity;
    for (let i = 0; i < times.length; i++) {
      const dt = Math.abs(times[i] - target);
      if (dt < bestDt) {
        bestDt = dt;
        best = i;
      }
    }
    return best;
  };
  const dragIdx = dragMs !== null ? nearestIndexForMs(dragMs) : idx;
  const displayIdx = dragging ? dragIdx : idx;
  const frameMs = times[displayIdx] ?? tMin;
  // Bubble und Strip rasten immer auf echte Frame-Zeiten ein (5-min-Messung,
  // Prognose-Kadenz). Die kontinuierliche Zeit dient nur dem Karten-Morphing.
  const motionMs = playhead
    ? Math.max(tMin, Math.min(tMax, dragMs ?? playhead.get() ?? visualMs ?? frameMs))
    : dragging
    ? frameMs
    : visualMs != null
      ? (times[nearestIndexForMs(visualMs)] ?? frameMs)
      : frameMs;
  const translateX = containerW / 2 - msToX(motionMs);
  const nowLeft = Math.max(0, Math.min(totalWidth, msToX(nowMs)));
  const bubbleLabel = formatBubble(new Date(snapLabel && dragging ? frameMs : playhead && labelMs && labelMs(motionMs) !== motionMs ? labelMs(motionMs) : playhead && playing && !dragging ? Math.round(motionMs / 300_000) * 300_000 : motionMs));

  // Beim Abspielen schreibt die Abspielzeit Streifen und Uhrzeit direkt, ohne
  // die Seite neu aufzubauen; die Uhr zählt dabei ruhig in 5-Minuten-Schritten.
  const liveRef = useRef({ containerW, dragging, playing, msToX, formatBubble, tMin, tMax, labelMs });
  liveRef.current = { containerW, dragging, playing, msToX, formatBubble, tMin, tMax, labelMs };
  useEffect(() => {
    if (!playhead) return;
    return playhead.subscribe(() => {
      const v = liveRef.current;
      const raw = playhead.get();
      if (raw === null || v.dragging) return;
      const ms = Math.max(v.tMin, Math.min(v.tMax, raw));
      if (stripRef.current) {
        stripRef.current.style.transform = `translate3d(${v.containerW / 2 - v.msToX(ms)}px,0,0)`;
      }
      if (bubbleRef.current) {
        const mapped = v.labelMs ? v.labelMs(ms) : ms;
        // Gehaltene Modellraster zeigen ihre eigene Zeit, alles andere zählt ruhig in 5-Minuten-Schritten.
        const shown = mapped !== ms ? mapped : v.playing ? Math.round(ms / 300_000) * 300_000 : ms;
        const label = v.formatBubble(new Date(shown));
        if (bubbleRef.current.textContent !== label) bubbleRef.current.textContent = label;
      }
    });
  }, [playhead]);

  const measurementColor = bandColors?.measurement ?? DEFAULT_MEASUREMENT_COLOR;
  const forecastColor = bandColors?.forecast ?? DEFAULT_FORECAST_COLOR;
  const showMeasurementBand = bandMode !== "forecast-only";
  const showForecastBand = bandMode !== "measurement-only";
  // Messungs-Band-Breite: split am nowMs (Radar) oder Vollbreite (Satellit).
  const measurementWidth = bandMode === "measurement-forecast" ? nowLeft : totalWidth;
  // Prognose-Band-Startposition: ab nowMs (Radar) oder ab 0 (Wind).
  const forecastLeft = bandMode === "measurement-forecast" ? nowLeft : 0;
  const forecastWidth =
    bandMode === "measurement-forecast" ? Math.max(0, totalWidth - nowLeft) : totalWidth;

  const dragStartRef = useRef<{ x: number; ms: number } | null>(null);
  const rafPendingRef = useRef<number | null>(null);
  const pendingTargetRef = useRef<number | null>(null);
  // Kinetisches Scrollen: geglättete Geschwindigkeit (ms Zeitachse pro ms Realzeit)
  const velRef = useRef(0);
  const lastMoveRef = useRef<{ x: number; t: number } | null>(null);
  const momentumRafRef = useRef<number | null>(null);
  const momentumMsRef = useRef<number | null>(null);
  const snapAndEmitRef = useRef<(target: number) => number>(() => 0);

  const cancelMomentumRaf = () => {
    if (momentumRafRef.current !== null) {
      cancelAnimationFrame(momentumRafRef.current);
      momentumRafRef.current = null;
      return true;
    }
    return false;
  };

  // Bricht das Nachlaufen ab UND räumt den Zieh-Zustand auf, sonst bleibt die
  // Anzeige auf der Scrub-Zeit hängen und Playback wirkt eingefroren.
  const stopMomentum = () => {
    const wasRunning = cancelMomentumRaf();
    if (!wasRunning) return;
    const last = momentumMsRef.current;
    momentumMsRef.current = null;
    velRef.current = 0;
    if (last !== null) snapAndEmitRef.current(last);
    setDragMs(null);
    onScrubMs?.(null);
  };

  useEffect(() => {
    return () => {
      cancelMomentumRaf();
    };
  }, []);
  useEffect(() => {
    if (playing) stopMomentum();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  const isCoarsePointer = () =>
    typeof window !== "undefined" &&
    hapticsAvailable() &&
    window.matchMedia("(pointer: coarse)").matches;

  const hapticFor = (ms: number) => {
    if (!isCoarsePointer()) return;
    const d = new Date(ms);
    const isDayBreak = d.getHours() === 0 && d.getMinutes() === 0;
    const isForecast =
      bandMode === "measurement-forecast" ? ms > nowMs : bandMode === "forecast-only";
    haptic(isDayBreak ? [10, 30, 15] : isForecast ? 8 : 4);
  };

  // Tastatur: Pfeile, Pos1/Ende und Bild auf/ab bewegen die Zeit – am Regler selbst und seitenweit,
  // solange das fokussierte Element die Pfeiltasten nicht selbst braucht (Eingaben, Karten, Diagramme …).
  const keyStepRef = useRef<(key: string) => boolean>(() => false);
  keyStepRef.current = (key) => {
    const next = timeKeyStep(key, idx, frames.length);
    if (next === null) return false;
    stopMomentum();
    if (next !== idx) {
      if (next !== lastHapticIdxRef.current) {
        lastHapticIdxRef.current = next;
        hapticFor(times[next] ?? tMin);
      }
      onChange(next);
    }
    return true;
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (ownsArrowKeys(e.target) || !containerRef.current?.offsetParent) return;
      if (keyStepRef.current(e.key)) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const onDown = (e: React.PointerEvent) => {
    stopMomentum();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    // Die Abspielzeit kann seit dem letzten Seitenaufbau weitergerückt sein
    // (Tasten, Wiedergabe): immer von der tatsächlich gezeigten Zeit aus ziehen,
    // sonst springt die Karte beim Anfassen um einen Zeitschritt zurück.
    const live = playhead?.get();
    const startMs = typeof live === "number" ? Math.max(tMin, Math.min(tMax, live)) : motionMs;
    dragStartRef.current = { x: e.clientX, ms: startMs };
    velRef.current = 0;
    lastMoveRef.current = { x: e.clientX, t: performance.now() };
    setDragMs(startMs);
    if (isCoarsePointer()) haptic(6);
  };

  const snapAndEmit = (target: number) => {
    const best = nearestIndexForMs(target);
    if (best !== lastSentIdxRef.current) {
      lastSentIdxRef.current = best;
      onChange(best);
      if (best !== lastHapticIdxRef.current) {
        lastHapticIdxRef.current = best;
        hapticFor(times[best] ?? target);
      }
    }
    return best;
  };
  snapAndEmitRef.current = snapAndEmit;
  const onMove = (e: React.PointerEvent) => {
    if (!dragStartRef.current) return;
    const now = performance.now();
    const last = lastMoveRef.current;
    if (last) {
      const dt = now - last.t;
      if (dt > 4) {
        // px/ms -> Zeitachse ms pro Realzeit-ms (Ziehen nach links = vorwärts)
        const v = -(e.clientX - last.x) / dt;
        velRef.current = velRef.current * 0.8 + v * 0.2;
        lastMoveRef.current = { x: e.clientX, t: now };
      }
    } else {
      lastMoveRef.current = { x: e.clientX, t: now };
    }
    const dx = e.clientX - dragStartRef.current.x;
    const target = Math.max(
      tMin,
      Math.min(tMax, xToMs(msToX(dragStartRef.current.ms) - dx)),
    );
    pendingTargetRef.current = target;
    if (rafPendingRef.current !== null) return;
    rafPendingRef.current = requestAnimationFrame(() => {
      rafPendingRef.current = null;
      const t = pendingTargetRef.current;
      if (t === null) return;
      snapAndEmit(t);
      setDragMs(t);
      onScrubMs?.(t);
    });
  };

  const startMomentum = (fromMs: number) => {
    let ms = fromMs;
    let x = msToX(fromMs);
    let v = velRef.current;
    let prev = performance.now();
    const FRICTION = 0.95;
    // Schwelle: unter ~1 Sekunde Zeitachse pro Sekunde Realzeit ist der Schwung aus.
    const MIN_V = 0.02; // px pro ms
    momentumMsRef.current = ms;

    const finish = () => {
      momentumRafRef.current = null;
      momentumMsRef.current = null;
      velRef.current = 0;
      snapAndEmit(ms);
      setDragMs(null);
      onScrubMs?.(null);
    };

    const step = () => {
      const now = performance.now();
      const dt = Math.min(48, now - prev);
      prev = now;
      x += v * dt;
      ms = xToMs(Math.max(0, Math.min(totalWidth, x)));
      v *= Math.pow(FRICTION, dt / 16.67);
      momentumMsRef.current = ms;
      if (ms <= tMin) {
        ms = tMin;
        momentumMsRef.current = ms;
        finish();
        return;
      }
      if (ms >= tMax) {
        ms = tMax;
        momentumMsRef.current = ms;
        finish();
        return;
      }
      snapAndEmit(ms);
      setDragMs(ms);
      onScrubMs?.(ms);
      if (Math.abs(v) < MIN_V) {
        finish();
        return;
      }
      momentumRafRef.current = requestAnimationFrame(step);
    };
    momentumRafRef.current = requestAnimationFrame(step);
  };


  const onUp = (e: React.PointerEvent) => {
    const start = dragStartRef.current;
    dragStartRef.current = null;
    lastMoveRef.current = null;
    if (rafPendingRef.current !== null) {
      cancelAnimationFrame(rafPendingRef.current);
      rafPendingRef.current = null;
    }
    const lastTarget = pendingTargetRef.current;
    pendingTargetRef.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const from = lastTarget ?? dragMs ?? start?.ms ?? motionMs;
    if (Math.abs(velRef.current) > 0.1 && from > tMin && from < tMax) {
      startMomentum(from);
      return;
    }
    velRef.current = 0;
    setDragMs(null);
    onScrubMs?.(null);
  };


  return (
    <div data-weather-filmstrip className="select-none">
      {/* Bubble über fixer Mittellinie */}
      <div className={compact ? "relative h-7" : "relative h-9"}>
        <div className="pointer-events-none absolute bottom-0 left-1/2 flex -translate-x-1/2 flex-col items-center">
          <span
            ref={bubbleRef}
            className={`whitespace-nowrap rounded-md px-3 font-semibold text-white shadow-md ${compact ? "py-1 text-xs" : "py-1.5 text-[13px]"}`}
            style={{ background: color }}
          >
            {bubbleLabel}
          </span>
          <span
            className="h-0 w-0"
            style={{
              borderLeft: "6px solid transparent",
              borderRight: "6px solid transparent",
              borderTop: `6px solid ${color}`,
            }}
          />
        </div>
      </div>

      {/* Filmstreifen */}
      <div
        ref={containerRef}
        role="slider"
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={frames.length - 1}
        aria-valuenow={idx}
        tabIndex={0}
        aria-valuetext={formatBubble(new Date(times[idx] ?? tMin))}
        aria-keyshortcuts="ArrowLeft ArrowRight Home End"
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey) return;
          if (keyStepRef.current(e.key)) { e.preventDefault(); e.stopPropagation(); }
        }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        className={`relative h-[42px] cursor-grab touch-none overflow-hidden rounded-lg border border-neutral-200 bg-gradient-to-b from-neutral-50 to-neutral-100 shadow-inner outline-none transition-all duration-200 active:cursor-grabbing focus-visible:ring-2 ${
          dragging ? "bg-gradient-to-b from-neutral-100 to-white shadow-lg" : ""
        }`}
      >
        {/* Fixe Mittel-Linie */}
        <span
          className={`pointer-events-none absolute left-1/2 top-0 z-30 h-full -translate-x-1/2 bg-neutral-900/85 transition-all duration-200 ${
            dragging ? "w-[2px] bg-neutral-900" : "w-px"
          }`}
        />
        <span
          className={`pointer-events-none absolute left-1/2 top-0 z-30 -translate-x-1/2 rotate-45 transition-all duration-200 ${
            dragging ? "h-3 w-3" : "h-2 w-2"
          }`}
          style={{ background: color }}
        />

        {/* Scrollender Strip */}
        <div
          ref={stripRef}
          className="absolute inset-y-0 left-0 will-change-transform"
          style={{
            width: `${totalWidth}px`,
            transform: `translate3d(${translateX}px,0,0)`,
            transition: dragging || playing || playhead ? "none" : "transform 220ms cubic-bezier(.22,1,.36,1)",
          }}
        >
          {showMeasurementBand && (
            <div
              className="absolute bottom-0 top-5"
              style={{
                left: 0,
                width: measurementWidth,
                background: measurementColor,
                opacity: 0.6,
              }}
            />
          )}
          {showForecastBand && (() => {
            const splitX =
              bandMode === "measurement-forecast" && nowcastEndMs != null && nowcastEndMs > nowMs
                ? Math.max(forecastLeft, Math.min(totalWidth, msToX(nowcastEndMs)))
                : null;
            if (splitX == null) {
              return (
                <div
                  className="absolute bottom-0 top-5"
                  style={{ left: forecastLeft, width: forecastWidth, background: forecastColor, opacity: 0.68 }}
                />
              );
            }
            const ncW = splitX - forecastLeft;
            const mW = Math.max(0, totalWidth - splitX);
            return (
              <>
                <div
                  className="absolute bottom-0 top-5 overflow-hidden"
                  style={{ left: forecastLeft, width: ncW, background: forecastColor, opacity: 0.85 }}
                >
                  {ncW > 64 && (
                    <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[11px] font-bold leading-none tracking-wide text-white">
                      Nowcast
                    </span>
                  )}
                </div>
                <div
                  className="absolute bottom-0 top-5 overflow-hidden"
                  style={{
                    left: splitX,
                    width: mW,
                    background: `repeating-linear-gradient(135deg, ${forecastColor} 0 5px, color-mix(in srgb, ${forecastColor} 70%, black) 5px 9px)`,
                    opacity: 0.8,
                  }}
                >
                  {mW > 56 && (
                    <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-[11px] font-bold leading-none tracking-wide text-white">
                      Modell
                    </span>
                  )}
                </div>
                <span className="absolute bottom-0 top-5 w-[2px] -translate-x-1/2 bg-white" style={{ left: splitX }} />
              </>
            );
          })()}

          {/* 10-min-Ticks */}
          {ticks10.map((tk, i) => (
            <span
              key={`m10-${i}`}
              className="absolute top-[28px] h-2 w-px bg-white/75"
              style={{ left: tk.left }}
            />
          ))}

          {/* Stunden-Ticks + Labels */}
          {hours.map((h) => (
            <div key={`h-${h.ms}`} className="absolute top-0 h-full" style={{ left: h.left }}>
              {h.label && (
                <span className="absolute top-0.5 -translate-x-1/2 whitespace-nowrap text-[10px] font-semibold tabular-nums text-neutral-600">
                  {String(h.hour).padStart(2, "0")}:00
                </span>
              )}
              <span className="absolute bottom-0 top-5 w-px -translate-x-1/2 bg-neutral-900/40" />

            </div>
          ))}

          {/* Tageswechsel */}
          {dayBreaks.map((b) => (
            <span
              key={`db-${b.ms}`}
              className="absolute top-5 h-4 w-[2px] bg-neutral-900/70"
              style={{ left: b.left }}
            />
          ))}

          {/* "Jetzt"-Marker im Strip (nur wenn nowMs innerhalb liegt) */}
          {bandMode === "measurement-forecast" && nowLeft > 0 && nowLeft < totalWidth && (
            <span className="absolute top-4 h-6 w-[2px] bg-neutral-950" style={{ left: nowLeft }} />
          )}
        </div>
      </div>
    </div>
  );
}
