"""Vergleich ICON-CH1-Hybrid ↔ ICON-D2 (echte 15 Minuten) ↔ Radar, alles im Raster der Live-Prognose (66×96, ~3.4 km)."""
import sys, json
from src import *
from common import radar
from concurrent.futures import ThreadPoolExecutor
from scipy import ndimage
KM = np.array([110.54 * 2.0 / (NLAT - 1), 111.32 * np.cos(np.radians(47.6)) * 4.2 / (NLON - 1)])
def rad15(t):
    """Radar-Mittel der 15 Minuten bis t im Modellraster, Zeile 0 = Süden (wie die Modellfelder)."""
    fr = [radar(t - timedelta(minutes=m)) for m in (10, 5, 0)]
    if any(f is None for f in fr): return None
    g = np.mean(fr, axis=0); g = ndimage.uniform_filter(g, size=(3, 4), mode="nearest")
    yi = np.round((BBOX["max_lat"] - LATS) / 2.0 * (g.shape[0] - 1)).astype(int); xi = np.round((LONS - BBOX["min_lon"]) / 4.2 * (g.shape[1] - 1)).astype(int)
    return g[np.ix_(yi, xi)].astype(np.float32)
def shift(a, b, R=10):
    """Beste starre Verschiebung a→b (dy nach Norden, dx nach Osten, px) und Fehlergewinn gegenüber Stillstand."""
    sa, sb = np.sqrt(a), np.sqrt(b); h, w = a.shape; best = (1e9, 0, 0)
    for dy in range(-R, R + 1):
        for dx in range(-R, R + 1):
            e = np.abs(sa[max(0, -dy):h - max(0, dy), max(0, -dx):w - max(0, dx)] - sb[max(0, dy):h + min(0, dy), max(0, dx):w + min(0, dx)]).mean()
            if e < best[0]: best = (e, dy, dx)
    e0 = np.abs(sa - sb).mean()
    return np.array(best[1:], float), (1 - best[0] / e0 if e0 > 0 else 0.0)
def csi(p, t, th):
    a, b = p >= th, t >= th; u = (a | b).sum(); return (a & b).sum() / u if u else np.nan
def fss(p, t, th, n=5):
    a = ndimage.uniform_filter((p >= th).astype(float), n, mode="constant"); b = ndimage.uniform_filter((t >= th).astype(float), n, mode="constant")
    d = (a ** 2 + b ** 2).mean(); return 1 - ((a - b) ** 2).mean() / d if d > 0 else np.nan
def motion(series, lag=2, R=14):
    """Zug je Kachel (3×4 Kacheln) zwischen Zuständen im Abstand lag×15 min. Eine Kachel zählt als «bewegt»,
    wenn eine Verschiebung den Unterschied um ≥15 % besser erklärt als Stillstand (und ≥7 km/h beträgt)."""
    th, tw = NLAT // 3, NLON // 4; out = []; wet = 0
    for i in range(0, len(series) - lag):
        a, b = series[i], series[i + lag]
        if a is None or b is None: continue
        for ty in range(3):
            for tx in range(4):
                y0, x0 = ty * th, tx * tw; A = a[max(0, y0 - R):y0 + th + R, max(0, x0 - R):x0 + tw + R]; B = b[max(0, y0 - R):y0 + th + R, max(0, x0 - R):x0 + tw + R]
                ca, cb = a[y0:y0 + th, x0:x0 + tw], b[y0:y0 + th, x0:x0 + tw]
                if ((ca >= .3) | (cb >= .3)).mean() < 0.10: continue
                wet += 1; v, g = shift(A, B, R); kmh = v * KM / (lag * 0.25)
                if g >= 0.15 and np.hypot(*kmh) >= 7: out.append((kmh[1], kmh[0], g))   # ost, nord
    o = np.array(out) if out else np.zeros((0, 3))
    if not len(o): return dict(nasse_kacheln=wet, bewegt=0.0)
    u, v = np.median(o[:, 0]), np.median(o[:, 1])
    return dict(nasse_kacheln=wet, bewegt=round(len(o) / max(wet, 1), 2), kmh=round(float(np.hypot(u, v)), 1), aus_richtung=int(round((np.degrees(np.arctan2(-u, -v)) + 360) % 360)), gewinn=round(float(np.median(o[:, 2])), 2))
