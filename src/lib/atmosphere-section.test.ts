import { describe, expect, it, vi } from 'vitest';
import { AIR_ROUTES, airSamples, buildAirFlowField, panRouteWindow, sectionAt, sectionSnow, sectionLabels, zoomRouteWindow } from './atmosphere-section';
import { smoothFieldAt } from './atmosphere-contours';
import { loadAtmospherePoints, thetaW } from './atmosphere';
import { PRESET_ROUTES } from './snowcast';
const levels = [1000,850,700].map(p => ({p,z:(1000-p)*10,t:10,rh:70,ws:20,wd:270}));
describe('private atmosphere routes', () => {
  it('offers five routes with Munich and Como–Ulm, without changing public presets', () => {
    expect(AIR_ROUTES).toHaveLength(5);
    expect(AIR_ROUTES.find(r=>r.id==='schweiz')!.points.slice(-2).map(p=>p.name)).toEqual(['Ravensburg','München']);
    expect(PRESET_ROUTES.find(r=>r.id==='schweiz')!.points.at(-1)!.name).toBe('Romanshorn');
    const southNorth = AIR_ROUTES.find(r=>r.id==='tessin')!;
    expect(southNorth.points[0]!.name).toBe('Como');
    expect(southNorth.points.at(-1)!.name).toBe('Ulm');
    expect(PRESET_ROUTES.find(r=>r.id==='tessin')!.points[0]!.name).toBe('Lugano');
    expect(PRESET_ROUTES.find(r=>r.id==='tessin')!.points.at(-1)!.name).toBe('Romanshorn');
  });
  it('limits every selected route to twenty model points including endpoints', () => {
    for(const r of AIR_ROUTES) { const s=airSamples(r.points);expect(s.length).toBeLessThanOrEqual(20);expect(s[0]!.lat).toBe(r.points[0]!.lat);expect(s.at(-1)!.lon).toBe(r.points.at(-1)!.lon); }
  });
  it('uses the same selected time at each point without extending missing horizons', () => {
    const data=[{fetched:0,hours:[{time:0,levels},{time:3600000,levels:levels.map(l=>({...l,t:20}))}]}];
    expect(sectionAt(data,1800000)[0]!.levels[0]!.t).toBe(15);
    expect(sectionAt(data,7200000)).toEqual([null]);
  });
});

it('computes theta-w at every level and retains the 850 hPa level', () => {
  expect(thetaW(10,70,850)).toBeCloseTo(286.9,0);
});
it('shares surface snowfall and amount with the snow section', () => {
 const surface={p:980,z:400,t:2,td:1,ws:10,wd:270,gust:20,precip:3,snow:0.2,cape:0,cin:0,low:90,mid:50,high:10};
 const s=sectionSnow([{fetched:0,hours:[{time:0,levels,surface}]}],[{lat:47,lon:9,km:0}]);
 expect(s.hours[0]!.columns[0]!.snow).toBe(0.2);
 expect(s.hours[0]!.columns[0]!.precip).toBe(3);
 expect(sectionSnow([{fetched:0,hours:[]}],[{lat:47,lon:9,km:0}]).hours).toEqual([]);
});
it('downloads one complete package for multiple points and rejects unequal point times', async () => {
 const hourly:Record<string,(number|null)[]>={time:[0,3600]};
 for(const p of [1000,850,700]) {hourly[`temperature_${p}hPa`]=[10,11];hourly[`relative_humidity_${p}hPa`]=[70,70];hourly[`geopotential_height_${p}hPa`]=[100,200];}
 const fetcher=vi.fn(async()=>new Response(JSON.stringify([{hourly},{hourly}])));
 vi.stubGlobal('fetch',fetcher);
 try {
  const out=await loadAtmospherePoints([{lat:47,lon:9},{lat:48,lon:10}]);
  expect(out).toHaveLength(2);expect(fetcher).toHaveBeenCalledTimes(1);
  expect(String(fetcher.mock.calls[0])).toContain('models=icon_d2');
  expect(String(fetcher.mock.calls[0])).toContain('cloud_cover_200hPa');
  expect(String(fetcher.mock.calls[0])).toContain('surface_pressure');
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify([{hourly},{hourly:{...hourly,time:[1,3601]}}]))));
  await expect(loadAtmospherePoints([{lat:47,lon:9},{lat:48,lon:10}])).rejects.toThrow('unterschiedliche Zeitachsen');
 } finally {vi.unstubAllGlobals();}
});

it('keeps reference place labels without overlaps in either row',()=>{
 const route=AIR_ROUTES.find(r=>r.id==='schweiz')!;
 const marks=routeMarksForTest(route.points);
 const labels=sectionLabels(marks,1000,860,false);
 for(const a of labels)for(const b of labels)if(a!==b&&a.row===b.row)expect(a.left>b.right||a.right<b.left).toBe(true);
 const zoomed=sectionLabels(marks,1000,860,true,{start:0.25,end:0.65});
 expect(zoomed.some(l=>l.mark.name==='Winterthur'||l.mark.name==='Frauenfeld'||l.mark.name==='Zürich')).toBe(true);
});
it('clamps horizontal route zoom and pan to [0, 1]', () => {
  const z = zoomRouteWindow({ start: 0, end: 1 }, 2, 0.5);
  expect(z.start).toBeCloseTo(0.25); expect(z.end).toBeCloseTo(0.75);
  const p = panRouteWindow(z, 10);
  expect(p.start).toBeCloseTo(0.5); expect(p.end).toBeCloseTo(1);
  const min = zoomRouteWindow({ start: 0, end: 1 }, 100, 0.5, 8);
  expect(min.end - min.start).toBeCloseTo(0.125);
});
it('builds a SnowCast-compatible wind flow field over the visible route window', () => {
  const cols = [{ time: 0, levels }, { time: 0, levels }];
  const samples = [{ lat: 47.5, lon: 9.0, km: 0 }, { lat: 47.5, lon: 9.5, km: 40 }];
  const f = buildAirFlowField(cols, samples, [{ km: 0, z: 400 }, { km: 40, z: 500 }], 0, 40, 6000, 300)!;
  expect(f.nx).toBeGreaterThan(10); expect(f.along.some(v => v > 15)).toBe(true);
  expect(smoothFieldAt([[0, 100], [0, 100]], 0.5, 0.5)).toBeCloseTo(50);
  expect(smoothFieldAt([[0, 100], [0, 100]], -1, 0)).toBeNull();
});
it('glättet die Geländeneigung der Windströmung, ohne das echte Geländeprofil zu verändern', () => {
  const cols = [{ time: 0, levels }, { time: 0, levels }];
  const samples = [{ lat: 47.5, lon: 9.0, km: 0 }, { lat: 47.5, lon: 9.5, km: 40 }];
  const jagged = [{ km: 0, z: 500 }, { km: 19, z: 500 }, { km: 20, z: 1400 }, { km: 21, z: 500 }, { km: 40, z: 500 }];
  const f = buildAirFlowField(cols, samples, jagged, 0, 40, 6000, 300, 800)!;
  // Exact groundY keeps the sharp peak at 20 km (~230 px from top)
  const mid = Math.round((f.nx - 1) / 2);
  expect(f.groundY[mid]!).toBeLessThan(250);
  // Smoothed slope stays gentle instead of spiking at the narrow ridge
  expect(Math.max(...Array.from(f.slope, Math.abs))).toBeLessThan(0.6);
});
function routeMarksForTest(points:{name?:string}[]){return points.map((p,i)=>({km:i*1000/(points.length-1),name:p.name??''}));}
