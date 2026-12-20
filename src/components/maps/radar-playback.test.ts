import { describe, test } from "node:test";
import { strict as assert } from "node:assert";
import { radarNowMs } from "./radar-playback";

describe("Radarstart bei Jetzt", () => {
  const now = Date.parse("2026-12-20T08:19:00Z");
  const measured = [
    { t: "2026-12-20T06:10:00Z", source: "radar" },
    { t: "2026-12-20T08:10:00Z", source: "radar" },
  ];
  test("leere Daten warten statt das älteste Bild festzulegen", () => {
    assert.equal(radarNowMs([], now), null);
  });
  test("mit Nowcast startet die Karte an der aktuellen Minute", () => {
    assert.equal(radarNowMs([...measured, { t: "2026-12-20T09:00:00Z", source: "nowcast" }], now), now);
  });
  test("nachladender Nowcast löst die vorläufige letzte Messung ab", () => {
    assert.equal(radarNowMs(measured, now), Date.parse("2026-12-20T08:10:00Z"));
    assert.equal(radarNowMs([...measured, { t: "2026-12-20T09:00:00Z" }], now), now);
  });
  test("keine erfundene Zeit ausserhalb der Bildfolge", () => {
    assert.equal(radarNowMs(measured, Date.parse("2026-12-20T05:00:00Z")), Date.parse(measured[0]!.t));
  });
});
import { advancePlayback, buildTimelineSteps, nextModelHour, playbackDuration, playbackSample, advanceFluid, createPlayhead, fluidSegment, fluidStepDuration, FLUID_SPEEDS, originalStepMs, parseForecastAnimation, fluidPace, fluidPaced, HOLD_HOUR_MS, holdApplies, holdShownMs, holdWeight, parseHoldTransition, NATURAL_HOLD, naturalShownMs, naturalWeight, parseSequenceStep, sequenceShownMs, sequenceWeight, SEQUENCE_STEPS, FORECAST_ANIMATION_OPTIONS, advectQuarterMs, FLUID_QUARTER_MS, hybridHourMs, hybridNowcastMs, hybridShownMs, hybridWeight, parseHybridQuarter, HYBRID_QUARTER_DEFAULT, measurementLoopFrames } from "./radar-playback";

describe("radar playback at the default 2× speed", () => {
  const times = [0, 300_000, 1_200_000, 4_800_000];
  test("each regular step lasts 220 ms regardless of data cadence", () => {
    assert.equal(playbackDuration(0, 4, 1, 2), 220);
    assert.equal(playbackDuration(2, 4, 1, 2), 220);
    assert.equal(advancePlayback({ index: 0, elapsed: 0 }, 220, 4, 1, 2).index, 1);
  });
  test("transition occupies only the last 50 ms and labels stay snapped", () => {
    assert.equal(playbackSample({ index: 0, elapsed: 170 }, times, 1, 2).renderMs, 0);
    const halfway = playbackSample({ index: 0, elapsed: 195 }, times, 1, 2);
    assert.equal(halfway.renderMs, 150_000);
    assert.equal(halfway.blend, 0.5);
    assert.equal(halfway.frameMs, 0);
  });
  test("now holds for 700 ms", () => {
    assert.equal(advancePlayback({ index: 1, elapsed: 0 }, 699, 4, 1, 2).index, 1);
    assert.equal(advancePlayback({ index: 1, elapsed: 0 }, 700, 4, 1, 2).index, 2);
  });
  test("last image holds for 1000 ms then loops", () => {
    assert.equal(advancePlayback({ index: 3, elapsed: 0 }, 999, 4, 1, 2).index, 3);
    assert.deepEqual(advancePlayback({ index: 3, elapsed: 0 }, 1000, 4, 1, 2), { index: 0, elapsed: 0 });
  });
  test("a single image stays still", () => {
    assert.deepEqual(advancePlayback({ index: 0, elapsed: 0 }, 5000, 1, 0, 2), { index: 0, elapsed: 0 });
  });
});

