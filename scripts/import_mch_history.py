"""Nachtrag der taeglichen Tageswerte von Guettingen und Sitterdorf-Bischofszell ab 1977 aus den
offiziellen taeglichen Open-Data-Reihen der MeteoSchweiz (ogd-smn, d_historical).

Die taeglichen Reihen liefern Mittel/Min/Max der Temperatur, Niederschlag, Feuchte, Druck, Wind
und Windrichtung bereits fertig je Kalendertag - genau die Groessen, die die Klimaberechnung benoetigt.
Bestehende Messzeilen (etwa die aus den 10-Minuten-Reihen gerechneten Tage ab 2013) bleiben unberuehrt;
geschrieben werden nur Tage, die noch gar keine Zeile haben. Tage ohne Temperatur und ohne Niederschlag
entfallen, Tage mit nur einer der beiden Groessen werden mit der vorhandenen geschrieben.

    python scripts/import_mch_history.py            (Probelauf, schreibt nichts)
    python scripts/import_mch_history.py --write    (braucht SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY)
"""
import csv, io, json, os, sys, urllib.request
from collections import defaultdict
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

STATIONS = {"gut": "11111111-1111-4111-8111-111111111111", "biz": "22222222-2222-4222-8222-222222222222"}
FILE = "d_historical"
FIRST_DAY = "1977-01-01"
ZURICH = ZoneInfo("Europe/Zurich")
BASE = "https://data.geo.admin.ch/ch.meteoschweiz.ogd-smn"


def num(v):
    return float(v) if v not in ("", "-", None) else None


def read(code, name):
    local = os.path.join(os.environ.get("MCH_CACHE", ""), f"{code}_{name}.csv")
    if os.environ.get("MCH_CACHE") and os.path.exists(local):
        return open(local, encoding="utf-8", errors="replace")
    return io.StringIO(urllib.request.urlopen(f"{BASE}/{code}/ogd-smn_{code}_{name}.csv", timeout=300).read().decode("utf-8", "replace"))


def daily(code, last_day):
    """{day: row} aus der taeglichen MeteoSchweiz-Reihe; Wind von km/h in m/s, sonst unveraendert."""
    out = {}
    for r in csv.DictReader(read(code, FILE), delimiter=";"):
        s = r["reference_timestamp"]
        day = f"{s[6:10]}-{s[3:5]}-{s[0:2]}"
        if not FIRST_DAY <= day <= last_day: continue
        row = {
            "station_id": STATIONS[code], "day": day,
            "temp_avg": num(r.get("tre200d0")), "temp_min": num(r.get("tre200dn")), "temp_max": num(r.get("tre200dx")),
            "humidity_avg": num(r.get("ure200d0")), "pressure_avg": num(r.get("prestad0")),
            "wind_avg": None if (w := num(r.get("fu3010d0"))) is None else w / 3.6,
            "wind_max_gust": None if (g := num(r.get("fu3010d1"))) is None else g / 3.6,
            "wind_dir_avg": num(r.get("dkl010d0")), "rain_sum": num(r.get("rre150d0")),
        }
        if row["temp_avg"] is None and row["rain_sum"] is None: continue
        out[day] = row
    return out


def api(path, method="GET", body=None, prefer=None):
    url, key = os.environ["SUPABASE_URL"].rstrip("/"), os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    headers = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    if prefer: headers["Prefer"] = prefer
    req = urllib.request.Request(f"{url}/rest/v1/{path}", data=None if body is None else json.dumps(body).encode(), headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=120) as res:
        text = res.read().decode()
        return json.loads(text) if text else None


def existing_days(station_id):
    """Tage, die schon eine Zeile haben; bestehende Messwerte werden nie ueberschrieben."""
    done, at = set(), 0
    while True:
        rows = api(f"readings_daily?select=day&station_id=eq.{station_id}&order=day&offset={at}&limit=1000")
        done.update(r["day"] for r in rows)
        if len(rows) < 1000: return done
        at += 1000


if __name__ == "__main__":
    write = "--write" in sys.argv
    last_day = (datetime.now(ZURICH).date() - timedelta(days=1)).isoformat()
    for code, station_id in STATIONS.items():
        rows = daily(code, last_day)
        years = defaultdict(list)
        for day, r in rows.items(): years[day[:4]].append(r)
        for y in sorted(years):
            t = [r["temp_avg"] for r in years[y] if r["temp_avg"] is not None]
            rain = [r["rain_sum"] for r in years[y] if r["rain_sum"] is not None]
            print(code, y, "Tage", len(years[y]), "mit Temperatur", len(t), "Mittel", round(sum(t) / len(t), 2) if t else None, "Regen", round(sum(rain), 1) if rain else None)
        if not write: continue
        done = existing_days(station_id)
        todo = [rows[d] for d in sorted(rows) if d not in done]
        for at in range(0, len(todo), 500):
            api("readings_daily?on_conflict=station_id,day", "POST", todo[at:at + 500], "resolution=merge-duplicates,return=minimal")
        print(code, "geschrieben", len(todo), "unveraendert", len(done))
