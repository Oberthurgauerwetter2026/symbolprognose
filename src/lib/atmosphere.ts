import type { LayerStation } from './dry-layer';
import { distanceKm } from './weather-overview';
/** Model sounding; pressure in hPa, temperatures in °C, wind in km/h. */
export type AirLevel = { p: number; z: number; t: number; rh: number; ws: number | null; wd: number | null; /** Cloud cover in %, derived by the provider from humidity. */ cc?: number | null };
/** Model values at the ground of the model column (2 m / 10 m), never a station measurement. */
export type AirSurface = { snow?: number | null; p: number; z: number; t: number; td: number; ws: number | null; wd: number | null; gust: number | null; precip: number | null; cape: number | null; cin: number | null; low: number | null; mid: number | null; high: number | null };
export type AirHour = { time: number; levels: AirLevel[]; surface?: AirSurface };
export type AtmosphereData = { hours: AirHour[]; fetched: number };
export const AIR_PLACES = [
  { id: 'guettingen', name: 'Güttingen', lat: 47.603, lon: 9.279 },
  { id: 'romanshorn', name: 'Romanshorn', lat: 47.5656, lon: 9.3789 },
  { id: 'weinfelden', name: 'Weinfelden', lat: 47.5667, lon: 9.1067 },
  { id: 'stgallen', name: 'St. Gallen', lat: 47.4245, lon: 9.3767 },
] as const;
/** Models of the analysis: `horizon` = hours shown from now, `request` = hours asked for so the whole run arrives. */
export const AIR_MODELS = {
  icon_d2: { label: 'ICON-D2', range: '48 h', horizon: 48, request: 52 },
  icon_eu: { label: 'ICON-EU', range: '5 Tage', horizon: 120, request: 121 },
} as const;
export type AirModel = keyof typeof AIR_MODELS;
export const AIR_PRESSURES = [1000, 975, 950, 925, 900, 850, 800, 700, 600, 500, 400, 300, 250, 200];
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
      return { p, z: mix(a.z,b.z), t: mix(a.t,b.t), rh: mix(a.rh,b.rh), ws: a.ws !== null && b.ws !== null ? mix(a.ws,b.ws) : null, wd, cc: a.cc != null && b.cc != null ? mix(a.cc,b.cc) : null };
    }
  }
  return null;
}
/** No past hours; interpolated now only when the model brackets the current time. */
export function airFromNow(hours: AirHour[], now: number, horizon = 48): AirHour[] {
  const future = hours.filter(h => h.time > now && h.time <= now + horizon*3600000);
  const lo = hours.filter(h => h.time <= now).at(-1), hi = hours.find(h => h.time >= now);
  if (!lo || !hi) return [];
  if (lo.time === now) return [lo, ...future];
  const f = (now-lo.time)/(hi.time-lo.time);
  const turn = (a:number|null,b:number|null) => a !== null && b !== null ? (a+(((b-a+540)%360)-180)*f+360)%360 : null;
  const levels = lo.levels.flatMap(a => {
    const b = hi.levels.find(l => l.p === a.p); if (!b) return [];
    const mix = (x:number,y:number) => x+(y-x)*f;
    return [{p:a.p,z:mix(a.z,b.z),t:mix(a.t,b.t),rh:mix(a.rh,b.rh),ws:a.ws !== null && b.ws !== null ? mix(a.ws,b.ws) : null,wd:turn(a.wd,b.wd),cc:a.cc != null && b.cc != null ? mix(a.cc,b.cc) : null}];
  });
  const s = lo.surface, e = hi.surface;
  if (!s || !e) return [{time:now,levels},...future];
  const mix = (x:number,y:number) => x+(y-x)*f, soft = (x:number|null,y:number|null) => x !== null && y !== null ? mix(x,y) : null;
  // Precipitation is an hourly sum and stays the sum of the running hour.
  const surface: AirSurface = {p:mix(s.p,e.p),z:s.z,t:mix(s.t,e.t),td:mix(s.td,e.td),ws:soft(s.ws,e.ws),wd:turn(s.wd,e.wd),gust:soft(s.gust,e.gust),precip:e.precip,snow:e.snow ?? null,cape:soft(s.cape,e.cape),cin:soft(s.cin,e.cin),low:soft(s.low,e.low),mid:soft(s.mid,e.mid),high:soft(s.high,e.high)};
  return [{time:now,levels,surface},...future];
}
/** Cloud cover in eighths as observers report it: 0/8 only for a clear sky, 8/8 only for a closed deck. */
export function okta(cover: number | null): number | null {
  if (cover === null || !Number.isFinite(cover)) return null;
  if (cover <= 0) return 0;
  if (cover >= 100) return 8;
  return Math.min(7, Math.max(1, Math.round(cover / 12.5)));
}
/** Share (0–1) of a level's layer that a drawn cloud fills; below 10 % cover nothing is drawn. */
export const cloudThickness = (cover: number | null) => cover === null || cover < 10 ? 0 : Math.min(1, (cover - 10) / 80);
export function zeroHeights(levels: AirLevel[]): number[] {
  return levels.slice(1).flatMap((b,i) => { const a=levels[i]!; return a.t*b.t<=0 && a.t!==b.t ? [a.z+(b.z-a.z)*(-a.t)/(b.t-a.t)] : []; });
}
const LEVEL_VARS = ['temperature','relative_humidity','geopotential_height','wind_speed','wind_direction','cloud_cover'];
const SURFACE_VARS = ['surface_pressure','temperature_2m','dew_point_2m','wind_speed_10m','wind_direction_10m','wind_gusts_10m','precipitation','snowfall','cape','convective_inhibition','cloud_cover_low','cloud_cover_mid','cloud_cover_high'];
export async function loadAtmosphere(place: { lat: number; lon: number }, model: AirModel = 'icon_d2'): Promise<AtmosphereData> {
  return (await loadAtmospherePoints([place], model))[0]!;
}
/** One selected route, one complete variable package; never fetch a model per tile. */
export async function loadAtmospherePoints(points: { lat: number; lon: number }[], model: AirModel = 'icon_d2'): Promise<AtmosphereData[]> {
  const vars = [...SURFACE_VARS, ...AIR_PRESSURES.flatMap(p => LEVEL_VARS.map(v => `${v}_${p}hPa`))];
  const base = `https://api.open-meteo.com/v1/forecast?latitude=${points.map(p => p.lat.toFixed(4)).join(',')}&longitude=${points.map(p => p.lon.toFixed(4)).join(',')}&models=${model}&forecast_hours=${AIR_MODELS[model].request}&timeformat=unixtime&timezone=GMT&wind_speed_unit=kmh&hourly=`;
  type Doc = { elevation?: number; hourly: Record<string, (number|null)[]> };
  const res = await fetch(base+vars.join(',')); if(!res.ok) throw new Error(`Höhendaten momentan nicht verfügbar (${res.status}).`);
  const json = await res.json() as Doc | Doc[];
  const docs = Array.isArray(json) ? json : [json];
  if (docs.length !== points.length) throw new Error('Unvollständige Höhendaten für die Strecke.');
  const fetched = Date.now();
  return points.map((_, i) => {
    const doc = docs[i]!;
    const times = docs[0]!.hourly['time'];
    if (!times || JSON.stringify(doc.hourly['time']) !== JSON.stringify(times)) throw new Error('Die Höhendaten enthalten unterschiedliche Zeitachsen.');
    return { hours: airHours(doc.hourly, doc.elevation ?? null), fetched };
  });
}
/** Hours from the provider's columns; levels below the model ground and incomplete levels are left out. */
export function airHours(h: Record<string, (number|null)[]>, elevation: number | null): AirHour[] {
  const at = (key: string, i: number) => { const v = h[key]?.[i]; return v != null && Number.isFinite(v) ? v : null; };
  const hours = (h['time']??[]).flatMap((time,i):AirHour[] => {
    if(time===null) return [];
    const ps = at('surface_pressure', i);
    const levels = AIR_PRESSURES.flatMap((p):AirLevel[] => {
      const t=at(`temperature_${p}hPa`,i),rh=at(`relative_humidity_${p}hPa`,i),z=at(`geopotential_height_${p}hPa`,i);
      if(t===null||rh===null||z===null||dewpoint(t,rh)===null) return [];
      // The model's surface pressure excludes underground model levels.
      if(ps!==null&&p>ps) return [];
      return [{p,t,rh,z,ws:at(`wind_speed_${p}hPa`,i),wd:at(`wind_direction_${p}hPa`,i),cc:at(`cloud_cover_${p}hPa`,i)}];
    });
    if(levels.length<3) return [];
    const t2=at('temperature_2m',i),td=at('dew_point_2m',i);
    if(ps===null||t2===null||td===null||elevation===null) return [{time:time*1000,levels}];
    const surface: AirSurface = {p:ps,z:elevation,t:t2,td:Math.min(td,t2),ws:at('wind_speed_10m',i),wd:at('wind_direction_10m',i),gust:at('wind_gusts_10m',i),precip:at('precipitation',i),snow:at('snowfall',i),cape:at('cape',i),cin:at('convective_inhibition',i),low:at('cloud_cover_low',i),mid:at('cloud_cover_mid',i),high:at('cloud_cover_high',i)};
    return [{time:time*1000,levels,surface}];
  });
  if(!hours.length) throw new Error('Für diesen Ort fehlen vollständige Höhendaten.');
  return hours;
}
const ramp = (stops: readonly (readonly [number, readonly [number, number, number]])[], v: number): [number, number, number] => {
  const first = stops[0]!, last = stops[stops.length-1]!;
  if (!(v > first[0])) return [...first[1]]; if (v >= last[0]) return [...last[1]];
  const i = stops.findIndex(s => v <= s[0]), a = stops[i-1]!, b = stops[i]!, f = (v-a[0])/(b[0]-a[0]);
  return [0,1,2].map(k => Math.round(a[1][k]!+(b[1][k]!-a[1][k]!)*f)) as [number, number, number];
};
export const SPEED_STOPS = [[0,[51,65,85]],[15,[45,125,150]],[30,[52,168,110]],[50,[214,200,60]],[75,[240,140,40]],[100,[226,60,50]],[140,[200,60,190]],[200,[240,200,255]]] as const;
export const HUMIDITY_STOPS = [[10,[150,96,52]],[35,[196,160,110]],[55,[120,128,134]],[70,[90,160,130]],[85,[40,150,170]],[95,[40,100,200]],[100,[30,60,160]]] as const;
/** Wind speed in km/h to colour. */
/** Classic chart colours for the temperature section (violet cold, green around freezing, red warm). */
export const TEMP_STOPS = [[-65,[60,0,75]],[-50,[150,0,150]],[-40,[250,0,250]],[-30,[140,0,225]],[-20,[60,25,225]],[-15,[0,95,255]],[-10,[0,200,255]],[-5,[0,215,130]],[0,[135,230,45]],[5,[255,235,45]],[10,[255,170,35]],[15,[255,100,35]],[20,[220,35,35]],[30,[150,0,60]]] as const;
/** Theta-ps (θe) in °C (−9 to +81 °C, 3 °C steps like wetter3): magenta/violet cold, blue/cyan cool, green mild, yellow/orange/red warm. */
export const THETA_STOPS = [[-9,[130,0,120]],[-3,[215,0,215]],[0,[175,0,240]],[6,[110,0,235]],[12,[15,45,245]],[18,[0,130,255]],[24,[0,220,255]],[30,[0,215,165]],[36,[0,210,75]],[42,[135,235,20]],[45,[255,245,0]],[51,[255,195,0]],[57,[255,125,0]],[63,[240,55,0]],[69,[195,15,25]],[75,[150,0,55]],[81,[215,35,145]]] as const;
export const thetaRgb = (t: number) => ramp(THETA_STOPS, t);
export const airTempRgb = (t: number) => ramp(TEMP_STOPS, t);
export const speedRgb = (kmh: number) => ramp(SPEED_STOPS, kmh);
/** Wind speed colours for moving particles on a dark sky: same order as the wind scale, but bright from the weakest wind on. */
export const FLOW_SPEED_STOPS = [[0,[170,226,236]],[15,[90,222,214]],[30,[110,232,120]],[50,[244,228,70]],[75,[255,160,50]],[100,[255,86,70]],[140,[242,96,224]],[200,[252,220,255]]] as const;
export const flowSpeedRgb = (kmh: number) => ramp(FLOW_SPEED_STOPS, kmh);
/** Relative humidity in % to colour: brown dry, blue moist. */
export const humidityRgb = (rh: number) => ramp(HUMIDITY_STOPS, rh);
const COMPASS = ['N','NO','O','SO','S','SW','W','NW'];
export const compass = (deg: number) => COMPASS[Math.round((((deg%360)+360)%360)/45)%8]!;

/** Left/right arrows move the shared model cursor by one hour, wrapping like the time-bar buttons. */
export function airArrowStep(key: string, index: number, count: number): number | null {
  if (count < 1 || (key !== 'ArrowLeft' && key !== 'ArrowRight')) return null;
  return (index + (key === 'ArrowLeft' ? -1 : 1) + count) % count;
}

/** Nearby valid measurements, never a reconstructed radiosonde profile. */
export function airObservations(stations: LayerStation[], place: {lat:number;lon:number}, now:number) {
 return stations.filter(s=>s.temperature!=null && Number.isFinite(s.temperature) && dewpoint(s.temperature,s.humidity)!==null && s.t<=now && now-s.t<=45*60000)
  .map(station=>({station,distance:distanceKm(place.lat,place.lon,station)})).filter(s=>s.distance<=50).sort((a,b)=>a.distance-b.distance);
}
