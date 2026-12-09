"""Machbarkeit: Höhenwind direkt aus den MeteoSchweiz-Originaldaten von ICON-CH1/CH2.

NICHT im Import verdrahtet (braucht `pip install eccodes requests`). Ergebnis 9.12.2026:
- U/V liegen je Vorhersagestunde als GRIB2 mit 80 Modellflächen vor (CH1 ~184 MB,
  CH2 ~45 MB), alle 80 Meldungen sind exakt gleich gross (CH1 2 296 159 B,
  CH2 567 951 B). Eine einzelne Fläche lässt sich darum ohne Index mit EINEM
  HTTP-Teilabruf holen: bytes = k·Grösse … (k+1)·Grösse − 1.
- Fläche 52 liegt im Kartenausschnitt bei Ø 690 hPa, Fläche 62 bei Ø 790 hPa
  (über dem Flachland ~850 hPa) – das Paar ersetzt 700/850 hPa.
- Je Stunde 4 Teilabrufe: CH2 2,3 MB, CH1 9,2 MB, je < 1 s.
- Gegen ICON-D2 850/700 hPa (40 Stützpunkte): Richtung Ø 6–7°, Tempo +13–15 %.
Offen vor einem Einbau: eccodes im Import, Zellindex der Stützpunkte fest ablegen,
Zwischenspeicher je bestätigtem Lauf (CH1 ~310 MB, CH2 ~280 MB je Lauf).
"""
import sys
from datetime import datetime, timedelta

import eccodes
import numpy as np
import requests

sys.path.insert(0, __file__.rsplit("/experiments", 1)[0])
import _advect_interp as ai  # noqa: E402
import _advect_variant as av  # noqa: E402

API = "https://data.geo.admin.ch/api/stac/v1"
BBOX = {"min_lat": 46.6, "max_lat": 48.6, "min_lon": 7.4, "max_lon": 11.6}
LEVELS = (52, 62)  # Modellflächen (1 = oben, 80 = Boden)
S = requests.Session()


def messages(raw: bytes):
    open("/tmp/_chw.grib", "wb").write(raw)
    with open("/tmp/_chw.grib", "rb") as f:
        while (h := eccodes.codes_grib_new_from_file(f)) is not None:
            yield {k: eccodes.codes_get(h, k) for k in ("shortName", "level")} | {"v": eccodes.codes_get_values(h)}
            eccodes.codes_release(h)


def asset(model: str, var: str, horizon_h: int, run: str | None = None):
    body = {"collections": [f"ch.meteoschweiz.ogd-forecasting-icon-{model}"], "forecast:variable": var,
            "forecast:perturbed": False, "forecast:horizon": f"P0DT{horizon_h:02d}H00M00S", "limit": 1}
    if run:
        body["forecast:reference_datetime"] = run
    f = S.post(f"{API}/search", json=body, timeout=40).json()["features"][0]
    return list(f["assets"].values())[0]["href"], f["properties"]["forecast:reference_datetime"]


def cell_index(model: str, points):
    """Nächste Gitterzelle je Stützpunkt aus der festen Gitterdatei (einmalig je Modell)."""
    coll = f"ch.meteoschweiz.ogd-forecasting-icon-{model}"
    href = next(a["href"] for a in S.get(f"{API}/collections/{coll}/assets", timeout=40).json()["assets"]
                if a["id"].startswith("horizontal"))
    m = {x["shortName"]: x["v"] for x in messages(S.get(href, timeout=300).content)}
    lat, lon = m["tlat"], m["tlon"]
    if np.abs(lat).max() < 3.2:
        lat, lon = np.degrees(lat), np.degrees(lon)
    return [int(np.argmin((lat - a) ** 2 + ((lon - o) * 0.68) ** 2)) for a, o in points]


def level(url: str, k: int, size: int, idx):
    raw = S.get(url, headers={"Range": f"bytes={(k - 1) * size}-{k * size - 1}"}, timeout=120).content
    msg = next(messages(raw))
    assert msg["level"] == k, msg["level"]
    return msg["v"][idx]


def layer_wind(model: str, horizon_h: int, idx, run: str | None = None):
    """Schichtmittel (u, v) an den Stützpunkten, gewichtet wie 850/700 hPa."""
    out = []
    for var in ("U", "V"):
        url, run = asset(model, var, horizon_h, run)
        first = S.get(url, headers={"Range": "bytes=0-15"}, timeout=40).content
        size = int.from_bytes(first[8:16], "big")
        hi, lo = (level(url, k, size, idx) for k in LEVELS)
        out.append(ai.W850 * lo + (1 - ai.W850) * hi)
    return out[0], out[1], run


if __name__ == "__main__":
    pts = av.wind_points(BBOX)
    for model in ("ch2", "ch1"):
        idx = cell_index(model, pts)
        u, v, run = layer_wind(model, 6, idx)
        valid = datetime.fromisoformat(run.replace("Z", "")) + timedelta(hours=6)
        p = av.wind_params(BBOX) | {"past_days": 2, "forecast_days": 1}
        w = av.parse_winds(requests.get("https://api.open-meteo.com/v1/forecast", params=p, timeout=60).json())
        i = w["times"].index(valid.strftime("%Y-%m-%dT%H"))
        ud, vd = (np.array(w[k][i], float).reshape(-1) for k in ("u", "v"))
        sp, sd = np.hypot(u, v), np.hypot(ud, vd)
        ang = np.degrees(np.arccos(np.clip((u * ud + v * vd) / (sp * sd + 1e-9), -1, 1)))
        print(f"{model} Lauf {run} +6 h: Tempo {sp.mean():.1f} m/s (ICON-D2 {sd.mean():.1f}), Richtung Ø {ang.mean():.0f}°, 90 % < {np.percentile(ang, 90):.0f}°")
