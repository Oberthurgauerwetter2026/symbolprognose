"""res_render.py name run target — rendert dieselbe ICON-CH1-Prognose aus drei Abfragerastern (3,4 / 2,1 / 1,1 km)
mit der unveränderten Import-Aufbereitung und der unveränderten Hybridanimation. Einziger Unterschied: das Eingangsraster."""
import sys, os, json, time
sys.path.insert(0, '/dev-server/scripts')
from src import *
import ingest_openmeteo as omi, _advect_variant as av
from hyb import frames_of, winds_for
name, run_s, target = sys.argv[1:4]
run = datetime.fromisoformat(run_s).replace(tzinfo=UTC); T0 = datetime.fromisoformat(target).replace(tzinfo=UTC)
store = "r2/store"; BASE = "http://127.0.0.1:9100"; now = datetime.now(UTC)
def put(k, png):
    os.makedirs(os.path.dirname(f"{store}/{k}"), exist_ok=True); open(f"{store}/{k}", "wb").write(png); SIZES.append(len(png))
def render(f):
    return omi._render_frame_png(f["n_lat"], f["n_lon"], np.asarray(f["grid"], dtype=np.float32).reshape(-1).tolist(), min_area_px=14, snow_cm_row_major=f["snow"],
        temp_c_row_major=f["temp"], elev_row_major=f["elev"], fzra_row_major=f["fzra"], raw_temp_row_major=f["raw_temp"], dew_row_major=f["dew"], roughen=False)
res = {}
for tag in ("66x96", "107x152", "202x287"):
    C = np.load(f"{name}_ch1_{tag}.npz"); first = datetime.fromisoformat(str(C["times"][0])).replace(tzinfo=UTC); shift = T0 - first
    RUN = {"run": (run + shift).strftime("%Y-%m-%dT%H:%M:%SZ"), "runStatus": "confirmed"}
    fc = frames_of(C, shift=shift); W = winds_for(name, run, [f["t"] - shift for f in fc], shift=shift)
    SIZES = []; av.PREFIX = f"radar/res-{name}-{tag}/"; t0 = time.time()
    m = av.build(fc, W, BBOX, render, put, BASE, now, RUN, budget_s=1e9); dt = time.time() - t0
    d = f"r2/{name}-r{tag}/radar"; os.makedirs(d, exist_ok=True)
    fo = {"bbox": {"minLat": 46.6, "maxLat": 48.6, "minLon": 7.4, "maxLon": 11.6}, "generatedAt": m["generatedAt"], "version": omi.VERSION, "coverage": 100, "hourlyCoverage": 100,
          "models": {"icon-ch1": RUN}, "frames": [{"t": f["t"], "precipUrl": f["url"], "source": "icon-ch1", "hasPrecip": True} for f in m["frames"] if f["kind"] == "original"]}
    json.dump(fo, open(f"{d}/forecast-frames.json", "w")); json.dump(m, open(f"{d}/forecast-advect.json", "w"))
    res[tag] = {"frames": len(m["frames"]), "sek_je_bild": round(dt / max(1, len(SIZES)), 2), "png_kb_mittel": round(float(np.mean(SIZES)) / 1024, 1), "png_kb_max": round(max(SIZES) / 1024, 1),
                "modi": [h["mode"] for h in m["hours"]], "wind": [h.get("wind") for h in m["hours"]], "stats": m["stats"]}
    print(name, tag, res[tag], flush=True)
json.dump({"shift_s": shift.total_seconds(), "first": first.isoformat(), "target": T0.isoformat()}, open(f"{name}_rshift.json", "w")); json.dump(res, open(f"{name}_res.json", "w"))
