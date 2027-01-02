import type { PointRadarFrame, PointSample } from './point-nowcast';

/** First current frame first; then four readers, ordered results and bounded bitmap memory. */
export async function sampleRadarFrames(frames: PointRadarFrame[], read: (frame: PointRadarFrame) => Promise<PointSample>, publish: (samples: PointSample[]) => void, signal: AbortSignal): Promise<PointSample[]> {
  const results: (PointSample | undefined)[] = new Array(frames.length);
  const sample = async (index: number) => {
    signal.throwIfAborted();
    const frame = frames[index];
    if (!frame) return;
    try { results[index] = await read(frame); }
    catch { signal.throwIfAborted(); results[index] = { t: frame.t, phase: null }; }
    signal.throwIfAborted();
    publish(results.filter((s): s is PointSample => s !== undefined));
  };
  if (frames.length) await sample(0);
  let next = 1;
  await Promise.all(Array.from({ length: Math.min(4, frames.length - 1) }, async () => {
    while (next < frames.length) await sample(next++);
  }));
  return results.filter((s): s is PointSample => s !== undefined);
}