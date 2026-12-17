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
