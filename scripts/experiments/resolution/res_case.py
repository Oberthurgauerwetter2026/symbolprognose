"""res_case.py name run(YYYY-MM-DDTHH) start end  (GRID=66x96|107x152|202x287)
ICON-CH1 desselben Laufs im gewählten Abfrageraster → {name}_ch1_{GRID}.npz.
Jeder Rasterpunkt erhält – wie beim heutigen Open-Meteo-Abruf – den Wert der nächstgelegenen Modellzelle; es wird nichts gemittelt oder geschärft."""
import sys, os
from src import *
name, run_s, a, b = sys.argv[1:5]; tag = os.environ.get("GRID", "66x96")
run = datetime.fromisoformat(run_s).replace(tzinfo=UTC); t0 = datetime.fromisoformat(a).replace(tzinfo=UTC); t1 = datetime.fromisoformat(b).replace(tzinfo=UTC)
hrs = [t0 + timedelta(hours=k) for k in range(int((t1 - t0).total_seconds() // 3600) + 1)]
cc = ch1_cells(); R = lambda v: v.reshape(NLAT, NLON); M = "meteoswiss_icon_ch1"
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
np.savez(f"{name}_ch1_{tag}.npz", times=np.array([h.strftime("%Y-%m-%dT%H:%M") for h in hrs]), lats=LATS, lons=LONS, elev=R(ce), **{k: np.array(v) for k, v in out.items()})
P = np.array(out["precipitation"]); print(name, tag, P.shape, "max %.1f mm/h nass %.1f%% eindeutige Modellzellen %d von %d Punkten" % (P.max(), (P >= .1).mean() * 100, len(np.unique(cc)), cc.size))
