"""Meteorologisch kontrollierte Advektions-Zwischenbilder (EXPERIMENTELL).

Nicht im produktiven Ingest verdrahtet. Berechnet zwischen zwei originalen
Modellstunden P0 (t) und P1 (t+1 h) Zwischenzustände, indem beide Felder
entlang eines räumlich variablen Windfeldes aufeinander zu verlagert und
zeitlich gewichtet werden (beidseitige Semi-Lagrange-Interpolation).

Grundsätze:
- Die Richtung kommt ausschliesslich aus dem Modellwind (Schichtmittel
  850/700 hPa). Es wird KEINE Bewegung aus den Niederschlagsbildern geschätzt
  (kein Optical Flow) und keine Zugrichtung erzwungen.
- Die Modellfelder selbst entscheiden, ob und wo verlagert wird: Nur ein
  gemeinsamer Tempofaktor wird geprüft, und nur wo die Verlagerung P1 klar
  besser erklärt als «bleibt an Ort», bewegt sich das Feld. Ortsfester
  Stauniederschlag bleibt dadurch stehen und ändert nur seine Intensität.
- Erklärt der Wind die Stundenentwicklung nicht deutlich besser als Stillstand,
  gibt es keine Zwischenbilder (Rückfall auf die diskrete Originalsequenz).
- tau = 0 und tau = 1 liefern exakt P0 bzw. P1; jeder Zwischenwert ist eine
  konvexe Mischung abgetasteter Originalwerte, es entsteht nie mehr
  Niederschlag als in den Originalstunden.
- Die Niederschlagsphase wird NICHT mitverlagert: Sie ist am Zielort aus den
  zeitlich interpolierten meteorologischen Feldern und dem DEM zu bestimmen.

Die Zwischenbilder sind berechnete Zwischenzustände, keine originalen
ICON-Viertelstundenprognosen, und dürfen nie so bezeichnet werden.
"""
from __future__ import annotations

import numpy as np

#: Anteil des 850-hPa-Windes am Schichtmittel (850 dominiert, 700 ist föhnanfällig).
W850 = 0.65
#: Geprüfte Tempofaktoren relativ zum Schichtwind (Niederschlag zieht oft langsamer).
ALPHAS = (0.0, 0.25, 0.5, 0.75, 1.0, 1.25)
#: Mindestgewinn gegenüber Stillstand, sonst keine Zwischenbilder.
MIN_SKILL = 0.10
#: Relativer Treffergewinn, ab dem ein Ort voll als bewegt gilt.
LOCAL_GAIN = 0.15
#: Nasse Fläche, unter der keine Aussage möglich ist.
MIN_WET_FRACTION = 0.005
WET_MMH = 0.1


def wind_uv(speed_ms, direction_deg):
    """Meteorologische Windrichtung (woher) → u (ostwärts), v (nordwärts) in m/s."""
    s = np.asarray(speed_ms, dtype=np.float64)
    d = np.deg2rad(np.asarray(direction_deg, dtype=np.float64))
    return -s * np.sin(d), -s * np.cos(d)


def layer_mean(u850, v850, u700, v700):
    """Schichtmittel 850/700 hPa; fehlt eine Schicht, zählt die andere allein."""
    out = []
    for a, b in ((u850, u700), (v850, v700)):
        a = np.asarray(a, dtype=np.float64)
        b = np.asarray(b, dtype=np.float64)
        both = W850 * a + (1 - W850) * b
        out.append(np.where(np.isfinite(a) & np.isfinite(b), both, np.where(np.isfinite(a), a, b)))
    return out[0], out[1]


def _resize_bilinear(grid, out_h: int, out_w: int):
    g = np.asarray(grid, dtype=np.float64)
    h, w = g.shape
    y = np.linspace(0, h - 1, out_h)
    x = np.linspace(0, w - 1, out_w)
    y0 = np.clip(np.floor(y).astype(int), 0, max(h - 2, 0))
    x0 = np.clip(np.floor(x).astype(int), 0, max(w - 2, 0))
    y1 = np.minimum(y0 + 1, h - 1)
    x1 = np.minimum(x0 + 1, w - 1)
    ty = (y - y0)[:, None]
    tx = (x - x0)[None, :]
    return ((g[y0][:, x0] * (1 - tx) + g[y0][:, x1] * tx) * (1 - ty)
            + (g[y1][:, x0] * (1 - tx) + g[y1][:, x1] * tx) * ty)