describe("Messungsloop für die schmale Radareinbettung", () => {
  test("enthält nur echte Radarmessungen innerhalb von zwei Stunden vor dem neuesten Bild", () => {
    const frames = [
      { t: "2026-12-15T13:55:00Z", source: "radar" },
      { t: "2026-12-15T14:00:00Z", source: "radar" },
      { t: "2026-12-15T15:55:00Z", source: "radar" },
      { t: "2026-12-15T16:00:00Z", source: "radar" },
      { t: "2026-12-15T16:05:00Z", source: "nowcast" },
      { t: "2026-12-15T17:00:00Z", source: "icon-d2" },
    ];
    assert.deepEqual(
      measurementLoopFrames(frames).map((frame) => frame.t),
      ["2026-12-15T14:00:00Z", "2026-12-15T15:55:00Z", "2026-12-15T16:00:00Z"],
    );
  });
  test("ohne Messung bleibt die Auswahl leer statt ein Modellbild zu erfinden", () => {
    assert.deepEqual(measurementLoopFrames([{ t: "2026-12-15T17:00:00Z", source: "icon-d2" }]), []);
  });
});

// ===================== Zeitleiste =====================

const M = 60_000;
const at = (h: number, m: number) => Date.UTC(2026, 9, 1, h, m);
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);
const every5 = (fromH: number, fromM: number, toH: number, toM: number) => {
  const out: string[] = [];
  for (let t = at(fromH, fromM); t <= at(toH, toM); t += 5 * M) out.push(new Date(t).toISOString());
  return out;
};

describe("buildTimelineSteps", () => {
  test("Zeitstreifen und Modellübergabe wechseln um 09:25 bereits bei 10:00", () => {
    assert.equal(nextModelHour(at(9, 25)), at(10, 0));
  });
  test("Zeitstreifen und Modellübergabe wechseln um 08:55 bereits bei 09:00", () => {
    assert.equal(nextModelHour(at(8, 55)), at(9, 0));
  });
  test("15-min-Modellbilder enden vor der nächsten vollen Stunde", () => {
    const frames = [
      ...every5(9, 0, 9, 40).map((t) => ({ t })),
      ...[45, 60, 75, 90, 105, 120, 180].map((min) => ({ t: new Date(at(9, 0) + min * M).toISOString() })),
    ];
    const steps = buildTimelineSteps(frames, at(9, 40));
    expect_no_quarter_after_hour(steps, at(10, 0));
    assert.deepEqual(steps.map(hhmm).slice(-5), ["09:40", "09:45", "10:00", "11:00", "12:00"]);
  });

  test("kurz vor der vollen Stunde gibt es keinen Viertelstundenschritt mehr", () => {
    const frames = [
      ...every5(9, 0, 9, 50).map((t) => ({ t })),
      ...[60, 75, 120, 180].map((min) => ({ t: new Date(at(9, 0) + min * M).toISOString() })),
    ];
    const steps = buildTimelineSteps(frames, at(9, 50));
    assert.deepEqual(steps.map(hhmm).slice(-4), ["09:50", "10:00", "11:00", "12:00"]);
  });

  test("Nowcast-Schritte zählen als Brücke, danach Stundentakt", () => {
    const frames = [
      ...every5(9, 0, 9, 40).map((t) => ({ t })),
      ...[45, 50, 55].map((min) => ({ t: new Date(at(9, 0) + min * M).toISOString(), source: "nowcast" })),
      ...[60, 120, 180].map((min) => ({ t: new Date(at(9, 0) + min * M).toISOString() })),
    ];
    const steps = buildTimelineSteps(frames, at(9, 40));
    assert.deepEqual(steps.map(hhmm).slice(-6), ["09:45", "09:50", "09:55", "10:00", "11:00", "12:00"]);
  });

  test("ohne Prognosebilder bleibt die Messzeit stehen", () => {
    const frames = every5(9, 0, 9, 30).map((t) => ({ t }));
    const steps = buildTimelineSteps(frames, at(9, 32));
    assert.deepEqual(steps.map(hhmm), ["09:00", "09:05", "09:10", "09:15", "09:20", "09:25", "09:30"]);
  });
});

