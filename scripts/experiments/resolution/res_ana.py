"""res_ana.py name run — misst, wie viel räumliche Struktur derselben ICON-CH1-Prognose bei 3,4 / 2,1 / 1,1 km Abfrageraster in der Karte ankommt
(Feld nach der unveränderten Import-Glättung im Bildraster 840×400) und ob sich der erkennbare Zug der Animation ändert."""
import sys, json
sys.path.insert(0, '/dev-server/scripts')
from src import *
import ingest_openmeteo as omi, _advect_variant as av
from hyb import frames_of, winds_for
from scipy import ndimage
name, run_s = sys.argv[1:3]; run = datetime.fromisoformat(run_s).replace(tzinfo=UTC)
TAGS = ("66x96", "107x152", "202x287"); TH = sorted(t for t, _ in omi.PRECIP_SCALE)
up = lambda g: omi._upsample_smooth(np.flipud(g), 400, 840)
def contour(m): return int((m[1:] != m[:-1]).sum() + (m[:, 1:] != m[:, :-1]).sum())
def cells(m):
    l, n = ndimage.label(m); s = np.bincount(l.ravel())[1:]; return int((s >= 8).sum())
def hp(x): return x - ndimage.uniform_filter(x, size=(18, 27), mode="nearest")     # Struktur unter ~10 km
def shift(a, b, R):
    sa, sb = np.sqrt(a), np.sqrt(b); h, w = a.shape; best = (1e9, 0, 0)
    for dy in range(-R, R + 1):
        for dx in range(-R, R + 1):
            e = np.abs(sa[max(0, -dy):h - max(0, dy), max(0, -dx):w - max(0, dx)] - sb[max(0, dy):h + min(0, dy), max(0, dx):w + min(0, dx)]).mean()
            if e < best[0]: best = (e, dy, dx)
    e0 = np.abs(sa - sb).mean(); return np.array(best[1:], float), (1 - best[0] / e0 if e0 > 0 else 0.0)
def motion(series, lag, hours_per_step):
    """Zug je Kachel (3×4) wie im ICON-D2-Vergleich: «bewegt», wenn eine Verschiebung den Unterschied ≥15 % besser erklärt als Stillstand (≥7 km/h)."""
    n_lat, n_lon = series[0].shape
    KM = np.array([110.54 * 2.0 / (n_lat - 1), 111.32 * np.cos(np.radians(47.6)) * 4.2 / (n_lon - 1)]); R = int(round(47.0 / KM[0]))
    th, tw = n_lat // 3, n_lon // 4; out = []; wet = 0
    for i in range(0, len(series) - lag):
        a, b = series[i], series[i + lag]
        for ty in range(3):
            for tx in range(4):
                y0, x0 = ty * th, tx * tw; A = a[max(0, y0 - R):y0 + th + R, max(0, x0 - R):x0 + tw + R]; B = b[max(0, y0 - R):y0 + th + R, max(0, x0 - R):x0 + tw + R]
                ca, cb = a[y0:y0 + th, x0:x0 + tw], b[y0:y0 + th, x0:x0 + tw]
                if ((ca >= .3) | (cb >= .3)).mean() < 0.10: continue
                wet += 1; v, g = shift(A, B, R); kmh = v * KM / (lag * hours_per_step)
                if g >= 0.15 and np.hypot(*kmh) >= 7: out.append(g)
    return dict(nasse_kacheln=wet, bewegt=round(len(out) / max(wet, 1), 3))
F = {t: np.load(f"{name}_ch1_{t}.npz") for t in TAGS}; n = len(F[TAGS[0]]["times"]); res = {}
U = {t: [up(F[t]["precipitation"][i]) for i in range(n)] for t in TAGS}
for t in TAGS:
    r = {k: [] for k in ("rmse_rel", "korr", "anderes_farbband", "kontur_0.1", "kontur_1", "kontur_3", "zellen_1", "zellen_3", "spitze", "feinanteil")}
    for i in range(n):
        x, ref = U[t][i], U["202x287"][i]; wet = (x >= .1) | (ref >= .1)
        if wet.sum() < 500: continue
        r["rmse_rel"].append(float(np.sqrt(((x - ref)[wet] ** 2).mean()) / max(ref[wet].mean(), 1e-6))); r["korr"].append(float(np.corrcoef(x[wet], ref[wet])[0, 1]))
        r["anderes_farbband"].append(float((np.digitize(x, TH) != np.digitize(ref, TH))[wet].mean()))
        for th in (0.1, 1, 3):
            c = contour(ref >= th); r[f"kontur_{th}"].append(contour(x >= th) / c if c > 200 else np.nan)
        for th in (1, 3):
            c = cells(ref >= th); r[f"zellen_{th}"].append(cells(x >= th) / c if c >= 3 else np.nan)
        r["spitze"].append(float(x.max() / ref.max())); r["feinanteil"].append(float(hp(x).std() / hp(ref).std()))
    res[t] = {k: (round(float(np.nanmean(v)), 3) if len(v) and not np.all(np.isnan(v)) else None) for k, v in r.items()}
sp = []   # Varianzanteil des 1,1-km-Modellfelds bei Wellenlängen unter 6,8 km / 4,2 km (kleinste abbildbare Wellen bei 3,4 / 2,1 km Raster)
for i in range(n):
    g = F["202x287"]["precipitation"][i]; g = g - g.mean(); P = np.abs(np.fft.fft2(g * np.outer(np.hanning(g.shape[0]), np.hanning(g.shape[1])))) ** 2
    K = np.hypot(*np.meshgrid(np.fft.fftfreq(g.shape[0], d=1.1), np.fft.fftfreq(g.shape[1], d=1.1), indexing="ij"))
    if P.sum() > 0: sp.append([float(P[K > 1 / 6.8].sum() / P.sum()), float(P[K > 1 / 4.2].sum() / P.sum())])
res["varianzanteil_unter_6.8km_4.2km"] = np.mean(sp, axis=0).round(4).tolist() if sp else None
for t in TAGS:
    C = F[t]; fr = frames_of(C); W = winds_for(name, run, [f["t"] for f in fr]); nl, no = C["elev"].shape; S = []; modes = []
    for a, b in zip(fr, fr[1:]):
        mids, inf = av.pair_frames(a, b, W, BBOX); modes.append(inf["mode"])
        S += [np.asarray(f["grid"], np.float32).reshape(nl, no) for f in [a] + mids]
    S.append(np.asarray(fr[-1]["grid"], np.float32).reshape(nl, no))
    res[t]["hybrid_modi"] = modes
    d = [float(np.abs(S[i + 1] - S[i]).mean() / max((S[i] + S[i + 1]).mean() / 2, 1e-6)) for i in range(len(S) - 1)]; res[t]["aenderung15"] = round(float(np.mean(d)), 4)
    res[t]["zug_stunde"] = motion(list(C["precipitation"]), 1, 1.0)
    res[t]["zug_hybrid_30min"] = motion(S, 2, 0.25)
    print(name, t, json.dumps(res[t]), flush=True)
json.dump(res, open(f"{name}_resana.json", "w"), indent=1); print(name, "spektrum", res["varianzanteil_unter_6.8km_4.2km"], "FERTIG")
