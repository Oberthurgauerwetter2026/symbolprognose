"""Berechnet die 15-Minuten-Zustände der produktiven Hybridanimation (unverändertes Verfahren) als Zahlenfelder."""
import sys, json
sys.path.insert(0, '/dev-server/scripts')
from src import *
import _advect_variant as av, _advect_interp as ai, _ch_winds as cw
from _phase import freezing_rain_point, phase_temp
def frames_of(D, source="icon-ch1", shift=timedelta(0)):
    n_lat, n_lon = D["elev"].shape; elev = D["elev"].reshape(-1).tolist(); out = []
    for i, ts in enumerate(D["times"]):
        t = datetime.fromisoformat(str(ts)).replace(tzinfo=UTC) + shift
        p = np.nan_to_num(D["precipitation"][i]).astype(np.float32); pv = p.reshape(-1).tolist()
        snow = np.nan_to_num(D["snowfall"][i]).reshape(-1).tolist(); temp = D["temperature_2m"][i].reshape(-1).tolist()
        dw = D["dew_point_2m"][i].reshape(-1).tolist(); fzl = D["freezing_level_height"][i].reshape(-1).tolist()
        out.append(dict(source=source, t=t, n_lat=n_lat, n_lon=n_lon, grid=p, snow=snow, temp=phase_temp(temp, dw, fzl, elev, pv).tolist(), raw_temp=temp, dew=dw,
                        fzra=freezing_rain_point(pv, snow, temp, fzl, elev).tolist(), elev=elev, measured=None, min_area_px=14))
    return out
def winds_for(name, run, hrs, shift=timedelta(0)):
    """Rangfolge wie im Import: ICON-CH1-Wind desselben Laufs (Archiv), sonst ICON-D2 850/700 hPa."""
    key = lambda t: (t + shift).strftime("%Y-%m-%dT%H"); src = []
    try:
        a = json.load(open(f"wa_{run:%Y%m%dT%H}.json")); w = cw.as_winds(a, av.WIND_ROWS, av.WIND_COLS)
        if w:
            w["times"] = [key(datetime.fromisoformat(k.replace("Z", "+00:00")) if "+" in k or "Z" in k else datetime.fromisoformat(k + ":00").replace(tzinfo=UTC)) for k in w["times"]]
            src.append((av.WIND_NATIVE, w))
    except Exception as e: print("kein ICON-CH1-Windarchiv:", repr(e)[:80])
    try:
        from scipy.spatial import cKDTree
        import src as _s; d2_cells(); la, lo = _s._idx["d2ll"]; pts = av.wind_points(BBOX); c = np.cos(np.radians(47.6))
        _, wi = cKDTree(np.c_[la, lo * c]).query(np.c_[[p[0] for p in pts], [p[1] * c for p in pts]])
        d = {"times": [], "u": [], "v": []}
        for h in hrs:
            g = lambda v: om("dwd_icon_d2_native", run, h, v)[wi].astype(np.float64).reshape(av.WIND_ROWS, av.WIND_COLS)
            u, v = ai.layer_mean(g("wind_u_component_850hPa"), g("wind_v_component_850hPa"), g("wind_u_component_700hPa"), g("wind_v_component_700hPa"))
            d["times"].append(key(h)); d["u"].append(u.tolist()); d["v"].append(v.tolist())
        src.append((av.WIND_D2, d))
    except Exception as e: print("kein ICON-D2-Wind:", repr(e)[:80])
    return src
if __name__ == "__main__":
    name, run_s = sys.argv[1:3]; run = datetime.fromisoformat(run_s).replace(tzinfo=UTC)
    C = np.load(f"{name}_ch1.npz"); fr = frames_of(C); hrs = [f["t"] for f in fr]
    import os
    W = [(av.WIND_D2, json.load(open(f"{name}_winds.json")))] if os.path.exists(f"{name}_winds.json") else winds_for(name, run, hrs); print("Windquellen", [(n, w["times"][:2]) for n, w in W])
    T, G, K, info = [], [], [], []
    for a, b in zip(fr, fr[1:]):
        mids, inf = av.pair_frames(a, b, W, BBOX); info.append({k: (v if not isinstance(v, datetime) else av.iso(v)) for k, v in inf.items()})
        for f, k in [(a, "original")] + [(m, inf["mode"]) for m in mids]:
            T.append(f["t"].strftime("%Y-%m-%dT%H:%M")); G.append(np.asarray(f["grid"], np.float32).reshape(NLAT, NLON)); K.append(k)
    T.append(fr[-1]["t"].strftime("%Y-%m-%dT%H:%M")); G.append(np.asarray(fr[-1]["grid"], np.float32).reshape(NLAT, NLON)); K.append("original")
    np.savez(f"{name}_hyb.npz", times=np.array(T), precipitation=np.array(G), kind=np.array(K)); json.dump(info, open(f"{name}_hyb.json", "w"), default=str)
    for i in info: print(i.get("t", "")[11:16] if isinstance(i.get("t"), str) else "", {k: (round(v, 2) if isinstance(v, float) else v) for k, v in i.items() if k != "t"})
