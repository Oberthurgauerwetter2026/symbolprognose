import type { SectionData } from './snowcast-data';
import type { Sample } from './snowcast';
import type { FlowField } from '@/components/snowcast/wind-flow';
import { sectionWind } from './snowcast-view';
import { airFromNow, type AirHour, type AtmosphereData } from './atmosphere';
import { PRESET_ROUTES, haversineKm, sampleStops, type LatLon } from './snowcast';
const como = { lat: 45.8081, lon: 9.0852, name: 'Como' };
const ravensburg = { lat: 47.781, lon: 9.612, name: 'Ravensburg' };
const ulm = { lat: 48.4011, lon: 9.9876, name: 'Ulm' };
const munich = { lat: 48.137, lon: 11.575, name: 'München' };
/** Private presets only; public SnowCast routes are never mutated. */
export const AIR_ROUTES = PRESET_ROUTES.map(r => ({ ...r,
  label: r.id === 'schweiz' ? 'West–Ost: Genf – Romanshorn – Ravensburg – München' : r.id === 'tessin' ? 'Süd–Nord: Como – Lugano – Romanshorn – Ravensburg – Ulm' : r.id === 'see' ? 'Bodensee: Stein am Rhein – Bregenz' : r.label,
  points: r.id === 'schweiz' ? [...r.points, ravensburg, munich] : r.id === 'tessin' ? [como, ...r.points, ravensburg, ulm] : r.id === 'see' ? [...r.points, { lat: 47.503, lon: 9.747, name: 'Bregenz' }] : r.points,
}));
export const airSamples = (points: LatLon[]) => sampleStops(points, 25, 20);
export function routeMarks(points: LatLon[]) {
  let km = 0;
  return points.map((p, i) => { if(i) km += haversineKm(points[i-1]!, p); return { km, name: p.name ?? '', via: p.via }; }).filter(p => !p.via);
}
/** Interpolate only inside each column's real horizon; never invent missing coverage. */
export function sectionAt(data: AtmosphereData[], time: number): (AirHour | null)[] {
  return data.map(d => airFromNow(d.hours, time)[0] ?? null);
}

/** Snow uses the same downloaded model fields, not an extra route forecast. */
export function sectionSnow(data: AtmosphereData[], samples: Sample[], model = 'ICON-D2'): SectionData {
  const hours = (data[0]?.hours ?? []).flatMap(h => {
    const columns = samples.flatMap((sample,i) => {
      const a=data[i]?.hours.find(a=>a.time===h.time), s=a?.surface;
      if(!a || !s) return [];
      return [{sample,ground:s.z,t2:s.t,rh2:Math.max(1,Math.min(100,100*Math.exp(17.67*s.td/(s.td+243.5)-17.67*s.t/(s.t+243.5)))),precip:s.precip,snow:s.snow??null,levels:[{z:s.z,t:s.t,rh:Math.max(1,Math.min(100,100*Math.exp(17.67*s.td/(s.td+243.5)-17.67*s.t/(s.t+243.5)))),ws:s.ws??0,wd:s.wd??0},...a.levels.map(l=>({z:l.z,t:l.t,rh:l.rh,ws:l.ws??0,wd:l.wd??0}))].sort((a,b)=>a.z-b.z)}];
    });
    return columns.length===samples.length?[{time:new Date(h.time).toISOString(),columns}]:[];
  });
  return {hours,upperModel:model,surfaceModel:model};
}

/** Normalized horizontal route window [0..1] shared across spatial tiles for synchronized zooming. */
export type RouteWindow = { start: number; end: number };
export const FULL_WINDOW: RouteWindow = { start: 0, end: 1 };
export function zoomRouteWindow(win: RouteWindow, factor: number, focus = 0.5, maxZoom = 8): RouteWindow {
  const cur = Math.max(1 / maxZoom, Math.min(1, win.end - win.start));
  const span = Math.min(1, Math.max(1 / maxZoom, cur / factor)), f = Math.min(1, Math.max(0, focus));
  const start = Math.max(0, Math.min(1 - span, win.start + f * cur - f * span));
  return { start, end: start + span };
}
export function panRouteWindow(win: RouteWindow, deltaFrac: number): RouteWindow {
  const span = win.end - win.start, start = Math.max(0, Math.min(1 - span, win.start + deltaFrac * span));
  return { start, end: start + span };
}

/** Keep endpoints and the approved reference places; zooming in reveals intermediate stops without overlaps. */
export function sectionLabels(marks: {km:number;name:string}[], total: number, width: number, plain: boolean, win: RouteWindow = FULL_WINDOW) {
  const km0 = win.start * total, km1 = win.end * total, span = Math.max(1, km1 - km0);
  const visible = marks.filter(m => m.km >= km0 - span * 0.01 && m.km <= km1 + span * 0.01);
  const placed: {mark: {km:number;name:string}; row:number; left:number; right:number; anchor:'start'|'middle'|'end'}[]=[];
  const priority=(name:string)=>name==='Romanshorn'?1:name==='Ravensburg'?2:name==='Bern'||name==='Zürich'||name==='Lugano'||name==='Chur'?3:4;
  const candidates=visible.map((mark,i)=>({mark,i,rank:i===0||i===visible.length-1?0:priority(mark.name)})).sort((a,b)=>a.rank-b.rank||a.i-b.i);
  for(const {mark,i} of candidates) {
    const size=mark.name.length*(plain?11:7), center=(mark.km-km0)/span*width;
    const anchor: 'start'|'middle'|'end' = center < size * 0.55 ? 'start' : center > width - size * 0.55 ? 'end' : 'middle';
    const left = anchor === 'start' ? Math.max(0, center) : anchor === 'end' ? Math.min(width - size, center - size) : center - size / 2;
    const right = left + size;
    const row=[0,1].find(row=>placed.every(p=>p.row!==row||left>p.right+10||right<p.left-10));
    if(row!==undefined)placed.push({mark,row,left,right,anchor});
  }
  return placed.sort((a,b)=>a.mark.km-b.mark.km);
}

