import type { SectionData } from './snowcast-data';
import type { Sample } from './snowcast';
import { airFromNow, type AirHour, type AtmosphereData } from './atmosphere';
import { PRESET_ROUTES, haversineKm, sampleStops, type LatLon } from './snowcast';
const ravensburg = { lat: 47.781, lon: 9.612, name: 'Ravensburg' };
const munich = { lat: 48.137, lon: 11.575, name: 'München' };
/** Private presets only; public SnowCast routes are never mutated. */
export const AIR_ROUTES = PRESET_ROUTES.map(r => ({ ...r,
  label: r.id === 'schweiz' ? 'West–Ost: Genf – Romanshorn – Ravensburg – München' : r.id === 'tessin' ? 'Süd–Nord: Lugano – Romanshorn – Ravensburg' : r.id === 'see' ? 'Bodensee: Stein am Rhein – Bregenz' : r.label,
  points: r.id === 'schweiz' ? [...r.points, ravensburg, munich] : r.id === 'tessin' ? [...r.points, ravensburg] : r.id === 'see' ? [...r.points, { lat: 47.503, lon: 9.747, name: 'Bregenz' }] : r.points,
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
export function sectionSnow(data: AtmosphereData[], samples: Sample[]): SectionData {
  const hours = (data[0]?.hours ?? []).flatMap(h => {
    const columns = samples.flatMap((sample,i) => {
      const a=data[i]?.hours.find(a=>a.time===h.time), s=a?.surface;
      if(!a || !s) return [];
      return [{sample,ground:s.z,t2:s.t,rh2:Math.max(1,Math.min(100,100*Math.exp(17.67*s.td/(s.td+243.5)-17.67*s.t/(s.t+243.5)))),precip:s.precip,snow:s.snow??null,levels:[{z:s.z,t:s.t,rh:Math.max(1,Math.min(100,100*Math.exp(17.67*s.td/(s.td+243.5)-17.67*s.t/(s.t+243.5)))),ws:s.ws??0,wd:s.wd??0},...a.levels.map(l=>({z:l.z,t:l.t,rh:l.rh,ws:l.ws??0,wd:l.wd??0}))].sort((a,b)=>a.z-b.z)}];
    });
    return columns.length===samples.length?[{time:new Date(h.time).toISOString(),columns}]:[];
  });
  return {hours,upperModel:'ICON-D2',surfaceModel:'ICON-D2'};
}

/** Keep endpoints and the approved reference places; labels never overlap in one row. */
export function sectionLabels(marks: {km:number;name:string}[], total: number, width: number, plain: boolean) {
  const placed: {mark: {km:number;name:string}; row:number; left:number; right:number}[]=[];
  const priority=(name:string)=>name==='Romanshorn'?1:name==='Ravensburg'?2:name==='Bern'||name==='Zürich'?3:4;
  const candidates=marks.map((mark,i)=>({mark,i,rank:i===0||i===marks.length-1?0:priority(mark.name)})).sort((a,b)=>a.rank-b.rank||a.i-b.i);
  for(const {mark,i} of candidates) {
    const size=mark.name.length*(plain?11:7), center=mark.km/Math.max(1,total)*width;
    const left=i===0?0:i===marks.length-1?width-size:center-size/2, right=left+size;
    const row=[0,1].find(row=>placed.every(p=>p.row!==row||left>p.right+10||right<p.left-10));
    if(row!==undefined)placed.push({mark,row,left,right});
  }
  return placed.sort((a,b)=>a.mark.km-b.mark.km);
}
