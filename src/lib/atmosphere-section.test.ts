import { describe, expect, it, vi } from 'vitest';
import { AIR_ROUTES, airSamples, sectionAt, sectionSnow, sectionLabels } from './atmosphere-section';
import { loadAtmospherePoints, thetaW } from './atmosphere';
import { PRESET_ROUTES } from './snowcast';
const levels = [1000,850,700].map(p => ({p,z:(1000-p)*10,t:10,rh:70,ws:20,wd:270}));
describe('private atmosphere routes', () => {
  it('offers five routes with Ravensburg and Munich, without changing public presets', () => {
    expect(AIR_ROUTES).toHaveLength(5);
    expect(AIR_ROUTES.find(r=>r.id==='schweiz')!.points.slice(-2).map(p=>p.name)).toEqual(['Ravensburg','München']);
    expect(PRESET_ROUTES.find(r=>r.id==='schweiz')!.points.at(-1)!.name).toBe('Romanshorn');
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
it('downloads just three packages for multiple points and rejects unequal package times', async () => {
 const hourly:Record<string,(number|null)[]>={time:[0,3600]};
 for(const p of [1000,850,700]) {hourly[`temperature_${p}hPa`]=[10,11];hourly[`relative_humidity_${p}hPa`]=[70,70];hourly[`geopotential_height_${p}hPa`]=[100,200];}
 const fetcher=vi.fn(async()=>new Response(JSON.stringify([{hourly},{hourly}])));
 vi.stubGlobal('fetch',fetcher);
 try {
  const out=await loadAtmospherePoints([{lat:47,lon:9},{lat:48,lon:10}]);
  expect(out).toHaveLength(2);expect(fetcher).toHaveBeenCalledTimes(3);
  expect(String(fetcher.mock.calls[0])).toContain('models=icon_d2');
  let n=0;vi.stubGlobal('fetch',vi.fn(async()=>{n++;return new Response(JSON.stringify([{hourly:n===2?{...hourly,time:[1,3601]}:hourly}]))}));
  await expect(loadAtmospherePoints([{lat:47,lon:9}])).rejects.toThrow('unterschiedliche Zeitachsen');
 } finally {vi.unstubAllGlobals();}
});

it('keeps reference place labels without overlaps in either row',()=>{
 const route=AIR_ROUTES.find(r=>r.id==='schweiz')!;
 const labels=sectionLabels(routeMarksForTest(route.points),1000,860,false);
 for(const a of labels)for(const b of labels)if(a!==b&&a.row===b.row)expect(a.left>b.right||a.right<b.left).toBe(true);
});
function routeMarksForTest(points:{name?:string}[]){return points.map((p,i)=>({km:i*1000/(points.length-1),name:p.name??''}));}
