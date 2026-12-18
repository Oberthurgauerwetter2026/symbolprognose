/**
 * Klimamonitor, Karte: Ortsnamen zur Orientierung. Rein und getestet.
 * Ein Name erscheint nur, wenn er weder eine Stationsbeschriftung noch einen schon gesetzten Namen überdeckt;
 * die Reihenfolge der Kandidaten ist ihre Wichtigkeit.
 */
export interface LabelBox { x: number; y: number; w: number; h: number }
const hit = (a: LabelBox, b: LabelBox, pad: number) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;

export function fitLabels<T>(candidates: { item: T; box: LabelBox }[], taken: LabelBox[], bounds: LabelBox, pad = 2): T[] {
  const placed = [...taken], out: T[] = [];
  for (const c of candidates) {
    const b = c.box;
    if (b.x < bounds.x || b.y < bounds.y || b.x + b.w > bounds.x + bounds.w || b.y + b.h > bounds.y + bounds.h) continue;
    if (placed.some(p => hit(p, b, pad))) continue;
    placed.push(b); out.push(c.item);
  }
  return out;
}

/** Name and value move together; the measurement point never moves. All stations retain a label. */
export function stationLabelBoxes(spots: { id: string; x: number; y: number; width: number }[], bounds: LabelBox): Map<string, LabelBox> {
  const placed: LabelBox[] = [], out = new Map<string, LabelBox>();
  const dots = spots.map(s => ({ x: s.x - 4, y: s.y - 4, w: 8, h: 8 }));
  for (const s of spots) {
    const w = Math.min(s.width, bounds.w), h = 30;
    const candidates = [
      [s.x - w / 2, s.y - h - 6], [s.x - w / 2, s.y + 6],
      [s.x + 8, s.y - h / 2], [s.x - w - 8, s.y - h / 2],
      [s.x - w / 2, s.y - h - 40], [s.x - w / 2, s.y + 40],
    ].map(([x = 0, y = 0]) => ({ x: Math.max(bounds.x, Math.min(bounds.x + bounds.w - w, x)), y: Math.max(bounds.y, Math.min(bounds.y + bounds.h - h, y)), w, h }));
    const overlap = (b: LabelBox) => [...placed, ...dots].reduce((n, p) => n + (hit(b, p, 3) ? 1 : 0), 0);
    const best = candidates.reduce((a, b) => overlap(b) < overlap(a) ? b : a, candidates[0]!);
    placed.push(best); out.set(s.id, best);
  }
  return out;
}
