"""build_case.py name run(YYYY-MM-DDTHH) start end d2src(dwd|om) → {name}_d2.npz (15 min), {name}_ch1.npz (stündlich)."""
import sys
from src import *
from concurrent.futures import ThreadPoolExecutor
name, run_s, a, b, src = sys.argv[1:6]
run = datetime.fromisoformat(run_s).replace(tzinfo=UTC); t0 = datetime.fromisoformat(a).replace(tzinfo=UTC); t1 = datetime.fromisoformat(b).replace(tzinfo=UTC)
q = [t0 + timedelta(minutes=15 * k) for k in range(int((t1 - t0).total_seconds() // 900) + 1)]
hrs = [t0 + timedelta(hours=k) for k in range(int((t1 - t0).total_seconds() // 3600) + 1)]
mins = lambda t: int((t - run).total_seconds() // 60)
ci = d2_cells(); cc = ch1_cells(); R = lambda v: v.reshape(NLAT, NLON)
# ---------- ICON-D2
if src == "dwd":
    jobs = [(v, mins(t) - d) for t in q for v in ("TOT_PREC", "SNOW_GSP") for d in (0, 15)] + [("HZEROCL", mins(t)) for t in q] \
         + [(v, mins(h)) for h in hrs for v in ("T_2M", "TD_2M")] + [(v, mins(t)) for t in q for v in ("PRR_GSP", "PRS_GSP", "PRG_GSP")] + [("HSURF", 0)]
    with ThreadPoolExecutor(8) as ex: list(ex.map(lambda j: dwd(j[0], run, j[1]), set(jobs)))
    acc = lambda v, t: np.clip(dwd(v, run, mins(t)) - dwd(v, run, mins(t) - 15), 0, None)[ci]
    P = [4 * acc("TOT_PREC", t) for t in q]; SN = [0.7 * 4 * acc("SNOW_GSP", t) for t in q]
    FZ = [dwd("HZEROCL", run, mins(t))[ci] for t in q]
    RATE = [3600 * sum(np.nan_to_num(dwd(v, run, mins(t))) for v in ("PRR_GSP", "PRS_GSP", "PRG_GSP"))[ci] for t in q]
    TH = [dwd("T_2M", run, mins(h))[ci] - 273.15 for h in hrs]; DH = [dwd("TD_2M", run, mins(h))[ci] - 273.15 for h in hrs]
    elev = dwd("HSURF", run, 0)[ci]
else:
    M15, MH = "dwd_icon_d2_native_15min", "dwd_icon_d2_native"
    with ThreadPoolExecutor(6) as ex:
        list(ex.map(lambda t: om(M15, run, t, "precipitation"), q)); list(ex.map(lambda t: om(MH, run, t, "temperature_2m"), hrs))
    P = [4 * om(M15, run, t, "precipitation")[ci] for t in q]; SN = [0.7 * 4 * om(M15, run, t, "snowfall_water_equivalent")[ci] for t in q]
    FZ = [om(M15, run, t, "freezing_level_height")[ci] for t in q]; RATE = [np.full(ci.shape, np.nan, np.float32) for t in q]
    TH = [om(MH, run, h, "temperature_2m")[ci] for h in hrs]; DH = [dew(TH[i], om(MH, run, h, "relative_humidity_2m")[ci]) for i, h in enumerate(hrs)]
    import omfiles
    elev = np.asarray(omfiles.OmFileReader(get(f"{S3}/data/dwd_icon_d2_native/static/HSURF.om", "dl/om/d2_hsurf.om"))[...]).squeeze()[ci]
    # Höhenwind 850/700 hPa (Ersatzquelle der Hybridanimation)
    pts = None
def lin(H, t):  # 2-m-Temperatur/Taupunkt liegen nur stündlich vor: lineare Zeitinterpolation (nur für die Phasenbestimmung)
    k = (t - t0).total_seconds() / 3600; i = min(int(k), len(H) - 2) if len(H) > 1 else 0; f = k - i
    return H[i] * (1 - f) + H[min(i + 1, len(H) - 1)] * f
elev = np.where((elev < -100) | ~np.isfinite(elev), 400.0, elev)
np.savez(f"{name}_d2.npz", times=np.array([t.strftime("%Y-%m-%dT%H:%M") for t in q]), lats=LATS, lons=LONS, elev=R(elev),
         precipitation=np.array([R(np.nan_to_num(p)) for p in P]), snowfall=np.array([R(np.nan_to_num(s)) for s in SN]),
         temperature_2m=np.array([R(lin(TH, t)) for t in q]), dew_point_2m=np.array([R(lin(DH, t)) for t in q]),
         freezing_level_height=np.array([R(f) for f in FZ]), rate=np.array([R(r) for r in RATE]))
# ---------- ICON-CH1 (stündlich, gleicher Laufbeginn)
M = "meteoswiss_icon_ch1"
with ThreadPoolExecutor(4) as ex: list(ex.map(lambda h: om(M, run, h, "precipitation"), hrs))
import omfiles
ce = np.asarray(omfiles.OmFileReader(get(f"{S3}/data/meteoswiss_icon_ch1/static/HSURF.om", "dl/om/ch1_hsurf.om"))[...]).ravel()[cc]
ce = np.where((ce < -100) | ~np.isfinite(ce), 400.0, ce)
out = {k: [] for k in ("precipitation", "snowfall", "temperature_2m", "dew_point_2m", "freezing_level_height")}
for h in hrs:
    g = lambda v: om(M, run, h, v).ravel()[cc]
    p = np.nan_to_num(g("precipitation")); t = g("temperature_2m"); sh = g("snowfall_height")
    frac = np.clip((ce - (sh - 150.0)) / 150.0, 0, 1); frac = np.where(np.isfinite(sh), frac, (t <= 1.0).astype(np.float32))
    out["precipitation"].append(R(p)); out["snowfall"].append(R(0.7 * p * frac)); out["temperature_2m"].append(R(t))
    out["dew_point_2m"].append(R(dew(t, g("relative_humidity_2m")))); out["freezing_level_height"].append(R(g("freezing_level_height")))
np.savez(f"{name}_ch1.npz", times=np.array([h.strftime("%Y-%m-%dT%H:%M") for h in hrs]), lats=LATS, lons=LONS, elev=R(ce), **{k: np.array(v) for k, v in out.items()})
D = np.load(f"{name}_d2.npz"); C = np.load(f"{name}_ch1.npz")
print(name, "D2", D["precipitation"].shape, "max %.1f mm/h nass %.1f%%" % (D["precipitation"].max(), (D["precipitation"] >= .1).mean() * 100),
      "| CH1", C["precipitation"].shape, "max %.1f nass %.1f%%" % (C["precipitation"].max(), (C["precipitation"] >= .1).mean() * 100),
      "| elev D2 %.0f–%.0f CH1 %.0f–%.0f" % (D["elev"].min(), D["elev"].max(), C["elev"].min(), C["elev"].max()))