def displacement_px(u_ms, v_ms, shape, bbox, hours: float = 1.0):
    """Windgitter (Zeile 0 = Norden) → Verlagerung in Pixeln je `hours` im Bildraster.

    Rückgabe (dx, dy): dx nach Osten (Spalten), dy nach Süden (Zeilen) positiv.
    Fehlende Windwerte machen das ganze Feld ungültig (None)."""
    u = np.asarray(u_ms, dtype=np.float64)
    v = np.asarray(v_ms, dtype=np.float64)
    if u.size == 0 or not (np.isfinite(u).all() and np.isfinite(v).all()):
        return None
    h, w = shape
    lat_mid = 0.5 * (bbox["min_lat"] + bbox["max_lat"])
    m_per_px_x = (bbox["max_lon"] - bbox["min_lon"]) / w * 111_320.0 * np.cos(np.deg2rad(lat_mid))
    m_per_px_y = (bbox["max_lat"] - bbox["min_lat"]) / h * 110_540.0
    dx = _resize_bilinear(u, h, w) * 3600.0 * hours / m_per_px_x
    dy = -_resize_bilinear(v, h, w) * 3600.0 * hours / m_per_px_y
    return dx, dy


def _sample(field, y, x):
    """Bilineare Abtastung; ausserhalb des Bildes 0 und als ungültig markiert."""
    h, w = field.shape
    valid = (y >= 0) & (y <= h - 1) & (x >= 0) & (x <= w - 1)
    yc = np.clip(y, 0, h - 1)
    xc = np.clip(x, 0, w - 1)
    y0 = np.minimum(np.floor(yc).astype(int), h - 2) if h > 1 else np.zeros_like(yc, dtype=int)
    x0 = np.minimum(np.floor(xc).astype(int), w - 2) if w > 1 else np.zeros_like(xc, dtype=int)
    y1 = np.minimum(y0 + 1, h - 1)
    x1 = np.minimum(x0 + 1, w - 1)
    ty = yc - y0
    tx = xc - x0
    val = ((field[y0, x0] * (1 - tx) + field[y0, x1] * tx) * (1 - ty)
           + (field[y1, x0] * (1 - tx) + field[y1, x1] * tx) * ty)
    return np.where(valid, val, 0.0), valid


def advect(field, dx, dy, frac: float):
    """Feld um `frac` der Verlagerung (dx, dy) weitertragen (Semi-Lagrange, Mittelpunktregel).

    Negatives `frac` trägt das Feld gegen den Wind zurück. Liefert (Feld, gültig)."""
    f = np.asarray(field, dtype=np.float64)
    h, w = f.shape
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float64)
    if frac == 0:
        return f.copy(), np.ones_like(f, dtype=bool)
    # Verlagerung am Mittelpunkt der Bahn statt am Zielpunkt lesen.
    mx, _ = _sample(dx, yy - 0.5 * frac * dy, xx - 0.5 * frac * dx)
    my, _ = _sample(dy, yy - 0.5 * frac * dy, xx - 0.5 * frac * dx)
    mx = np.where(mx == 0, dx, mx)
    my = np.where(my == 0, dy, my)
    return _sample(f, yy - frac * my, xx - frac * mx)


def _box(a, r: int):
    """Gleitendes Mittel mit Radius r (separabel, Rand gespiegelt)."""
    if r <= 0:
        return a
    k = 2 * r + 1
    for axis in (0, 1):
        p = np.pad(a, [(r, r) if i == axis else (0, 0) for i in range(2)], mode="edge")
        c = np.cumsum(p, axis=axis, dtype=np.float64)
        c = np.concatenate([np.zeros_like(np.take(c, [0], axis=axis)), c], axis=axis)
        a = (np.take(c, range(k, c.shape[axis]), axis=axis) - np.take(c, range(0, c.shape[axis] - k), axis=axis)) / k
    return a


def _err(a, b, valid):
    """Mittlerer Fehler der Wurzel-Intensitäten (Kerne dominieren nicht alles)."""
    d = np.abs(np.sqrt(np.clip(a, 0, None)) - np.sqrt(np.clip(b, 0, None)))
    n = valid.sum()
    return float(d[valid].sum() / n) if n else float("inf")


