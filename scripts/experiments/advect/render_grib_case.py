"""Rendert einen GRIB-Fall über die echte Import-Aufbereitung: Standardbilder, Testbildfolge bisher (ICON-D2-Wind) und optimiert (ICON-CH1-Wind)."""
import sys, os, json, glob, time
sys.path.insert(0, '/dev-server/scripts')
import numpy as np
from datetime import datetime, timedelta, timezone
import ingest_openmeteo as om, _advect_variant as av, _advect_interp as ai
from _phase import freezing_rain_point, phase_temp
name, shift_h, run_src = sys.argv[1], int(sys.argv[2]), sys.argv[3]
UTC = timezone.utc; shift = timedelta(hours=shift_h)
D = np.load(f"{name}.npz"); BBOX = {"min_lat": 46.6, "max_lat": 48.6, "min_lon": 7.4, "max_lon": 11.6}
n_lat, n_lon = D["elev"].shape
times = [datetime.fromisoformat(str(t)).replace(tzinfo=UTC) + shift for t in D["times"]]
elev = D["elev"].reshape(-1).tolist(); frames = []
for i, t in enumerate(times):
    p = np.nan_to_num(D["precipitation"][i]).astype(np.float32); pv = p.reshape(-1).tolist()
    snow = np.nan_to_num(D["snowfall"][i]).reshape(-1).tolist()
    temp = D["temperature_2m"][i].reshape(-1).tolist(); dew = D["dew_point_2m"][i].reshape(-1).tolist()
    fzl = D["freezing_level_height"][i].reshape(-1).tolist()
    fzra = freezing_rain_point(pv, snow, temp, fzl, elev).tolist(); ptemp = phase_temp(temp, dew, fzl, elev, pv).tolist()
    frames.append(dict(source="icon-ch1", t=t, n_lat=n_lat, n_lon=n_lon, grid=p, snow=snow, temp=ptemp, raw_temp=temp, dew=dew,
                       fzra=fzra, elev=elev, measured=None, min_area_px=14))
key = lambda t: t.strftime("%Y-%m-%dT%H")
W = np.load("winds_d2.npz"); d2 = {"times": [], "u": [], "v": []}
for i, ts in enumerate(W["times"]):
    u8, v8 = ai.wind_uv(W["wind_speed_850hPa"][i], W["wind_direction_850hPa"][i]); u7, v7 = ai.wind_uv(W["wind_speed_700hPa"][i], W["wind_direction_700hPa"][i])
    u, v = ai.layer_mean(u8, v8, u7, v7)
    d2["times"].append(key(datetime.fromisoformat(str(ts)).replace(tzinfo=UTC) + shift)); d2["u"].append(u.tolist()); d2["v"].append(v.tolist())
nat = {"times": [], "u": [], "v": []}
for f in sorted(glob.glob(f"w/icon-ch1_{run_src[:13]}_*.npy")):
    lead = int(f[-7:-4]); a = np.load(f).reshape(2, 5, 8)
    nat["times"].append(key(datetime.fromisoformat(run_src.replace("Z", "+00:00")) + timedelta(hours=lead) + shift)); nat["u"].append(a[0].tolist()); nat["v"].append(a[1].tolist())
store = "/tmp/adv/r2/store"
def put(k, png):
    os.makedirs(os.path.dirname(f"{store}/{k}"), exist_ok=True); open(f"{store}/{k}", "wb").write(png)
def render(rough):
    def r(f):
        return om._render_frame_png(f["n_lat"], f["n_lon"], np.asarray(f["grid"], dtype=np.float32).reshape(-1).tolist(),
            min_area_px=14, snow_cm_row_major=f["snow"], temp_c_row_major=f["temp"], elev_row_major=f["elev"],
            fzra_row_major=f["fzra"], raw_temp_row_major=f["raw_temp"], dew_row_major=f["dew"], roughen=rough)
    return r
RUN = {"run": (datetime.fromisoformat(run_src.replace("Z", "+00:00")) + shift).strftime("%Y-%m-%dT%H:%M:%SZ"), "runStatus": "confirmed"}
now = datetime.now(UTC); out = {}; BASE = "http://127.0.0.1:9100"
t0 = time.time()
LIVE = name == "live"
if not LIVE:
    out["rough"] = av.build(frames, None, BBOX, render(True), put, BASE, now, RUN, budget_s=1e9)
    print("Standardbilder", out["rough"]["stats"], "Sek je Bild %.2f" % ((time.time() - t0) / max(1, out["rough"]["stats"]["rendered"])), flush=True)
    av.PREFIX = "radar/fa-old/"
    out["old"] = av.build(frames, d2, BBOX, render(False), put, BASE, now, RUN, budget_s=1e9)
    av.PREFIX = "radar/forecast-advect/"
out["new"] = av.build(frames, [(av.WIND_NATIVE, nat), (av.WIND_D2, d2)], BBOX, render(False), put, BASE, now, RUN, budget_s=1e9)
for k in [k for k in ("old", "new") if k in out]:
    print(k, out[k]["stats"], [(h["t"][11:13], h["mode"][:3], h.get("wind"), h.get("alpha"), h.get("skill")) for h in out[k]["hours"]], flush=True)
def forecast(m):
    return {"bbox": {"minLat": 46.6, "maxLat": 48.6, "minLon": 7.4, "maxLon": 11.6}, "generatedAt": m["generatedAt"],
            "version": om.VERSION, "coverage": 100, "hourlyCoverage": 100, "models": {"icon-ch1": RUN},
            "frames": [{"t": f["t"], "precipUrl": f["url"], "source": "icon-ch1", "hasPrecip": True} for f in m["frames"] if f["kind"] == "original"]}
empty = {**out["new"], "frames": [], "hours": []}
for v, adv in (("1", empty), ("2", out.get("old", empty)), ("3", out["new"])):
    d = f"/tmp/adv/r2/{name}-{v}/radar"; os.makedirs(d, exist_ok=True)
    if name != "live": json.dump(forecast(out["rough"]), open(f"{d}/forecast-frames.json", "w"))
    json.dump(adv, open(f"{d}/forecast-advect.json", "w"))
json.dump(out, open(f"{name}_manifests.json", "w")); print("fertig", name)
