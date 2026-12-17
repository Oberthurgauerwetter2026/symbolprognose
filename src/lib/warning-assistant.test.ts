import { describe, it, expect } from 'vitest';
import { assistantLevel, assessWarnings, completeAmount, coldContext, type AssistHour, type AssistReading } from './warning-assistant';
import type { FogObservation } from './webcam-fog';
const H = 3600000, now = Date.UTC(2026, 11, 17, 8);
const place = { id: 'test', name: 'Amriswil', lat: 47.55, lon: 9.32 };
const hour = (i: number, patch: Partial<AssistHour> = {}): AssistHour => ({ time: now + i * H, temperature: 5, rain: 0, snow: 0, gust: 0, code: 3, ...patch });
const reading = (patch: Partial<AssistReading> = {}): AssistReading => ({ stationId: place.id, time: now - 600000, temperature: -1, humidity: 100, rain: 0, gust: 0, ...patch });
const model = (hours: AssistHour[]) => [{ model: 'ICON-D2', place, hours }];
const fog: FogObservation = { key: 'x', name: 'Amriswil', lat: place.lat, lon: place.lon, status: 'fog', confidence: .95, image_time: new Date(now-300000).toISOString(), checked_at: new Date(now-300000).toISOString(), reason: 'Nebel' };
describe('Warnhinweis-Assistent: bestehende Kriterien', () => {
  it('Wind exakt ab 70/90/110, keine erfundene Vorwarnung', () => {
    expect([60,69.9,70,90,110].map(v => assistantLevel('wind',v,null))).toEqual([null,null,1,2,3]);
  });
  it.each([[1,15,30,50],[12,20,35,60],[24,30,50,80],[48,50,80,110],[72,60,100,130]])('Regenfenster %i h verwendet die Warnkarte', (hours,a,b,c) => {
    expect([a-.01,a,b,c].map(v => assistantLevel('regen',v,hours))).toEqual([null,1,2,3]);
  });
  it.each([[12,5,10,20],[24,10,15,30],[72,30,50,70]])('Schneefenster %i h verwendet die Warnkarte', (hours,a,b,c) => {
    expect([a-.01,a,b,c].map(v => assistantLevel('schnee',v,hours))).toEqual([null,1,2,3]);
  });
  it('Summen nur bei vollständigen, zusammenhängenden Stunden', () => {
    expect(completeAmount([hour(1,{rain:10}),hour(2,{rain:10})],1,2,'rain')).toBe(20);
    expect(completeAmount([hour(1,{rain:null}),hour(2,{rain:10})],1,2,'rain')).toBeNull();
    expect(completeAmount([hour(1,{rain:10}),hour(3,{rain:10})],1,2,'rain')).toBeNull();
    expect(completeAmount([hour(1,{rain:10})],0,12,'rain')).toBeNull();
  });
  it('zeigt höchste echte Stufe je Modell, ohne Modelle zu mitteln', () => {
    const signals = assessWarnings([...model([hour(1,{gust:71}),hour(2,{gust:92})]), {model:'AROME',place,hours:[hour(1,{gust:110})]}],[],[],now);
    expect(signals.map(s => [s.model,s.level])).toEqual([['AROME',3],['ICON-D2',2]]);
  });
  it('beurteilt Regen und Schnee nach ihrer eigenen Bezugsdauer', () => {
    const hours = Array.from({length:12},(_,i)=>hour(i+1,{rain:2,snow:.5}));
    const signals=assessWarnings(model(hours),[],[],now);
    expect(signals.find(s=>s.hazard==='regen')?.level).toBe(1);
    expect(signals.find(s=>s.hazard==='schnee')?.level).toBe(1);
  });
  it('Vorfrost plus Regen ergibt nur einen qualitativen Glättehinweis', () => {
    const signals=assessWarnings(model([hour(1,{rain:1,temperature:1})]),[reading()],[],now);
    expect(signals.find(s=>s.hazard==='glaette')?.level).toBeNull();
    expect(signals.find(s=>s.hazard==='glaette')?.evidence).toContain('Bodentemperatur unbekannt');
  });
  it('frischer gemessener Bodenfrost ergänzt die Vorgeschichte ohne Strassentemperatur zu behaupten', () => {
    const soil = { lat:place.lat, lon:place.lon, t:now-600000, value:-1 };
    const signals = assessWarnings(model([hour(1,{rain:1,temperature:3})]),[reading({temperature:3})],[],now,soil);
    expect(signals[0]?.hazard).toBe('glaette');
    expect(signals[0]?.evidence).toContain('keine Strassenmessung');
    expect(assessWarnings(model([hour(1,{rain:1,temperature:3})]),[reading({temperature:3})],[],now,{...soil,t:now-2*H})).toEqual([]);
  });
  it('alte Messwerte dürfen weder Glätte noch Live-Wind auslösen', () => {
    expect(assessWarnings(model([hour(1,{rain:1})]),[reading({time:now-H,gust:120})],[],now)).toEqual([]);
  });
  it('Webcam-Nebel kann kalte Lage ergänzen, beweist aber keine Nässe', () => {
    const signals=assessWarnings(model([]),[reading()],[fog],now);
    expect(signals[0]?.hazard).toBe('glaette');
    expect(signals[0]?.evidence).toContain('Nässe unbestätigt');
    expect(coldContext([reading()],place,[{...fog,image_time:new Date(now-H).toISOString()}],now)?.fog).toBe(false);
    expect(coldContext([reading()],place,[{...fog,confidence:.8}],now)?.fog).toBe(false);
  });
  it('Luftfrost allein erfindet keine Bodenfrostwarnstufe', () => {
    expect(assessWarnings(model([hour(1,{temperature:-10})]),[reading()],[],now)).toEqual([]);
    expect(assistantLevel('frost',-10,null)).toBeNull();
  });
  it('Live-Böe bleibt sichtbar ohne verfügbare Modellstunden', () => {
    expect(assessWarnings(model([]),[reading({gust:90})],[],now)[0]?.level).toBe(2);
  });
  it('Modell-Gewitter ist nur Potenzial, gefrierender Regen ohne Messung nur Hinweis', () => {
    expect(assessWarnings(model([hour(1,{code:95})]),[],[],now)[0]?.level).toBeNull();
    expect(assessWarnings(model([hour(1,{code:66})]),[],[],now)[0]?.evidence).toContain('Messabgleich fehlt');
  });
  it('Gewitter-Modellsignal nutzt nur die vorhandenen Böen- und Regenkriterien', () => {
    const signals = assessWarnings(model([hour(1,{code:95,gust:90,rain:20})]),[],[],now);
    expect(signals.find(s=>s.hazard==='gewitter')?.level).toBe(2);
    expect(assistantLevel('gewitter',120,null)).toBe(3);
    expect(assistantLevel('gewitter',40,1)).toBe(2);
  });
  it('Vergangenheit und Stunden ausserhalb 72 h werden nicht als Zukunft ausgegeben', () => {
    expect(assessWarnings(model([hour(-1,{gust:120}),hour(73,{gust:120})]),[],[],now)).toEqual([]);
  });
});
