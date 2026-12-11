"""Bezugswerte 1991-2020 fuer den Klimamonitor aus den offiziellen Tageswerten der
MeteoSchweiz-Station Guettingen (Open Data, ogd-smn). Je Kalendertag (365, ohne 29. Februar)
das Mittel ueber die 30 Jahre: so laesst sich jeder Zeitraum eines Jahres exakt gleich lang
vergleichen. Kein homogenisierter Normwert der MeteoSchweiz, sondern aus deren Messreihe gerechnet.

    python scripts/build_climate_norm.py   ->  src/data/climate-norm-guettingen.json
"""
import csv, io, json, sys, urllib.request
from pathlib import Path

URL = "https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn/gut/ogd-smn_gut_d_historical.csv"
FROM, TO = 1991, 2020
OUT = Path(__file__).resolve().parent.parent / "src" / "data" / "climate-norm-guettingen.json"
MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]


def num(v):
    return float(v) if v not in ("", None) else None


def build(text):
    keys = ["tavg", "rain", "summer", "hot", "veryHot", "tropical", "frost", "ice", "rainDay"]
    total = {k: [0.0] * 365 for k in keys}
    count = {k: [0] * 365 for k in keys}
    def add(k, i, v):
        if v is None: return
        total[k][i] += v; count[k][i] += 1
    for r in csv.DictReader(io.StringIO(text), delimiter=";"):
        d, m, y = int(r["reference_timestamp"][0:2]), int(r["reference_timestamp"][3:5]), int(r["reference_timestamp"][6:10])
        if not FROM <= y <= TO or (m == 2 and d == 29): continue
        i = MONTH_START[m - 1] + d - 1
        tavg, tmax, tmin, rain = num(r["tre200d0"]), num(r["tre200dx"]), num(r["tre200dn"]), num(r["rre150d0"])
        add("tavg", i, tavg); add("rain", i, rain)
        if tmax is not None:
            add("summer", i, float(tmax >= 25)); add("hot", i, float(tmax >= 30)); add("veryHot", i, float(tmax >= 35)); add("ice", i, float(tmax < 0))
        if tmin is not None:
            add("tropical", i, float(tmin >= 20)); add("frost", i, float(tmin < 0))
        if rain is not None: add("rainDay", i, float(rain >= 1))
    years = TO - FROM + 1
    for k in keys:
        if min(count[k]) < years - 1: sys.exit(f"{k}: Messreihe unvollstaendig ({min(count[k])} von {years} Jahren)")
    return {"station": "Güttingen", "source": "MeteoSchweiz, Tageswerte der Station Güttingen (Open Data)", "from": FROM, "to": TO,
            "days": {k: [round(total[k][i] / count[k][i], 3) for i in range(365)] for k in keys}}


if __name__ == "__main__":
    text = urllib.request.urlopen(URL, timeout=60).read().decode("utf-8", "replace")
    data = build(text)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    d = data["days"]
    print("Jahresmittel", round(sum(d["tavg"]) / 365, 2), "Regen", round(sum(d["rain"])), {k: round(sum(d[k]), 1) for k in d if k not in ("tavg", "rain")})
