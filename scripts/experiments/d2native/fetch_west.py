"""Westfront 29./30.11.: gleiche Modellläufe (29.11. 12 UTC) aus dem Einzellauf-Archiv von Open-Meteo, Raster 40×58 (Abrufgrenze)."""
import sys, os, json, time, requests, numpy as np
NLAT, NLON = 40, 58
LATS = np.linspace(46.6, 48.6, NLAT); LONS = np.linspace(7.4, 11.6, NLON); PTS = [(la, lo) for la in LATS for lo in LONS]
RUN = "2026-11-29T12:00"; A, B = "2026-11-29T19:00", "2026-11-30T02:00"
H = "precipitation,snowfall,temperature_2m,dew_point_2m,freezing_level_height"
def fetch(model, extra, tag, pts=PTS, n=100):
    out = []; os.makedirs(f"west_{tag}", exist_ok=True)
    for i in range(0, len(pts), n):
        ch = pts[i:i + n]; cp = f"west_{tag}/{i}.json"
        if os.path.exists(cp): out += json.load(open(cp)); continue
        for a in range(60):
            try:
                r = requests.get("https://single-runs-api.open-meteo.com/v1/forecast", params={"latitude": ",".join("%.4f" % p[0] for p in ch), "longitude": ",".join("%.4f" % p[1] for p in ch),
                    "models": model, "run": RUN, "timezone": "UTC", "forecast_hours": 15, "wind_speed_unit": "ms", **extra}, timeout=90)
                if r.status_code == 200: break
                print(tag, "status", r.status_code, r.text[:160], flush=True)
            except Exception as e: print(tag, repr(e)[:100], flush=True)
            time.sleep(62 if "r" in dir() and getattr(r,"status_code",0)==429 else 5);
            if a>3 and getattr(r,"status_code",0)==400: raise SystemExit(r.text)
        d = r.json(); d = d if isinstance(d, list) else [d]; json.dump(d, open(cp, "w")); out += d; print(tag, i, flush=True); time.sleep(float(os.environ.get("PAUSE", "10")))
    return out
WP = [(round(float(la), 3), round(float(lo), 3)) for la in np.linspace(48.6, 46.6, 5) for lo in np.linspace(7.4, 11.6, 8)]
if sys.argv[1] == "test":
    d = fetch("icon_d2", {"hourly": H, "minutely_15": "precipitation,snowfall,freezing_level_height", "forecast_minutely_15": 60}, "t", PTS[1200:1202], 2)
    print({k: (v[:6], len(v)) for k, v in d[0]["minutely_15"].items()}, {k: (v[:3], len(v)) for k, v in d[0]["hourly"].items()}, d[0].get("elevation"))
else:
    fetch("icon_d2", {"hourly": "wind_speed_850hPa,wind_direction_850hPa,wind_speed_700hPa,wind_direction_700hPa"}, "wind", WP, 40)
    fetch("icon_d2", {"hourly": H, "minutely_15": "precipitation,snowfall,freezing_level_height", "forecast_minutely_15": 60}, "d2")
    fetch("meteoswiss_icon_ch1", {"hourly": H}, "ch1")
    print("fertig")
