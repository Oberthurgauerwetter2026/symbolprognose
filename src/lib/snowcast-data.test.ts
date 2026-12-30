import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadSection } from './snowcast-data';

afterEach(() => vi.unstubAllGlobals());

describe('Schneefallgrenze: festes ICON-D2', () => {
  it('holt Höhen und Boden ausschliesslich aus D2 und übernimmt dessen Niederschlag', async () => {
    const urls: URL[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = new URL(input);
      urls.push(url);
      if (url.pathname.endsWith('/elevation')) return Response.json({ elevation: [400] });
      const hourly: Record<string, unknown> = { time: ['2026-12-13T21:00'] };
      for (const name of (url.searchParams.get('hourly') ?? '').split(',')) {
        hourly[name] = [name === 'precipitation' ? 0.5 : name === 'snowfall' ? 0.2 : name === 'temperature_2m' ? 2 : name.startsWith('geopotential_height') ? 1500 : name.startsWith('relative_humidity') ? 90 : name.startsWith('wind_direction') ? 270 : name.startsWith('wind_speed') ? 25 : -3];
      }
      return Response.json({ hourly });
    }));
    const data = await loadSection([{ lat: 47.55, lon: 9.3, km: 0 }]);
    const modelUrls = urls.filter(u => u.pathname.endsWith('/forecast'));
    expect(modelUrls).toHaveLength(3);
    expect(modelUrls.every(u => u.searchParams.get('models') === 'icon_d2')).toBe(true);
    expect(data.hours[0]?.columns[0]).toMatchObject({ t2: 2, rh2: 90, precip: 0.5, snow: 0.2 });
    expect(data.upperModel).toBe(data.surfaceModel);
  });

  it('holt für ICON-EU nur ICON-EU und lässt Stunden nach dem Laufende weg', async () => {
    const urls: URL[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const url = new URL(input);
      urls.push(url);
      if (url.pathname.endsWith('/elevation')) return Response.json({ elevation: [400] });
      const hourly: Record<string, unknown> = { time: ['2026-12-13T21:00', '2026-12-13T22:00'] };
      for (const name of (url.searchParams.get('hourly') ?? '').split(',')) {
        hourly[name] = [name.startsWith('geopotential_height') ? 1500 : name.startsWith('relative_humidity') ? 90 : 2, null];
      }
      return Response.json({ hourly });
    }));
    const data = await loadSection([{ lat: 47.55, lon: 9.3, km: 0 }], 'icon_eu');
    const modelUrls = urls.filter(u => u.pathname.endsWith('/forecast'));
    expect(modelUrls.every(u => u.searchParams.get('models') === 'icon_eu' && u.searchParams.get('forecast_hours') === '121')).toBe(true);
    expect(data.hours).toHaveLength(1);
    expect(data.upperModel).toContain('ICON-EU');
  });
});