/** Build a SnowCast-compatible wind particle field for the visible route window and height range. */
export function buildAirFlowField(columns: (AirHour | null)[], samples: Sample[], surface: { km: number; z: number }[], km0: number, km1: number, top: number, plotH: number, plotW = plotH * 2.4): FlowField | null {
  if (samples.length < 2 || plotH <= 0 || km1 <= km0) return null;
  const NX = 64, NY = 36, along = new Float32Array(NX * NY), temperature = new Float32Array(NX * NY), speed = new Float32Array(NX * NY), groundY = new Float32Array(NX), slope = new Float32Array(NX);
  const bearings = samples.map((s, i) => {
    const a = samples[Math.max(0, i - 1)]!, b = samples[Math.min(samples.length - 1, i + 1)]!;
    const dLon = (b.lon - a.lon) * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180), dLat = b.lat - a.lat;
    return (Math.atan2(dLon, dLat) * 180 / Math.PI + 360) % 360;
  });
  const levelsOf = columns.map((h, i) => {
    if (!h) return [] as { z: number; u: number; t: number; s: number }[];
    const br = bearings[i]!, pts: { z: number; u: number; t: number; s: number }[] = [];
    if (h.surface && h.surface.ws !== null && h.surface.wd !== null) pts.push({ z: h.surface.z, u: sectionWind(h.surface.ws, h.surface.wd, br), t: h.surface.t, s: h.surface.ws });
    for (const l of h.levels) if (l.ws !== null && l.wd !== null) pts.push({ z: l.z, u: sectionWind(l.ws, l.wd, br), t: l.t, s: l.ws });
    return pts.sort((a, b) => a.z - b.z);
  });
  const atZ = (pts: { z: number; u: number; t: number; s: number }[], z: number) => {
    if (!pts.length) return { u: NaN, t: NaN, s: NaN };
    if (z <= pts[0]!.z) return pts[0]!;
    for (let k = 1; k < pts.length; k++) if (z <= pts[k]!.z) { const a = pts[k - 1]!, b = pts[k]!, f = b.z > a.z ? (z - a.z) / (b.z - a.z) : 0; return { u: a.u + (b.u - a.u) * f, t: a.t + (b.t - a.t) * f, s: a.s + (b.s - a.s) * f }; }
    return pts.at(-1)!;
  };
  let si = 0, ti = 0;
  for (let ix = 0; ix < NX; ix++) {
    const km = km0 + (km1 - km0) * ix / (NX - 1);
    while (si < samples.length - 2 && samples[si + 1]!.km < km) si++;
    const s0 = samples[si]!, s1 = samples[si + 1]!, fx = s1.km > s0.km ? Math.max(0, Math.min(1, (km - s0.km) / (s1.km - s0.km))) : 0;
    while (ti < surface.length - 2 && (surface[ti + 1]?.km ?? Infinity) < km) ti++;
    const g0 = surface[ti], g1 = surface[Math.min(surface.length - 1, ti + 1)];
    const gz = g0 && g1 ? g0.z + (g1.z - g0.z) * (g1.km > g0.km ? Math.max(0, Math.min(1, (km - g0.km) / (g1.km - g0.km))) : 0) : 0;
    groundY[ix] = plotH * (1 - gz / top);
    for (let iy = 0; iy < NY; iy++) {
      const z = top * (1 - iy / (NY - 1)), a = atZ(levelsOf[si]!, z), b = atZ(levelsOf[si + 1]!, z);
      along[iy * NX + ix] = a.u + (b.u - a.u) * fx;
      temperature[iy * NX + ix] = a.t + (b.t - a.t) * fx;
      speed[iy * NX + ix] = a.s + (b.s - a.s) * fx;
    }
  }
  // Smooth terrain only for particle deflection slope; exact groundY keeps collision aligned with the drawn relief.
  const smoothY = new Float32Array(NX), sigma = 2.5, dxPx = Math.max(1, plotW / (NX - 1));
  for (let ix = 0; ix < NX; ix++) {
    let sum = 0, weight = 0;
    for (let k = Math.max(0, ix - 6); k <= Math.min(NX - 1, ix + 6); k++) {
      const d = (k - ix) / sigma, w = Math.exp(-0.5 * d * d);
      sum += groundY[k]! * w; weight += w;
    }
    smoothY[ix] = sum / weight;
  }
  for (let ix = 0; ix < NX; ix++) {
    const l = Math.max(0, ix - 1), r = Math.min(NX - 1, ix + 1);
    slope[ix] = (smoothY[r]! - smoothY[l]!) / Math.max(1, (r - l) * dxPx);
  }
  return { nx: NX, ny: NY, along, temperature, speed, groundY, slope, mPerPx: top / plotH };
}