function expect_no_quarter_after_hour(steps: number[], hour: number) {
  for (let i = 1; i < steps.length; i++) {
    if (steps[i] > hour) {
      const prev = steps[i - 1];
      assert.ok(prev % (15 * M) !== 0 || prev % (60 * M) === 0 || prev <= hour,
        `Schritt ${hhmm(prev)} liegt nach der vollen Stunde im Viertelstundentakt`);
      assert.ok(steps[i] % (60 * M) === 0, `Schritt ${hhmm(steps[i])} nach der vollen Stunde ist keine volle Stunde`);
    }
  }
}
describe("Brücke nach Nowcast", () => {
  test("Nowcast endet 10:15 → Modellbilder 10:30, 10:45, dann 11:00", () => {
    const iso = (h: number, m: number) => `2026-11-09T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`;
    const frames = [
      { t: iso(9, 0), source: "radar" },
      { t: iso(10, 5), source: "nowcast" }, { t: iso(10, 15), source: "nowcast" },
      ...[15, 30, 45].map((m) => ({ t: iso(10, m), source: "model" })),
      { t: iso(11, 0), source: "model" },
    ] as never[];
    const out = buildTimelineSteps(frames, Date.parse(iso(9, 55))).map((ms) => new Date(ms).toISOString().slice(11, 16));
    assert.deepEqual(out.slice(-4), ["10:15", "10:30", "10:45", "11:00"]);
  });
});

// ===================== Fliessende Wiedergabe =====================

describe("fliessende Wiedergabe im App-Radar", () => {
  const H = 3_600_000;
  const steps = [0, 300_000, 600_000, 900_000, 900_000 + H, 900_000 + 2 * H];
  test("eine Vorhersagestunde geht in 1400 ms in die nächste über", () => {
    assert.equal(fluidStepDuration(H, 1), 1400);
    assert.equal(advanceFluid({ ms: 900_000, hold: 0 }, 1400, steps, 1).ms, 900_000 + H);
  });
  test("die Geschwindigkeit ist innerhalb der Stunde linear, ohne Abbremsen", () => {
    for (const part of [0.25, 0.5, 0.75]) {
      assert.equal(advanceFluid({ ms: 900_000, hold: 0 }, 1400 * part, steps, 1).ms, 900_000 + H * part);
    }
  });
  test("zwischen zwei Stunden gibt es keinen Halt", () => {
    assert.equal(advanceFluid({ ms: 900_000, hold: 0 }, 2100, steps, 1).ms, 900_000 + 1.5 * H);
  });
  test("Wiedergabegeschwindigkeiten skalieren die Stunde (2800/1400/700/350 ms)", () => {
    assert.deepEqual(FLUID_SPEEDS.map((s) => fluidStepDuration(H, s)), [2800, 1400, 700, 350]);
  });
  test("das Bild einer Modellstunde ruht 20 %, gleitet weich und kommt 20 % vor dem Ende an", () => {
    for (const p of [0, 0.1, 0.2]) assert.equal(fluidPace(p), 0);
    for (const p of [0.8, 0.9, 1]) assert.equal(fluidPace(p), 1);
    assert.equal(fluidPace(0.5), 0.5);
    let prev = 0;
    for (let p = 0; p <= 1.0001; p += 0.02) {
      const w = fluidPace(p);
      assert.ok(w >= prev && w - prev < 0.06, "monoton und ohne Sprung");
      prev = w;
    }
  });
  test("nur Stundenschritte ruhen, Mess- und Nowcast-Schritte laufen linear", () => {
    assert.equal(fluidPaced(H), true);
    assert.equal(fluidPaced(15 * 60_000), false);
    assert.equal(fluidPaced(5 * 60_000), false);
  });
  test("Fünf-Minuten-Messbilder laufen in 200 ms durch", () => {
    assert.equal(advanceFluid({ ms: 0, hold: 0 }, 300, steps, 1).ms, 450_000);
  });
  test("am Ende eine Sekunde halten, dann von vorn", () => {
    const end = steps[steps.length - 1]!;
    assert.deepEqual(advanceFluid({ ms: end, hold: 0 }, 999, steps, 1), { ms: end, hold: 999 });
    assert.deepEqual(advanceFluid({ ms: end, hold: 999 }, 1, steps, 1), { ms: 0, hold: 0 });
  });
  test("Zwischenzeit liefert Abschnitt und Fortschritt", () => {
    assert.deepEqual(fluidSegment(steps, 900_000 + H / 4), { index: 3, progress: 0.25 });
    assert.deepEqual(fluidSegment(steps, -5), { index: 0, progress: 0 });
    assert.deepEqual(fluidSegment(steps, 1e12), { index: 5, progress: 0 });
  });
  test("die geteilte Abspielzeit meldet nur echte Änderungen", () => {
    const p = createPlayhead();
    let calls = 0;
    const off = p.subscribe(() => calls++);
    p.set(5); p.set(5); p.set(6);
    assert.equal(calls, 2);
    off(); p.set(7);
    assert.equal(calls, 2);
    assert.equal(p.get(), 7);
  });
});

