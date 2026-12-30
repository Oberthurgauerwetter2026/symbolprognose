import { describe, it, expect } from 'vitest';
import { AIR_MODELS, airObservations, airArrowStep, cloudThickness, okta, dewpoint, thetaE, thetaW, atPressure, airFromNow, zeroHeights, type AirLevel } from './atmosphere';
const lv=(p:number,t:number,z:number,wd=350):AirLevel=>({p,t,z,rh:80,ws:20,wd});
describe('Atmosphärenanalyse',()=>{
 it('Taupunkt entspricht bei Sättigung der Temperatur; trockene Luft liegt darunter',()=>{expect(dewpoint(10,100)).toBeCloseTo(10);expect(dewpoint(20,50)).toBeCloseTo(9.27,1);expect(dewpoint(10,0)).toBeNull();});
 it('Theta-w gesättigt auf 1000 hPa entspricht ungefähr der Temperatur',()=>{expect(thetaW(15,100,1000)!-273.15).toBeCloseTo(15,0);});
 it('feuchtwarme Luft hat mehr äquivalentpotentielle Temperatur',()=>{expect(thetaE(10,90,850)!).toBeGreaterThan(thetaE(10,30,850)!);expect(thetaE(15,80,850)!).toBeGreaterThan(thetaE(0,80,850)!);expect(thetaE(10,0,850)).toBeNull();});
 it('keine unterirdischen/extrapolierten Werte; Wind dreht über Nord statt rückwärts',()=>{const l=[lv(900,10,1000),lv(800,0,2000,10)];expect(atPressure(l,1000)).toBeNull();expect(atPressure(l,700)).toBeNull();expect(Math.min(atPressure(l,850)!.wd!,360-atPressure(l,850)!.wd!)).toBeLessThan(2);});
 it('Jetzt und nächste 48 h ohne Vergangenheit, Wind mit kurzer Drehung',()=>{const h=[0,1,2,49,50].map(n=>({time:n*3600000,levels:[lv(850,10-n,1500,n===0?350:10)]}));const out=airFromNow(h,1800000);expect(out[0]!.time).toBe(1800000);expect(out[0]!.levels[0]!.t).toBe(9.5);expect(out[0]!.levels[0]!.wd).toBe(0);expect(out.every(x=>x.time>=1800000&&x.time<=1800000+48*3600000)).toBe(true);expect(airFromNow(h,-1)).toEqual([]);});
 it('ICON-EU reicht fünf Tage, ICON-D2 bleibt bei 48 h',()=>{const h=[0,48,49,120,121].map(n=>({time:n*3600000,levels:[lv(850,0,1500)]}));expect(airFromNow(h,0,AIR_MODELS.icon_d2.horizon).map(x=>x.time/3600000)).toEqual([0,48]);expect(airFromNow(h,0,AIR_MODELS.icon_eu.horizon).map(x=>x.time/3600000)).toEqual([0,48,49,120]);});
 it('mehrere Nullgradgrenzen bei einer Warmnase erhalten',()=>{expect(zeroHeights([lv(950,-2,500),lv(850,2,1500),lv(700,-2,3000)])).toEqual([1000,2250]);});
});

describe('Zeitsteuerung mit Pfeiltasten',()=>{
 it('schaltet stundenweise vor und zurück und springt an den Enden um',()=>{
  expect(airArrowStep('ArrowRight',0,48)).toBe(1);
  expect(airArrowStep('ArrowLeft',1,48)).toBe(0);
  expect(airArrowStep('ArrowLeft',0,48)).toBe(47);
  expect(airArrowStep('ArrowRight',47,48)).toBe(0);
 });
 it('ignoriert andere Tasten und fehlende Modellstunden',()=>{
  expect(airArrowStep('ArrowUp',0,48)).toBeNull();
  expect(airArrowStep('ArrowRight',0,0)).toBeNull();
 });
});

describe('Aktualität der Stationsmessung',()=>{
 const station={id:'GUT',lat:47.603,lon:9.279,altitude:440,humidity:80,temperature:5,rain:null,t:10000000};
 it('zeigt nur gültige Messungen bis 45 Minuten im 50-km-Umkreis',()=>{const now=station.t+45*60000;expect(airObservations([station],station,now)).toHaveLength(1);expect(airObservations([station],station,now+1)).toEqual([]);expect(airObservations([{...station,t:now+1}],station,now)).toEqual([]);expect(airObservations([{...station,lat:48.603}],station,now)).toEqual([]);expect(airObservations([{...station,temperature:null}],station,now)).toEqual([]);});
});

describe('Bewölkung in Achteln',()=>{
 it('meldet 0/8 nur bei wolkenlos und 8/8 nur bei geschlossener Decke',()=>{expect(okta(0)).toBe(0);expect(okta(3)).toBe(1);expect(okta(50)).toBe(4);expect(okta(75)).toBe(6);expect(okta(99)).toBe(7);expect(okta(100)).toBe(8);expect(okta(null)).toBeNull();});
 it('zeichnet unter 10 % keine Wolke und füllt die Schicht ab 90 % ganz',()=>{expect(cloudThickness(null)).toBe(0);expect(cloudThickness(9)).toBe(0);expect(cloudThickness(50)).toBeCloseTo(0.5);expect(cloudThickness(95)).toBe(1);});
});
