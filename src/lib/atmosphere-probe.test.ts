import { describe, expect, it } from 'vitest';
import { nearestProbe, probeLevel, probeText } from './atmosphere-probe';
const hour = { time: 0, levels: [{p:1000,z:100,t:10,rh:60,ws:20,wd:350,cc:40},{p:850,z:1500,t:0,rh:100,ws:40,wd:10,cc:80}] };
describe('shared model probe', () => {
  it('reads the same height for temperature, wind and moisture', () => {
    const a = probeLevel(hour, 1500)!;
    expect(a.t).toBe(0); expect(a.ws).toBe(40); expect(a.rh).toBe(100);
    expect(probeText(hour,1500,'temp')).toContain('0.0 °C');
    expect(probeText(hour,1500,'wind')).toContain('40.0 km/h');
    expect(probeText(hour,1500,'moist')).toContain('100.0 %');
    expect(probeText(hour,1500,'theta')).toContain('θe 25.9 °C');
    expect(probeText(hour,1500,'theta')).not.toContain('θw');
  });
  it('reports wind origin in compass and degrees in both wind products', () => {
    for (const mode of ['wind', 'flow']) {
      expect(probeText(hour, 1500, mode)).toContain('40.0 km/h aus N (10°)');
      expect(probeText(hour, 1500, mode)).toContain('850 hPa');
    }
  });
  it('never extrapolates below ground, above model or across missing columns', () => {
    expect(probeLevel(hour,0)).toBeNull();expect(probeLevel(hour,2000)).toBeNull();expect(probeLevel(null,1000)).toBeNull();
    expect(probeText(null,1000,'temp')).toContain('Keine Modelldaten');
  });
  it('reads fog layer boundaries in the low-level probe', () => {
    const h = {time:0,levels:[{p:950,z:400,t:2,rh:100,ws:10,wd:0},{p:900,z:800,t:2,rh:100,ws:10,wd:0},{p:850,z:1200,t:2,rh:80,ws:10,wd:0}]};
    expect(probeText(h,600,'low')).toContain('im Bodennebel bis 900 m ü. M. (Modell)');
    expect(probeText(h,1100,'low')).not.toContain('im Bodennebel');
  });
  it('snaps the location to available model columns', () => {
    expect(nearestProbe([65,200,925],190)).toBe(1);expect(nearestProbe([65,200,925],900)).toBe(2);
  });
});