describe("Prognoseanimation: Original-Modellstunden", () => {
  const H = 3_600_000;
  const steps = [0, H, 2 * H, 3 * H];
  test("the original mode never yields a time between two model hours", () => {
    for (let ms = 0; ms <= 3 * H; ms += 7 * 60_000) {
      const at = originalStepMs(steps, ms);
      assert.ok(steps.includes(at));
      assert.equal(fluidSegment(steps, at).progress, 0);
      assert.ok(at <= ms && ms - at < H);
    }
    assert.equal(originalStepMs(steps, H + 59 * 60_000), H);
    assert.equal(originalStepMs(steps, 5 * H), 3 * H);
  });
  test("hybrid is the default for missing or invalid preferences", () => {
    assert.equal(parseForecastAnimation(null), "d2");
    assert.equal(parseForecastAnimation(undefined), "d2");
    assert.equal(parseForecastAnimation("x"), "d2");
  });
  test("original model hours remain an option and stored choices are kept", () => {
    assert.equal(parseForecastAnimation("fluid"), "d2");
    assert.equal(parseForecastAnimation("original"), "original");
    assert.equal(parseForecastAnimation("hybrid"), "hybrid");
  });
});

describe("Variante «Klar»: Originalraster halten, dann kurzer Übergang", () => {
  const H = 3_600_000;
  const steps = [0, 300_000, 600_000, 600_000 + H, 600_000 + 2 * H];
  test("ein Stundenschritt dauert 800 ms", () => {
    assert.equal(HOLD_HOUR_MS, 800);
    assert.equal(advanceFluid({ ms: 600_000, hold: 0 }, 800, steps, 1, HOLD_HOUR_MS).ms, 600_000 + H);
  });
  test("620 ms unverändertes Originalraster, dann 180 ms Übergang", () => {
    for (const ms of [0, 200, 400, 620]) assert.equal(holdWeight(ms / 800, 180), 0);
    assert.ok(holdWeight(621 / 800, 180) > 0);
    assert.ok(Math.abs(holdWeight(710 / 800, 180) - 0.5) < 1e-9);
    assert.equal(holdWeight(1, 180), 1);
  });
  test("Übergangsdauern 100 und 250 ms halten 700 bzw. 550 ms", () => {
    assert.equal(holdWeight(700 / 800, 100), 0);
    assert.ok(holdWeight(701 / 800, 100) > 0);
    assert.equal(holdWeight(550 / 800, 250), 0);
    assert.ok(holdWeight(551 / 800, 250) > 0);
  });
  test("die angezeigte Zeit ist die des gezeigten Modellzustands", () => {
    const a = 600_000;
    assert.equal(holdShownMs(steps, a + H * 0.5, 180), a);
    assert.equal(holdShownMs(steps, a + H * (700 / 800), 180), a);
    assert.equal(holdShownMs(steps, a + H * (720 / 800), 180), a + H);
  });
  test("Mess- und Nowcast-Schritte im 5-Minuten-Raster bleiben stufenlos", () => {
    assert.equal(holdApplies(5 * 60_000), false);
    assert.equal(holdApplies(15 * 60_000), true);
    assert.equal(holdShownMs(steps, 150_000, 180), 150_000);
  });
  test("unbekannte Übergangsdauer fällt auf 180 ms zurück", () => {
    assert.equal(parseHoldTransition(null), 180);
    assert.equal(parseHoldTransition("999"), 180);
    assert.equal(parseHoldTransition("250"), 250);
    assert.equal(parseForecastAnimation("hold"), "d2");
  });
});

