"""Räumlich adaptive Verlagerung für Zwischenbilder (EXPERIMENTELL, nicht Standard).

Ergänzt `_advect_interp`: Dort entscheidet ein einziger Treffergewinn über das
ganze Bild, ob eine Modellstunde verlagert wird. Liegt neben ziehendem
Niederschlag ortsfester Stau im selben Bild, geht der Gewinn im Gesamtfehler
unter und die ganze Stunde bleibt ortsfest. Hier wird je Gebiet entschieden.

Grundsätze (unverändert streng):
- Die Richtung kommt nur aus dem Modellwind; aus den Niederschlagsbildern wird
  keine Bewegung geschätzt (kein Optical Flow) und keine Zugrichtung erzwungen.
- Entschieden wird je zusammenhängendem Niederschlagsgebiet: Nur der Tempofaktor
  entlang des Windes wird gewählt, und nur wenn die Verlagerung das ganze
  Gebiet in BEIDEN Richtungen klar besser erklärt als Stillstand (P0 vorwärts
  getragen trifft P1, P1 rückwärts getragen trifft P0). Neubildung, Auflösung
  und Stau erfüllen das nicht und bleiben ortsfest. Zusammenhängender
  Flächenniederschlag ist ein einziges Gebiet – dort gilt dieselbe Strenge wie
  bei der Entscheidung über das ganze Bild.
- Das zusammengesetzte Feld wird nochmals geprüft: es muss im bewegten Gebiet
  deutlich besser sein als Stillstand und darf das Gesamtbild nie verschlechtern.
  Sonst None (→ Menge am festen Ort).
- Zwischenwerte bleiben konvexe Mischungen der Originalstunden
  (`_advect_interp.interpolate`); die Originalstunden selbst bleiben exakt.
"""
from __future__ import annotations

import numpy as np

import _advect_interp as ai

#: Mindestgewinn eines Niederschlagsgebiets gegenüber Stillstand – in BEIDEN Richtungen.
MIN_OBJECT_SKILL = 0.25
#: Kleinste Gebietsgrösse (Anteil der Bildfläche), über die eine Aussage möglich ist.
MIN_OBJECT_AREA = 0.004
#: Mittlere Änderung (Wurzel-mm/h) im Gebiet, unter der nichts zu erklären ist.
MIN_CHANGE = 0.05
#: Mindestanteil der nassen Fläche, der sich bewegen muss.
MIN_MOVING = 0.03


def _sweep(mask, dx, dy, frac: float):
    """Maske entlang der Zugbahn um ±`frac` der Verlagerung ausstreichen."""
    h, w = mask.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    m = mask.astype(np.float64)
    out = m.copy()
    for k in range(1, 7):
        for sign in (-1.0, 1.0):
            part, _ = ai._sample(m, yy + sign * dy * frac * k / 6.0, xx + sign * dx * frac * k / 6.0)
            out = np.maximum(out, part)
    return out >= 0.5


def label(mask):
    """Zusammenhängende Gebiete (4er-Nachbarschaft) → Nummernfeld (0 = keines), Anzahl."""
    h, w = mask.shape
    lab = np.zeros((h, w), dtype=np.int32)
    n = 0
    for y0, x0 in zip(*np.nonzero(mask)):
        if lab[y0, x0]:
            continue
        n += 1
        lab[y0, x0] = n
        stack = [(int(y0), int(x0))]
        while stack:
            y, x = stack.pop()
            for yy, xx in ((y - 1, x), (y + 1, x), (y, x - 1), (y, x + 1)):
                if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not lab[yy, xx]:
                    lab[yy, xx] = n
                    stack.append((yy, xx))
    return lab, n


def fit_motion_local(p0, p1, dx, dy, alphas=ai.ALPHAS):
    """Wie `_advect_interp.fit_motion`, aber je zusammenhängendem Niederschlagsgebiet.

    Ein Gebiet (nasse Fläche beider Stunden, entlang der Zugbahn verbunden)
    wird nur verlagert, wenn die Verlagerung es als Ganzes in beiden
    Richtungen klar besser erklärt als Stillstand: P0 vorwärts getragen muss P1
    treffen und P1 rückwärts getragen P0. Eine einzelne Flanke genügt nicht –
    ein ortsfest schwächer werdendes Gebiet sähe dort wie Zug aus.

    Rückgabe dict(alpha=1.0, weight, skill, moving, speed) oder None. `weight`
    ist der örtliche Verlagerungsanteil am Modellwind (0 = ortsfest), passend
    zu `_advect_interp.interpolate`."""
    p0 = np.clip(np.nan_to_num(np.asarray(p0, dtype=np.float64)), 0, None)
    p1 = np.clip(np.nan_to_num(np.asarray(p1, dtype=np.float64)), 0, None)
    if dx is None or dy is None:
        return None
    wet = (p0 >= ai.WET_MMH) | (p1 >= ai.WET_MMH)
    if wet.mean() < ai.MIN_WET_FRACTION:
        return None
    s0, s1 = np.sqrt(p0), np.sqrt(p1)
    still = np.abs(s0 - s1)
    cand = [a for a in alphas if a > 0]
    lab, n = label(_sweep(wet, dx, dy, 0.5 * max(cand)))
    if n == 0:
        return None
    errs = []
    for a in cand:
        fwd, vf = ai.advect(p0, dx * a, dy * a, 1.0)
        back, vb = ai.advect(p1, dx * a, dy * a, -1.0)
        errs.append((np.where(vf, np.abs(np.sqrt(fwd) - s1), still), np.where(vb, np.abs(np.sqrt(back) - s0), still)))
    eff = np.zeros_like(p0)
    min_area = MIN_OBJECT_AREA * p0.size
    for k in range(1, n + 1):
        obj = lab == k
        area = int(obj.sum())
        base = float(still[obj].sum())
        if area < min_area or base / area < MIN_CHANGE:
            continue
        best = (MIN_OBJECT_SKILL, 0.0)
        for a, (ef, eb) in zip(cand, errs):
            skill = 1.0 - max(float(ef[obj].sum()), float(eb[obj].sum())) / base
            if skill >= best[0]:
                best = (skill, a)
        if best[1] > 0:
            eff[obj] = best[1]
    moving = eff > 0
    if not moving.any():
        return None
    share = float((moving & wet).sum() / max(1, wet.sum()))
    if share < MIN_MOVING:
        return None
    speed = float(np.median(eff[moving]))
    # Weicher Rand (die Gebiete sind durch trockene Streifen getrennt).
    eff = np.clip(ai._box(eff, 2), 0.0, max(cand))
    # Schlussprüfung am tatsächlich verwendeten Feld: nie schlechter als Stillstand.
    pred, pv = ai.advect(p0, dx * eff, dy * eff, 1.0)
    err = np.abs(np.sqrt(np.where(pv, pred, p1)) - s1)
    base_region = float(still[moving].sum())
    skill = 1.0 - float(err[moving].sum()) / base_region if base_region > 0 else 0.0
    if skill < MIN_OBJECT_SKILL or float(err.sum()) > float(still.sum()):
        return None
    return {"alpha": 1.0, "weight": eff, "skill": skill, "moving": share, "speed": speed}


def quarter_frames(p0, p1, dx, dy, taus=(0.25, 0.5, 0.75)):
    """15-Minuten-Zwischenbilder oder None, wenn nirgends eine Verlagerung gesichert ist."""
    motion = fit_motion_local(p0, p1, dx, dy)
    if motion is None:
        return None
    return {"motion": motion, "frames": [ai.interpolate(p0, p1, dx, dy, motion, t) for t in taus]}
