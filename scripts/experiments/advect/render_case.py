"""Rendert einen Fall in vier Bildsätzen über die echte Import-Aufbereitung."""
import sys, os, json
sys.path.insert(0, '/dev-server/scripts')
import numpy as np
from datetime import datetime, timedelta, timezone
import ingest_openmeteo as om, _advect_variant as av
from _phase import freezing_rain_point, phase_temp
name, shift_days = sys.argv[1], int(sys.argv[2])
D = np.load(f"{name}.npz")
BBOX = {"min_lat": 46.6, "max_lat": 48.6, "min_lon": 7.4, "max_lon": 11.6}
n_lat, n_lon = D["elev"].shape
n = n_lat * n_lon
shift = timedelta(days=shift_days)
times = [datetime.fromisoformat(str(t)).replace(tzinfo=timezone.utc) + shift for t in D["times"]]
elev = D["elev"].reshape(-1).tolist()
frames = []
for i, t in enumerate(times):
    p = np.nan_to_num(D["precipitation"][i]).astype(np.float32)
    snow = np.nan_to_num(D["snowfall"][i]).reshape(-1).tolist()
    temp = D["temperature_2m"][i].reshape(-1).tolist(); dew = D["dew_point_2m"][i].reshape(-1).tolist()
    fzl = D["freezing_level_height"][i].reshape(-1).tolist(); pv = p.reshape(-1).tolist()
    fzra = freezing_rain_point(pv, snow, temp, fzl, elev).tolist()
    ptemp = phase_temp(temp, dew, fzl, elev, pv).tolist()
    frames.append(dict(source="icon-ch1", t=t, n_lat=n_lat, n_lon=n_lon, grid=p, snow=snow, temp=ptemp,
                       raw_temp=temp, dew=dew, fzra=fzra, elev=elev, measured=None, min_area_px=14))
raw = json.load(open("winds_raw.json"))
for loc in raw:
    loc["hourly"]["time"] = [(datetime.fromisoformat(t) + shift).strftime("%Y-%m-%dT%H:%M") for t in loc["hourly"]["time"]]
winds = av.parse_winds(raw)
store = "r2/store"
def put(key, png):
    os.makedirs(os.path.dirname(f"{store}/{key}"), exist_ok=True); open(f"{store}/{key}", "wb").write(png)
def render(rough):
    def r(f):
        return om._render_frame_png(f["n_lat"], f["n_lon"], np.asarray(f["grid"], dtype=np.float32).reshape(-1).tolist(),
            min_area_px=14, snow_cm_row_major=f["snow"], temp_c_row_major=f["temp"], elev_row_major=f["elev"],
            fzra_row_major=f["fzra"], raw_temp_row_major=f["raw_temp"], dew_row_major=f["dew"], roughen=rough)
    return r
RUN = {"run": "2026-12-09T15:00:00Z", "runStatus": "confirmed"}
now = datetime.now(timezone.utc)
out = {}
for tag, rough in (("rough", True), ("clean", False)):
    m = av.build(frames, winds, BBOX, render(rough), put, "http://127.0.0.1:9100", now, RUN, budget_s=1e9)
    out[tag] = m; print(tag, m["stats"], flush=True)
print([(h["t"][11:16], h["mode"], h.get("alpha"), h.get("skill"), h.get("moving"), h.get("why")) for h in out["clean"]["hours"]])
def forecast(m):
    return {"bbox": {"minLat": 46.6, "maxLat": 48.6, "minLon": 7.4, "maxLon": 11.6}, "generatedAt": m["generatedAt"],
            "version": om.VERSION, "coverage": 100, "hourlyCoverage": 100,
            "models": {"icon-ch1": {"run": RUN["run"], "runStatus": "confirmed"}},
            "frames": [{"t": f["t"], "precipUrl": f["url"], "source": "icon-ch1", "hasPrecip": True} for f in m["frames"] if f["kind"] == "original"]}
empty = {**out["clean"], "frames": [], "hours": []}
for v, fc, adv in (("1", out["rough"], empty), ("2", out["clean"], empty), ("3", out["rough"], out["rough"]), ("4", out["rough"], out["clean"])):
    d = f"r2/{name}-{v}/radar"; os.makedirs(d, exist_ok=True)
    json.dump(forecast(fc), open(f"{d}/forecast-frames.json", "w")); json.dump(adv, open(f"{d}/forecast-advect.json", "w"))
json.dump({k: v for k, v in out.items()}, open(f"{name}_manifests.json", "w"))
print("fertig", name)
