"""Rendert je Wetterlage drei Bildfolgen mit der unveränderten Import-Aufbereitung (Farben, Phasen, Glättung):
<name>-ch1 = ICON-CH1 mit der produktiven Hybridanimation, <name>-d2 = ICON-D2, echte 15-Minuten-Felder (keine berechneten Bilder),
<name>-radar = Radar-Viertelstundenmittel (nur Vergleich). Zeiten werden in die nahe Zukunft verschoben, damit die App sie als Prognose abspielt."""
import sys, os, json, time
sys.path.insert(0, '/dev-server/scripts')
from src import *
import ingest_openmeteo as omi, _advect_variant as av
from hyb import frames_of, winds_for
name, run_s, target = sys.argv[1:4]
run = datetime.fromisoformat(run_s).replace(tzinfo=UTC); T0 = datetime.fromisoformat(target).replace(tzinfo=UTC)
C = np.load(f"{name}_ch1.npz"); D = np.load(f"{name}_d2.npz"); Rr = np.load(f"{name}_radar.npz") if os.path.exists(f"{name}_radar.npz") else None
first = datetime.fromisoformat(str(C["times"][0])).replace(tzinfo=UTC); shift = T0 - first
store = "/tmp/adv/r2/store"; BASE = "http://127.0.0.1:9100"; now = datetime.now(UTC)
RUN = {"run": (run + shift).strftime("%Y-%m-%dT%H:%M:%SZ"), "runStatus": "confirmed"}
def put(k, png):
    os.makedirs(os.path.dirname(f"{store}/{k}"), exist_ok=True); open(f"{store}/{k}", "wb").write(png)
def render(f):
    return omi._render_frame_png(f["n_lat"], f["n_lon"], np.asarray(f["grid"], dtype=np.float32).reshape(-1).tolist(), min_area_px=14, snow_cm_row_major=f["snow"],
        temp_c_row_major=f["temp"], elev_row_major=f["elev"], fzra_row_major=f["fzra"], raw_temp_row_major=f["raw_temp"], dew_row_major=f["dew"], roughen=False)
def native(frames, prefix):
    """Echte 15-Minuten-Felder unverändert als Bildfolge (kein Bild wird berechnet oder gemischt)."""
    out, hours = [], []
    for i, f in enumerate(frames):
        png = render(f); hour = f["t"].replace(minute=0); key = f"radar/{prefix}/{f['t']:%Y%m%dT%H%M}_{len(png)}.png"; put(key, png)
        e = {"t": av.iso(f["t"]), "url": f"{BASE}/{key}", "kind": "original" if f["t"].minute == 0 else "computed", "hour": av.iso(hour)}
        if f["t"].minute: e["method"] = "advected"
        else: hours.append({"t": av.iso(hour), "mode": "advected" if i < len(frames) - 1 else "last"})
        out.append(e)
    return {"version": "icon-d2-native-15min-test", "experimental": True, "note": "ICON-D2, originale 15-Minuten-Felder", "generatedAt": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
            **RUN, "model": "icon-ch1", "stats": {}, "hours": hours, "frames": out}
def forecast(m):
    return {"bbox": {"minLat": 46.6, "maxLat": 48.6, "minLon": 7.4, "maxLon": 11.6}, "generatedAt": m["generatedAt"], "version": omi.VERSION, "coverage": 100, "hourlyCoverage": 100,
            "models": {"icon-ch1": RUN}, "frames": [{"t": f["t"], "precipUrl": f["url"], "source": "icon-ch1", "hasPrecip": True} for f in m["frames"] if f["kind"] == "original"]}
t0 = time.time(); fc = frames_of(C, shift=shift)
W = winds_for(name, run, [f["t"] - shift for f in fc], shift=shift) if not os.path.exists(f"{name}_winds.json") else [(av.WIND_D2, json.load(open(f"{name}_winds.json")))]
if os.path.exists(f"{name}_winds.json"):
    w = W[0][1]; w["times"] = [(datetime.fromisoformat(k + ":00").replace(tzinfo=UTC) + shift).strftime("%Y-%m-%dT%H") for k in w["times"]]
av.PREFIX = f"radar/cmp-{name}-ch1/"
man = {"ch1": av.build(fc, W, BBOX, render, put, BASE, now, RUN, budget_s=1e9)}
print(name, "CH1 Hybrid", man["ch1"]["stats"], [(h["t"][11:13], h["mode"][:3], h.get("wind")) for h in man["ch1"]["hours"]], flush=True)
man["d2"] = native(frames_of(D, shift=shift), f"cmp-{name}-d2")
if Rr is not None:
    P = D["precipitation"]; frac = np.where(P > 0.05, np.clip(D["snowfall"] / np.maximum(0.7 * P, 1e-6), 0, 1), (D["temperature_2m"] <= 1.0).astype(np.float32))
    X = {k: D[k] for k in D.files}; X["precipitation"] = Rr["precipitation"]; X["snowfall"] = 0.7 * Rr["precipitation"] * frac
    man["radar"] = native(frames_of(X, shift=shift), f"cmp-{name}-radar")
for k, m in man.items():
    d = f"/tmp/adv/r2/{name}-{k}/radar"; os.makedirs(d, exist_ok=True)
    json.dump(forecast(m), open(f"{d}/forecast-frames.json", "w")); json.dump(m, open(f"{d}/forecast-advect.json", "w"))
json.dump({"shift_s": shift.total_seconds(), "first": first.isoformat(), "target": T0.isoformat()}, open(f"{name}_shift.json", "w"))
print("fertig", name, "%.0f s" % (time.time() - t0), {k: len(m["frames"]) for k, m in man.items()})
