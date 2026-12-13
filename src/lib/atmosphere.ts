import type { LayerStation } from './dry-layer';
import { distanceKm } from './weather-overview';
/** Model sounding; pressure in hPa, temperatures in °C, wind in km/h. */
export type AirLevel = { p: number; z: number; t: number; rh: number; ws: number | null; wd: number | null };
export type AirHour = { time: number; levels: AirLevel[] };
export type AtmosphereData = { hours: AirHour[]; fetched: number };
export const AIR_PLACES = [
  { id: 'guettingen', name: 'Güttingen', lat: 47.603, lon: 9.279 },
  { id: 'romanshorn', name: 'Romanshorn', lat: 47.5656, lon: 9.3789 },
  { id: 'weinfelden', name: 'Weinfelden', lat: 47.5667, lon: 9.1067 },
  { id: 'stgallen', name: 'St. Gallen', lat: 47.4245, lon: 9.3767 },
] as const;
export const AIR_PRESSURES = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300];
export function dewpoint(t: number, rh: number): number | null {
  if (!Number.isFinite(t) || !Number.isFinite(rh) || rh <= 0 || rh > 100) return null;
  const g = Math.log(rh / 100) + 17.67 * t / (243.5 + t);
  return 243.5 * g / (17.67 - g);
}
/** Bolton equivalent potential temperature, Kelvin. Same constants as front_analysis.py. */
export function thetaE(t: number, rh: number, p: number): number | null {
  const td = dewpoint(t, rh); if (td === null || p <= 0) return null;
  const tk = t + 273.15, dk = td + 273.15;
  const e = rh / 100 * 6.112 * Math.exp(17.67 * t / (t + 243.5));
  if (e >= p || tk <= 0 || dk <= 0) return null;
  const r = 0.622 * e / (p - e);
  const tl = 1 / (1 / (dk - 56) + Math.log(tk / dk) / 800) + 56;
  const thl = tk * (1000 / (p - e)) ** (287.04 / 1005.7) * (tk / tl) ** (0.28 * r);
  return thl * Math.exp((3036 / tl - 1.78) * r * (1 + 0.448 * r));
}
/** Wet-bulb potential temperature (K), matching the pressure-chart calculation. */
export function thetaW(t: number, rh: number, p: number): number | null {
  const te = thetaE(t, rh, p); if (te === null) return null;
  const x = te / 273.15;
  const num = 7.101574 - 20.68208*x + 16.11182*x*x + 2.574631*x**3 - 5.205688*x**4;
  const den = 1 - 3.552497*x + 3.781782*x*x - 0.6899655*x**3 - 0.592934*x**4;
  return te - Math.exp(num / den);
}
export function atPressure(levels: AirLevel[], p: number): AirLevel | null {
  const exact = levels.find(l => l.p === p); if (exact) return exact;
  for (let i = 1; i < levels.length; i++) {
    const a = levels[i-1]!, b = levels[i]!;
    if (p < a.p && p > b.p) {
      const f = Math.log(a.p / p) / Math.log(a.p / b.p);
      const mix = (x: number, y: number) => x + (y-x)*f;
      let wd: number | null = null;
      if (a.wd !== null && b.wd !== null) wd = (a.wd + (((b.wd-a.wd+540)%360)-180)*f+360)%360;
      return { p, z: mix(a.z,b.z), t: mix(a.t,b.t), rh: mix(a.rh,b.rh), ws: a.ws !== null && b.ws !== null ? mix(a.ws,b.ws) : null, wd };
    }
  }
  return null;
}
/** No past hours; interpolated now only when the model brackets the current time. */
export function airFromNow(hours: AirHour[], now: number): AirHour[] {
  const future = hours.filter(h => h.time > now && h.time <= now + 48*3600000);
  const lo = hours.filter(h => h.time <= now).at(-1), hi = hours.find(h => h.time >= now);
  if (!lo || !hi) return [];
  if (lo.time === now) return [lo, ...future];
  const f = (now-lo.time)/(hi.time-lo.time);
  const levels = lo.levels.flatMap(a => {
    const b = hi.levels.find(l => l.p === a.p); if (!b) return [];
    const mix = (x:number,y:number) => x+(y-x)*f;
    return [{p:a.p,z:mix(a.z,b.z),t:mix(a.t,b.t),rh:mix(a.rh,b.rh),ws:a.ws !== null && b.ws !== null ? mix(a.ws,b.ws) : null,wd:a.wd !== null && b.wd !== null ? (a.wd+(((b.wd-a.wd+540)%360)-180)*f+360)%360 : null}];
  });
  return [{time:now,levels},...future];
}
export function zeroHeights(levels: AirLevel[]): number[] {
  return levels.slice(1).flatMap((b,i) => { const a=levels[i]!; return a.t*b.t<=0 && a.t!==b.t ? [a.z+(b.z-a.z)*(-a.t)/(b.t-a.t)] : []; });
}
export async function loadAtmosphere(place: typeof AIR_PLACES[number]): Promise<AtmosphereData> {
  const vars = AIR_PRESSURES.flatMap(p => ['temperature','relative_humidity','geopotential_height','wind_speed','wind_direction'].map(v => `${v}_${p}hPa`)).filter(v => v !== 'temperature_500hPa');
  const base = `https://api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}&models=icon_d2&forecast_hours=52&timeformat=unixtime&timezone=GMT&wind_speed_unit=kmh&hourly=surface_pressure,`;
  const docs = await Promise.all([vars.slice(0,30), vars.slice(30)].map(async v => {
    const res = await fetch(base+v.join(',')); if(!res.ok) throw new Error(`Höhendaten momentan nicht verfügbar (${res.status}).`);
    return await res.json() as {hourly: Record<string, (number|null)[]>};
  }));
  const h = {...docs[0]!.hourly,...docs[1]!.hourly};
  const hours = (h['time']??[]).flatMap((time,i):AirHour[] => {
    if(time===null) return [];
    const levels = AIR_PRESSURES.flatMap((p):AirLevel[] => {
      const t=h[`temperature_${p}hPa`]?.[i],rh=h[`relative_humidity_${p}hPa`]?.[i],z=h[`geopotential_height_${p}hPa`]?.[i];
      if(t==null||rh==null||z==null||!Number.isFinite(t)||!Number.isFinite(z)||dewpoint(t,rh)===null) return [];
      // ICON-D2 surface pressure excludes underground model levels.
      const ps=h['surface_pressure']?.[i]; if(ps!=null&&p>ps) return [];
      return [{p,t,rh,z,ws:h[`wind_speed_${p}hPa`]?.[i]??null,wd:h[`wind_direction_${p}hPa`]?.[i]??null}];
    });
    return levels.length>=3 ? [{time:time*1000,levels}] : [];
  });
  if(!hours.length) throw new Error('Für diesen Ort fehlen vollständige Höhendaten.');
  return {hours,fetched:Date.now()};
}

/** Nearby valid measurements, never a reconstructed radiosonde profile. */
export function airObservations(stations: LayerStation[], place: {lat:number;lon:number}, now:number) {
 return stations.filter(s=>s.temperature!=null && Number.isFinite(s.temperature) && dewpoint(s.temperature,s.humidity)!==null && s.t<=now && now-s.t<=45*60000)
  .map(station=>({station,distance:distanceKm(place.lat,place.lon,station)})).filter(s=>s.distance<=50).sort((a,b)=>a.distance-b.distance);
}
