import json, glob, numpy as np
from datetime import datetime, timedelta
NLAT, NLON = 40, 58; LATS = np.linspace(46.6, 48.6, NLAT); LONS = np.linspace(7.4, 11.6, NLON)
def load(tag): 
    out = []
    for f in sorted(glob.glob(f"west_{tag}/*.json"), key=lambda p: int(p.split("/")[-1][:-5])): out += json.load(open(f))
    return out
def arr(locs, grp, k, sel): return np.array([[np.nan if v is None else v for v in l[grp][k]] for l in locs], dtype=np.float32).T[sel].reshape(-1, NLAT, NLON)
A, B = "2026-11-29T19:00", "2026-11-30T02:00"
d2 = load("d2"); ch = load("ch1"); assert len(d2) == len(ch) == NLAT * NLON
tq = d2[0]["minutely_15"]["time"]; th = d2[0]["hourly"]["time"]; sq = slice(tq.index(A), tq.index(B) + 1); sh = slice(th.index(A), th.index(B) + 1)
el = lambda locs: np.array([l.get("elevation", 400) for l in locs], dtype=np.float32).reshape(NLAT, NLON)
T = arr(d2, "hourly", "temperature_2m", sh); Td = arr(d2, "hourly", "dew_point_2m", sh)
def lin(H): return np.array([H[min(i // 4, len(H) - 1)] * (1 - (i % 4) / 4) + H[min(i // 4 + 1, len(H) - 1)] * ((i % 4) / 4) for i in range(sq.stop - sq.start)])
np.savez("west_d2.npz", times=np.array(tq[sq]), lats=LATS, lons=LONS, elev=el(d2), precipitation=4 * np.nan_to_num(arr(d2, "minutely_15", "precipitation", sq)),
         snowfall=4 * np.nan_to_num(arr(d2, "minutely_15", "snowfall", sq)), temperature_2m=lin(T), dew_point_2m=lin(Td),
         freezing_level_height=arr(d2, "minutely_15", "freezing_level_height", sq), rate=np.full((sq.stop - sq.start, NLAT, NLON), np.nan, np.float32))
tc = ch[0]["hourly"]["time"]; sc = slice(tc.index(A), tc.index(B) + 1)
np.savez("west_ch1.npz", times=np.array(tc[sc]), lats=LATS, lons=LONS, elev=el(ch), **{k: (np.nan_to_num(arr(ch, "hourly", k, sc)) if k in ("precipitation", "snowfall") else arr(ch, "hourly", k, sc)) for k in ("precipitation", "snowfall", "temperature_2m", "dew_point_2m", "freezing_level_height")})
w = load("wind"); import sys; sys.path.insert(0, "/dev-server/scripts"); import _advect_variant as av
json.dump(av.parse_winds(w), open("west_winds.json", "w"))
D = np.load("west_d2.npz"); C = np.load("west_ch1.npz"); print("D2", D["precipitation"].shape, D["precipitation"].max(), "CH1", C["precipitation"].shape, C["precipitation"].max(), "Stunde D2 vs 4 Viertel:", float(np.abs(np.nan_to_num(arr(d2, 'hourly', 'precipitation', sh))[1:] - D["precipitation"].reshape(-1)[:0].sum()).mean()) if False else "")
q = D["precipitation"]; h = np.nan_to_num(arr(d2, "hourly", "precipitation", sh)); print("Kontrolle: Stundenwert − Mittel der 4 Viertel (mm/h):", float(np.abs(h[1:] - np.array([q[4 * k - 3:4 * k + 1].mean(axis=0) for k in range(1, len(h))])).max()))