def fit_motion(p0, p1, dx, dy, alphas=ALPHAS):
    """Prüft, ob der Modellwind die Entwicklung P0 → P1 erklärt.

    Rückgabe dict(alpha, skill, weight) oder None (→ diskrete Originalsequenz).
    `weight` (0…1 je Pixel) ist 1, wo die Verlagerung P1 klar besser trifft als
    Stillstand, und 0, wo der Niederschlag ortsfest ist (Stau)."""
    p0 = np.clip(np.nan_to_num(np.asarray(p0, dtype=np.float64)), 0, None)
    p1 = np.clip(np.nan_to_num(np.asarray(p1, dtype=np.float64)), 0, None)
    if dx is None or dy is None:
        return None
    wet = ((p0 >= WET_MMH) | (p1 >= WET_MMH)).mean()
    if wet < MIN_WET_FRACTION:
        return None
    s0, s1 = np.sqrt(p0), np.sqrt(p1)
    r = max(4, int(round(0.03 * max(p0.shape))))
    everywhere = np.ones_like(p0, dtype=bool)
    base = _err(p0, p1, everywhere)
    if base <= 0:
        return None
    best = None
    for a in alphas:
        if a <= 0:
            continue
        # Lokale Prüfung: Wo trifft die volle Verlagerung P1 besser als Stillstand?
        # Verlagert wird nur, wo dadurch Niederschlag auf Niederschlag der
        # Folgestunde trifft – und zwar klar besser als ohne Verlagerung.
        # Blosses Verschwinden am Startort zählt nicht als Treffer.
        fwd, valid = advect(p0, dx * a, dy * a, 1.0)
        hit_adv = _box(np.minimum(np.sqrt(fwd), s1), r)
        hit_per = _box(np.minimum(s0, s1), r)
        gain = (hit_adv - hit_per) / (hit_adv + hit_per + 1e-3)
        t = np.clip(gain / LOCAL_GAIN, 0.0, 1.0)
        local = t * t * (3 - 2 * t)
        # Entlang der ganzen Zugstrecke gültig machen: jeder Punkt, der stromauf
        # eines bestätigten Zielorts liegt, gehört zur bewegten Struktur.
        yy, xx = np.mgrid[0:p0.shape[0], 0:p0.shape[1]].astype(np.float64)
        weight = local
        for k in range(1, 9):
            ahead, _ = _sample(local, yy + dy * a * k / 8.0, xx + dx * a * k / 8.0)
            weight = np.maximum(weight, ahead)
        weight = np.clip(_box(weight, r), 0.0, 1.0)
        # Bewertet wird das tatsächlich verwendete, lokal gebremste Feld.
        pred, pv = advect(p0, dx * a * weight, dy * a * weight, 1.0)
        e = _err(np.where(pv, pred, p1), p1, everywhere)
        if best is None or e < best[1]:
            best = (a, e, weight)
    if best is None:
        return None
    skill = 1.0 - best[1] / base
    if skill < MIN_SKILL:
        return None
    return {"alpha": float(best[0]), "skill": float(skill), "weight": best[2]}


def interpolate(p0, p1, dx, dy, motion, tau: float):
    """Zwischenzustand bei tau ∈ [0, 1] zwischen den Originalstunden P0 und P1."""
    p0 = np.clip(np.nan_to_num(np.asarray(p0, dtype=np.float64)), 0, None)
    p1 = np.clip(np.nan_to_num(np.asarray(p1, dtype=np.float64)), 0, None)
    if tau <= 0:
        return p0
    if tau >= 1:
        return p1
    ex = dx * motion["alpha"] * motion["weight"]
    ey = dy * motion["alpha"] * motion["weight"]
    fwd, vf = advect(p0, ex, ey, tau)
    back, vb = advect(p1, ex, ey, -(1.0 - tau))
    wf = (1.0 - tau) * vf
    wb = tau * vb
    total = wf + wb
    return np.where(total > 0, (wf * fwd + wb * back) / np.where(total > 0, total, 1.0), 0.0)


def quarter_frames(p0, p1, dx, dy, taus=(0.25, 0.5, 0.75)):
    """15-Minuten-Zwischenbilder oder None, wenn die Bewegung nicht gesichert ist."""
    motion = fit_motion(p0, p1, dx, dy)
    if motion is None:
        return None
    return {"motion": motion, "frames": [interpolate(p0, p1, dx, dy, motion, t) for t in taus]}
