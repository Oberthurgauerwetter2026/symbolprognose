// Niederschlagssummen-Farbskala (mm) — identische MeteoSchweiz-CombiPrecip-

// Palette wie `radar-map.tsx` SCALE (gleiche RGB-Tripel, gleiche Reihenfolge),
// nur an mm-Summen statt mm/h gehängt. Harte Bänder, keine Interpolation —
// dadurch sehen Radar-Animation, ICON-CH-Forecast-Frames und Summen-Karte
// farblich konsistent aus.
export const ACCUM_CLASSES: { min: number; max: number; rgb: [number, number, number]; label: string }[] = [
  { min:   0.3, max:    1, rgb: [134, 188, 236], label: "0.3" },
  { min:   1,   max:    3, rgb: [109, 162, 222], label: "1"   },
  { min:   3,   max:   10, rgb: [ 66, 111, 200], label: "3"   },
  { min:  10,   max:   20, rgb: [ 80, 178,  96], label: "10"  },
  { min:  20,   max:   40, rgb: [243, 215,  81], label: "20"  },
  { min:  40,   max:   60, rgb: [240, 150,  60], label: "40"  },
  { min:  60,   max:  100, rgb: [220,  70,  70], label: "60"  },
  { min: 100,   max: 9999, rgb: [177,  72, 187], label: "100+"},
];

// Neuschnee-Teppich (cm), von hellem Blau über Indigo zu Violett/Rosa.
export const SNOW_CLASSES: typeof ACCUM_CLASSES = [
  { min: 0.5, max: 2, rgb: [205, 225, 245], label: "0.5" },
  { min: 2, max: 5, rgb: [150, 190, 235], label: "2" },
  { min: 5, max: 10, rgb: [95, 140, 215], label: "5" },
  { min: 10, max: 20, rgb: [90, 85, 195], label: "10" },
  { min: 20, max: 50, rgb: [150, 70, 190], label: "20" },
  { min: 50, max: 9999, rgb: [235, 160, 215], label: "50+" },
];

export function classIndexForAccum(mm: number, CL = ACCUM_CLASSES): number {
  if (mm < CL[0].min) return -1;
  for (let i = 0; i < CL.length; i++) {
    const c = CL[i];
    if (mm >= c.min && mm < c.max) return i;
  }
  return -1;
}