describe("Variante «Natürlich»: Raster halten, dann Mengen mischen", () => {
  const H = 3_600_000;
  const steps = [0, 300_000, 600_000, 600_000 + H, 600_000 + 2 * H];
  test("die erste Hälfte des Schritts steht das unveränderte Raster", () => {
    assert.equal(NATURAL_HOLD, 0.5);
    for (const p of [0, 0.2, 0.5]) assert.equal(naturalWeight(p), 0);
    assert.ok(naturalWeight(0.51) > 0);
    assert.ok(Math.abs(naturalWeight(0.75) - 0.5) < 1e-9);
    assert.equal(naturalWeight(1), 1);
  });
  test("gleiche Abspielgeschwindigkeit wie «Fliessend»", () => {
    assert.equal(advanceFluid({ ms: 600_000, hold: 0 }, 1400, steps, 1).ms, 600_000 + H);
  });
  test("die angezeigte Zeit ist die des überwiegend gezeigten Modellzustands", () => {
    const a = 600_000;
    assert.equal(naturalShownMs(steps, a + H * 0.7), a);
    assert.equal(naturalShownMs(steps, a + H * 0.8), a + H);
    assert.equal(naturalShownMs(steps, 150_000), 150_000);
  });
  test("die Wahl bleibt lesbar, Unbekanntes fällt auf Hybrid", () => {
    assert.equal(parseForecastAnimation("natural"), "d2");
    assert.equal(parseForecastAnimation("naturally"), "d2");
  });
});

describe("Testvariante «Bildsequenz»: Modellstunden als unveränderte Einzelbilder", () => {
  const H = 3_600_000;
  // 5-Minuten-Schritte (Messung/Nowcast), danach Modellstunden.
  const steps = [0, 300_000, 600_000, 600_000 + H, 600_000 + 2 * H];
  test("Modellstunden werden nie gemischt", () => {
    for (const p of [0, 0.25, 0.5, 0.99]) assert.equal(sequenceWeight(H, p), 0);
  });
  test("Messung und Nowcast (5-Minuten-Schritte) laufen unverändert linear", () => {
    for (const p of [0, 0.25, 0.5, 0.99]) assert.equal(sequenceWeight(300_000, p), p);
    assert.equal(advanceFluid({ ms: 0, hold: 0 }, 200, steps, 1, 300).ms, 300_000);
  });
  test("wählbar sind 250, 300 und 350 ms je Modellstunde", () => {
    assert.deepEqual([...SEQUENCE_STEPS], [250, 300, 350]);
    for (const ms of SEQUENCE_STEPS) assert.equal(advanceFluid({ ms: 600_000, hold: 0 }, ms, steps, 1, ms).ms, 600_000 + H);
    assert.equal(parseSequenceStep("350"), 350);
    assert.equal(parseSequenceStep("400"), 300);
    assert.equal(parseSequenceStep(null), 300);
  });
  test("die Uhr zeigt die stehende Modellstunde, im Messteil die laufende Zeit", () => {
    assert.equal(sequenceShownMs(steps, 600_000 + H * 0.9), 600_000);
    assert.equal(sequenceShownMs(steps, 600_000 + H), 600_000 + H);
    assert.equal(sequenceShownMs(steps, 150_000), 150_000);
  });
  test("die Wahl bleibt lesbar", () => {
    assert.equal(parseForecastAnimation("sequence"), "d2");
  });
});

