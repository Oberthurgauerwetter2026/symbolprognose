import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { stationLabelBoxes } from './climate-labels';

describe('Klimakarten: zusammengehörige Orts- und Wertbeschriftung', () => {
  it('versetzt benachbarte Beschriftungen ohne Überlagerung und erhält beide Stationen', () => {
    const labels = stationLabelBoxes([{ id: 'a', x: 100, y: 100, width: 70 }, { id: 'b', x: 130, y: 100, width: 70 }], { x: 0, y: 0, w: 360, h: 286 });
    assert.equal(labels.size, 2);
    const a = labels.get('a')!, b = labels.get('b')!;
    assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
  });
  it('behält Randbeschriftungen vollständig innerhalb der Karte', () => {
    const labels = stationLabelBoxes([{ id: 'links', x: 1, y: 1, width: 90 }, { id: 'rechts', x: 359, y: 285, width: 70 }], { x: 0, y: 0, w: 360, h: 286 });
    assert.equal(labels.size, 2);
    for (const b of labels.values()) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 360 && b.y + b.h <= 286);
  });
});