def run(name):
    D = np.load(f"{name}_d2.npz"); H = np.load(f"{name}_hyb.npz"); C = np.load(f"{name}_ch1.npz")
    T = [datetime.fromisoformat(str(t)).replace(tzinfo=UTC) for t in D["times"]]
    assert list(D["times"]) == list(H["times"])
    with ThreadPoolExecutor(8) as ex: list(ex.map(radar, sorted({t - timedelta(minutes=m) for t in T for m in (0, 5, 10)})))
    Rd = [rad15(t) for t in T]; d2 = list(D["precipitation"]); hy = list(H["precipitation"])
    ok = [i for i, r in enumerate(Rd) if r is not None]
    res = {"n": len(ok)}
    # stehende Stunde (Original-Modellstunden): jeweils letzte volle Stunde
    hold = [C["precipitation"][min(i // 4 + (1 if i % 4 else 0), len(C["precipitation"]) - 1)] for i in range(len(T))]  # CH1-Stunde, die t enthält (Summe bis volle Stunde)
    for key, S in (("CH1 Hybrid", hy), ("ICON-D2 15 min", d2), ("CH1 Stundenbild", hold)):
        m = []
        for i in ok:
            p, t = S[i], Rd[i]
            m.append([np.abs(p - t).mean(), p.mean() / max(t.mean(), 1e-6), csi(p, t, .3), csi(p, t, 2.0), fss(p, t, .3), fss(p, t, 2.0),
                      np.percentile(p, 99.5) / max(np.percentile(t, 99.5), 1e-6), (p >= .1).mean() / max((t >= .1).mean(), 1e-6)])
        res[key] = np.nanmean(m, axis=0).round(3).tolist()
    res["zug"] = {key: motion(S) for key, S in (("Radar", Rd), ("CH1 Hybrid", hy), ("ICON-D2 15 min", d2), ("CH1 Stundenbild", hold))}
    res["zug60"] = {key: motion(S, 4, 22) for key, S in (("Radar", Rd), ("CH1 Hybrid", hy), ("ICON-D2 15 min", d2))}
    # Veränderung von Zustand zu Zustand (15 min): Anteil «Form wandert» statt «pulsiert»
    def chg(S): return float(np.mean([np.abs(np.sqrt(S[i + 1]) - np.sqrt(S[i])).mean() for i in range(len(S) - 1) if S[i] is not None and S[i + 1] is not None]))
    res["aenderung15"] = {k: round(chg(S), 4) for k, S in (("Radar", Rd), ("CH1 Hybrid", hy), ("ICON-D2 15 min", d2))}
    # räumliche Detailschärfe: mittlerer Betrag des Gradienten / Mittelwert
    def detail(S): return float(np.mean([np.hypot(*np.gradient(s)).mean() / max(s.mean(), 1e-6) for s in S if s is not None and s.mean() > 0.02]))
    res["detail"] = {k: round(detail(S), 3) for k, S in (("Radar", Rd), ("CH1 Hybrid", hy), ("CH1 Originalstunde", list(C["precipitation"])), ("ICON-D2 15 min", d2))}
    # Summe über das Fenster (mm) und Höhenstufen
    sm = lambda S: np.sum([S[i] for i in ok], axis=0) * 0.25
    sr, sh, sd = sm(Rd), sm(hy), sm(d2); el = D["elev"]
    res["summe"] = {"Radar mm": round(float(sr.mean()), 2), "CH1 mm": round(float(sh.mean()), 2), "D2 mm": round(float(sd.mean()), 2),
                    "Korrelation CH1": round(float(np.corrcoef(sr.ravel(), sh.ravel())[0, 1]), 3), "Korrelation D2": round(float(np.corrcoef(sr.ravel(), sd.ravel())[0, 1]), 3)}
    res["hoehe"] = {f"{lo}-{hi} m": [round(float(x[(el >= lo) & (el < hi)].mean()), 2) for x in (sr, sh, sd)] for lo, hi in ((0, 600), (600, 1200), (1200, 4000))}
    # Datenprüfung ICON-D2
    q = D["precipitation"]; res["d2_viertel_korrelation"] = round(float(np.mean([np.corrcoef(q[i].ravel(), q[i + 1].ravel())[0, 1] for i in range(len(q) - 1) if q[i].max() > 0 and q[i + 1].max() > 0])), 3)
    res["d2_viertel_identisch"] = int(sum(np.array_equal(q[i], q[i + 1]) for i in range(len(q) - 1)))
    if np.isfinite(D["rate"]).any():
        r = D["rate"]; mid = [(r[i] + r[i - 1]) / 2 for i in range(1, len(r))]
        res["d2_summe_vs_momentanrate"] = {"Korrelation Summe↔Mittel der Momentanraten": round(float(np.mean([np.corrcoef(q[i].ravel(), mid[i - 1].ravel())[0, 1] for i in range(1, len(q))])), 3),
                                           "Korrelation Summe↔Momentanrate am Ende": round(float(np.mean([np.corrcoef(q[i].ravel(), r[i].ravel())[0, 1] for i in range(1, len(q))])), 3),
                                           "Mittel Summe mm/h": round(float(q[1:].mean()), 3), "Mittel Momentanrate mm/h": round(float(r[1:].mean()), 3)}
    # Stundensummen: 4 Viertel ICON-D2 gegen ICON-CH1-Stunde gegen Radar
    hh = []
    for k in range(1, len(C["times"])):
        i = 4 * k; rr = [Rd[j] for j in range(i - 3, i + 1)]
        if any(x is None for x in rr): continue
        t = np.mean(rr, axis=0); a = C["precipitation"][k]; b = np.mean(q[i - 3:i + 1], axis=0)
        hh.append([np.abs(a - t).mean(), np.abs(b - t).mean(), fss(a, t, .3), fss(b, t, .3), fss(a, t, 2.0), fss(b, t, 2.0)])
    res["stundensummen (CH1, D2)"] = dict(zip(["MAE CH1", "MAE D2", "FSS0.3 CH1", "FSS0.3 D2", "FSS2 CH1", "FSS2 D2"], np.nanmean(hh, axis=0).round(3).tolist()))
    np.savez(f"{name}_radar.npz", times=D["times"], precipitation=np.array([np.zeros((NLAT, NLON), np.float32) if r is None else r for r in Rd]), ok=np.array([r is not None for r in Rd]))
    return res
if __name__ == "__main__":
    out = {n: run(n) for n in sys.argv[1:]}; json.dump(out, open("ana.json", "w"), indent=1, ensure_ascii=False)
    for n, r in out.items():
        print("=====", n, "n", r["n"]); print("  [MAE, Menge/Radar, CSI.3, CSI2, FSS.3, FSS2, Spitze/Radar, Fläche/Radar]")
        for k, v in r.items():
            if k != "n": print("  ", k, json.dumps(v, ensure_ascii=False))
