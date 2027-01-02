import { describe, expect, it } from 'vitest';
import { sampleRadarFrames } from './point-sampling';
import { pointOutlook, type PointSample } from './point-nowcast';

describe('progressive radar point sampling', () => {
  const now = Date.parse('2027-01-02T15:55:00Z');
  const frames = Array.from({ length: 9 }, (_, i) => ({ t: now + i * 300_000, url: `${i}.png` }));
  it('publishes current snow before blocked future images and bounds parallel readers to four', async () => {
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let published!: () => void;
    const first = new Promise<void>(resolve => { published = resolve; });
    let active = 0, peak = 0;
    const updates: PointSample[][] = [];
    const done = sampleRadarFrames(frames, async frame => {
      active++; peak = Math.max(peak, active);
      if (frame.t !== now) await gate;
      active--;
      return { t: frame.t, phase: 'snow' };
    }, samples => { updates.push(samples); published(); }, new AbortController().signal);
    await first;
    expect(pointOutlook(updates[0]!, now, now)).toEqual({ phase: 'snow', minutes: 0, horizon: 60 });
    expect(updates[0]).toHaveLength(1);
    release();
    const final = await done;
    expect(peak).toBe(4);
    expect(final.map(s => s.t)).toEqual(frames.map(f => f.t));
  });
  it('does not claim dry weather across a failed image even when later frames are dry', async () => {
    const updates: PointSample[][] = [];
    const final = await sampleRadarFrames(frames, async frame => {
      if (frame.t === now + 300_000) throw new Error('missing');
      return { t: frame.t, phase: 'dry' };
    }, samples => updates.push(samples), new AbortController().signal);
    expect(final[1]?.phase).toBeNull();
    expect(updates.every(samples => pointOutlook(samples, now, now) === null)).toBe(true);
  });
  it('never publishes after cancellation or reads an empty series', async () => {
    const controller = new AbortController();
    let updates = 0;
    await expect(sampleRadarFrames(frames, async frame => { controller.abort(); return { t: frame.t, phase: 'rain' }; }, () => updates++, controller.signal)).rejects.toThrow();
    expect(updates).toBe(0);
    expect(await sampleRadarFrames([], async () => { throw new Error('must not read'); }, () => updates++, new AbortController().signal)).toEqual([]);
  });
});