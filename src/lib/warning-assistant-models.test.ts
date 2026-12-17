import { it, expect, vi, afterEach } from 'vitest';
import { readAssistantModels } from './warning-assistant-models';
const place={id:'x',name:'Amriswil',lat:47.55,lon:9.32};
afterEach(()=>vi.restoreAllMocks());
function result(horizon:number,gap=false) {
  const time=Array.from({length:73},(_,i)=>(Math.floor(Date.now()/3600000)+i)*3600);
  const values=time.map((_,i)=>i<=horizon && (!gap || i!==5)?0:null);
  return {hourly:{time,temperature_2m:values,rain:values,snowfall:values,wind_gusts_10m:values,weather_code:values}};
}
it('native shortened forecasts report range once, not nine repeated null tails', async()=>{
  vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response(JSON.stringify(result(30)),{status:200}));
  const r=await readAssistantModels([place]);
  expect(r.models).toHaveLength(4);
  expect(r.coverage.every(c=>c.includes('+29 h'))).toBe(true);
  expect(r.errors).toHaveLength(4);
  expect(r.errors.every(c=>c.includes('verkürzte Reichweite'))).toBe(true);
});
it('internal missing hours remain explicit',async()=>{
  vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response(JSON.stringify(result(72,true)),{status:200}));
  expect((await readAssistantModels([place])).errors.filter(e=>e.includes('Stundenlücken'))).toHaveLength(4);
});
it('all providers failing leaves no fictitious model fallback',async()=>{
  vi.spyOn(globalThis,'fetch').mockImplementation(async()=>new Response('{}',{status:503}));
  const r=await readAssistantModels([place]);expect(r.models).toEqual([]);expect(r.coverage).toEqual([]);expect(r.errors).toHaveLength(4);
});