describe("Natürlich – Advektion Test", () => {
  const H = 3_600_000;
  const base = Date.UTC(2026, 11, 10, 6);
  const at = (ms: number) => new Date(ms).toISOString();
  test("removed advection preference falls back to hybrid", () => {
    assert.ok(!FORECAST_ANIMATION_OPTIONS.some((o) => o.value === "advect"));
    assert.equal(parseForecastAnimation("advect"), "d2");
    assert.equal(parseForecastAnimation(null), "d2");
  });
  test("adds computed quarter frames to the timeline only where they exist", () => {
    const frames = [
      { t: at(base), source: "icon-ch1" },
      { t: at(base + H / 4), source: "icon-ch1", computed: true },
      { t: at(base + H / 2), source: "icon-ch1", computed: true },
      { t: at(base + (3 * H) / 4), source: "icon-ch1", computed: true },
      { t: at(base + H), source: "icon-ch1" },
      { t: at(base + 2 * H), source: "icon-ch1" },
    ];
    assert.deepEqual(buildTimelineSteps(frames, base - H).map((ms) => (ms - base) / 60_000), [0, 15, 30, 45, 60, 120]);
    assert.deepEqual(buildTimelineSteps(frames.filter((f) => !f.computed), base - H).map((ms) => (ms - base) / 60_000), [0, 60, 120]);
  });
  test("plays a model hour in the same time with or without in-between frames", () => {
    const quarter = advectQuarterMs(300);
    assert.equal(4 * fluidStepDuration(15 * 60_000, 1, 300, quarter), fluidStepDuration(H, 1, 300, quarter));
    // Ohne Angabe bleibt das bisherige Viertelstundentempo unverändert.
    assert.equal(fluidStepDuration(15 * 60_000, 1, 300), FLUID_QUARTER_MS);
  });
  test("shows every native ICON-D2 quarter hour, not only full hours", () => {
    const frames = [0, 15, 30, 45, 60, 75, 90, 105, 120].map((m) => ({ t: at(base + (m * H) / 60), source: "icon-d2" }));
    assert.deepEqual(buildTimelineSteps(frames, base - H).map((ms) => (ms - base) / 60_000), [0, 15, 30, 45, 60, 75, 90, 105, 120]);
  });

  test("never blends computed frames either", () => {
    assert.equal(sequenceWeight(15 * 60_000, 0.5), 0);
    assert.equal(sequenceShownMs([base, base + H / 4, base + H / 2], base + H / 4 + 1000), base + H / 4);
  });
});

