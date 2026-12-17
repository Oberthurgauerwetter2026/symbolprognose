import { describe, it, expect } from 'vitest';
import { atHeight, contourSegments, lowInversions } from './atmosphere-contours';

describe('Isolinien und untere Schichten', () => {
  it('eine Isolinie schneidet die Zelle dort, wo der Wert linear erreicht wird', () => {
    // Spalte 0: 0 °C unten, 10 °C oben; Spalte 1 gleich → waagrechte Linie auf halber Höhe
    expect(contourSegments([[0, 10], [0, 10]], 5)).toEqual([[1, 0.5, 0, 0.5]]);
    expect(contourSegments([[0, 10], [0, 10]], 2)[0]![1]).toBeCloseTo(0.2);
  });
  it('ohne Übergang oder mit fehlender Ecke entsteht keine Linie', () => {
    expect(contourSegments([[0, 1], [2, 3]], 5)).toEqual([]);
    expect(contourSegments([[0, null], [10, 10]], 5)).toEqual([]);
  });
  it('ein Sattel ergibt zwei getrennte Linienstücke', () => {
    expect(contourSegments([[10, 0], [0, 10]], 5)).toHaveLength(2);
  });
  it('Werte nach Höhe: linear zwischen den Flächen, ausserhalb nichts', () => {
    const p = [{ z: 400, t: 2, rh: 100 }, { z: 800, t: -2, rh: 60, cc: 80 }, { z: 1200, t: 4, rh: 20, cc: 0 }];
    expect(atHeight(p, 600)).toEqual({ t: 0, rh: 80, cc: 80 });
    expect(atHeight(p, 1000)).toEqual({ t: 1, rh: 40, cc: 40 });
    expect(atHeight(p, 300)).toBeNull();
    expect(atHeight(p, 1300)).toBeNull();
  });
  it('Inversion: zusammenhängende Erwärmung mit der Höhe ist eine Schicht, kleine Schwankungen zählen nicht', () => {
    const p = [{ z: 440, t: 1 }, { z: 550, t: 0 }, { z: 770, t: 2 }, { z: 1000, t: 5 }, { z: 1500, t: 3 }, { z: 2000, t: 3.1 }, { z: 3000, t: -3 }];
    expect(lowInversions(p)).toEqual([{ base: 550, top: 1000, dT: 5 }]);
    expect(lowInversions([{ z: 400, t: 5 }, { z: 900, t: 2 }, { z: 1500, t: -2 }])).toEqual([]);
  });
});