describe("test variant «Natürlich – Hybrid Test»", () => {
  const M = 60_000;
  const base = Date.UTC(2026, 11, 10, 6);
  test("is selectable, stored and the default", () => {
    assert.deepEqual(FORECAST_ANIMATION_OPTIONS.map((o) => o.value), ["d2", "hybrid", "original"]);
    assert.equal(parseForecastAnimation("hybrid-local"), "d2");
    // ICON-D2 ist nur eine wählbare Testvariante, nie der Standard.
    assert.equal(parseForecastAnimation("d2"), "d2");
    assert.equal(parseForecastAnimation(null), "d2");
    assert.equal(parseForecastAnimation("hybrid"), "hybrid");
    assert.equal(parseForecastAnimation("anything"), "d2");
    assert.equal(parseHybridQuarter("200"), 200);
    assert.equal(parseHybridQuarter("17"), HYBRID_QUARTER_DEFAULT);
  });
  test("leaves the measured radar fluid", () => {
    assert.equal(hybridWeight(5 * M, 0.4, "radar", "radar"), 0.4);
  });
  test("shows original ICON-D2 quarter hours as unblended single frames", () => {
    assert.equal(hybridWeight(15 * M, 0.6, "icon-d2", "icon-d2"), 0);
    assert.equal(hybridWeight(15 * M, 0.6, "nowcast", "icon-d2"), 0);
    assert.equal(hybridWeight(60 * M, 0.6, "icon-d2", "icon-ch2"), 0);
  });
  test("shows nowcast frames as unblended single frames", () => {
    assert.equal(hybridWeight(5 * M, 0.9, "nowcast", "nowcast"), 0);
    assert.equal(hybridWeight(5 * M, 0.9, "radar", "nowcast"), 0);
  });
  test("never blends across a change of data source", () => {
    assert.equal(hybridWeight(5 * M, 0.9, "nowcast", "icon-ch1"), 0);
    assert.equal(hybridWeight(60 * M, 0.9, "icon-ch1", "icon-ch2"), 0);
  });
  test("switches computed quarter frames hard", () => {
    assert.equal(hybridWeight(15 * M, 0.99, "icon-ch1", "icon-ch1"), 0);
  });
  test("steps whole model hours through quarter states of the rain amount", () => {
    assert.deepEqual([0, 0.2, 0.25, 0.49, 0.5, 0.74, 0.75, 0.999].map((p) => hybridWeight(60 * M, p, "icon-ch2", "icon-ch2")),
      [0, 0, 0.25, 0.25, 0.5, 0.5, 0.75, 0.75]);
  });
  test("the clock names the state actually shown", () => {
    const steps = [base - 5 * M, base, base + 5 * M, base + 60 * M, base + 120 * M];
    const src = ["radar", "radar", "nowcast", "icon-ch2", "icon-ch2"];
    assert.equal(hybridShownMs(steps, base - 2 * M, src), base - 2 * M); // Messung läuft
    assert.equal(hybridShownMs(steps, base + 3 * M, src), base); // letzte Messung steht bis zum Nowcastbild
    assert.equal(hybridShownMs(steps, base + 40 * M, src), base + 5 * M); // Nowcast steht bis zur Modellstunde
    assert.equal(hybridShownMs(steps, base + 60 * M + 40 * M, src), base + 60 * M + 30 * M); // 15-Minuten-Zustand
  });
  test("a model hour lasts four quarter frames; nowcast frames get their own pace, measurement stays", () => {
    assert.equal(hybridHourMs(150), 600);
    assert.equal(hybridNowcastMs(150), 120);
    assert.equal(hybridNowcastMs(50), 80);
    const steps = [base - 5 * M, base, base + 5 * M, base + 10 * M];
    const pace = { fromMs: base, fiveMs: 120 };
    // Messschritt: unverändert 200 ms für fünf Minuten.
    assert.equal(advanceFluid({ ms: base - 5 * M, hold: 0 }, 100, steps, 1, 600, 150, pace).ms, base - 2.5 * M);
    // Nowcastschritt: 120 ms für fünf Minuten.
    assert.equal(advanceFluid({ ms: base, hold: 0 }, 60, steps, 1, 600, 150, pace).ms, base + 2.5 * M);
    // Ohne Angabe (alle anderen Modi) bleibt alles beim Alten.
    assert.equal(advanceFluid({ ms: base, hold: 0 }, 100, steps, 1).ms, base + 2.5 * M);
  });
});
