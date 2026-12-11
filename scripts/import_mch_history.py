"""Einmaliger Nachtrag der Tageswerte von Guettingen und Sitterdorf-Bischofszell aus den offiziellen
10-Minuten-Reihen der MeteoSchweiz (Open Data, ogd-smn). Gerechnet wird genau wie die Datenbankfunktion
aggregate_daily: Schweizer Kalendertag, Mittel/Min/Max mit Zeitpunkt, Wind in m/s, Regen als Summe.
Geschrieben werden nur Tage ohne Zeile oder ohne Temperatur; vollstaendige Zeilen bleiben unberuehrt.

    python scripts/import_mch_history.py            (Probelauf, schreibt nichts)
    python scripts/import_mch_history.py --write    (braucht SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY)
"""
import csv, io, json, math, os, sys, urllib.request
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

STATIONS = {"gut": "11111111-1111-4111-8111-111111111111", "biz": "22222222-2222-4222-8222-222222222222"}
FILES = ["t_historical_2010-2019", "t_historical_2020-2029", "t_recent"]
FIRST_DAY = "2013-01-01"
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
    """{day: row} aus allen 10-Minuten-Zeilen; spaetere Dateien ersetzen denselben Messzeitpunkt nicht doppelt."""
    days, seen = defaultdict(list), set()
    for name in FILES:
        for r in csv.DictReader(read(code, name), delimiter=";"):
            s = r["reference_timestamp"]
            t = datetime(int(s[6:10]), int(s[3:5]), int(s[0:2]), int(s[11:13]), int(s[14:16]), tzinfo=timezone.utc)
            if t in seen: continue
            seen.add(t)
            day = t.astimezone(ZURICH).date().isoformat()
            if not FIRST_DAY <= day <= last_day: continue
            wind, gust = num(r.get("fu3010z0")), num(r.get("fu3010z1"))
            days[day].append((t, num(r.get("tre200s0")), num(r.get("tde200s0")), num(r.get("ure200s0")), num(r.get("prestas0")),
                              None if wind is None else wind / 3.6, None if gust is None else gust / 3.6, num(r.get("dkl010z0")), num(r.get("rre150z0"))))
    out = {}
    for day, rows in days.items():
        rows.sort(key=lambda x: x[0])
        col = lambda i: [(x[0], x[i]) for x in rows if x[i] is not None]
        avg = lambda i: (sum(v for _, v in col(i)) / len(col(i))) if col(i) else None
        temp, gust, dirs = col(1), col(6), col(7)
        tmin = min(temp, key=lambda p: (p[1], p[0])) if temp else None
        tmax = min(temp, key=lambda p: (-p[1], p[0])) if temp else None
        gmax = min(gust, key=lambda p: (-p[1], p[0])) if gust else None
        iso = lambda p: p[0].isoformat().replace("+00:00", "Z") if p else None
        out[day] = {
            "station_id": STATIONS[code], "day": day, "temp_avg": avg(1), "temp_min": tmin[1] if tmin else None, "temp_min_at": iso(tmin),
            "temp_max": tmax[1] if tmax else None, "temp_max_at": iso(tmax), "dew_point_avg": avg(2), "humidity_avg": avg(3), "pressure_avg": avg(4),
            "wind_avg": avg(5), "wind_max_gust": gmax[1] if gmax else None, "wind_max_gust_at": iso(gmax),
            "wind_dir_avg": math.degrees(math.atan2(sum(math.sin(math.radians(v)) for _, v in dirs) / len(dirs), sum(math.cos(math.radians(v)) for _, v in dirs) / len(dirs))) if dirs else None,
            "rain_sum": sum(x[8] or 0 for x in rows),
        }
    return out


def api(path, method="GET", body=None, prefer=None):
    url, key = os.environ["SUPABASE_URL"].rstrip("/"), os.environ["SUPABASE_SERVICE_ROLE_KEY"]
    headers = {"apikey": key, "Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    if prefer: headers["Prefer"] = prefer
    req = urllib.request.Request(f"{url}/rest/v1/{path}", data=None if body is None else json.dumps(body).encode(), headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=120) as res:
        text = res.read().decode()
        return json.loads(text) if text else None


def complete_days(station_id):
    """Tage, die schon eine Zeile mit Temperatur haben."""
    done, at = set(), 0
    while True:
        rows = api(f"readings_daily?select=day&station_id=eq.{station_id}&temp_avg=not.is.null&order=day&offset={at}&limit=1000")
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
            print(code, y, "Tage", len(years[y]), "mit Temperatur", len(t), "Mittel", round(sum(t) / len(t), 2) if t else None, "Regen", round(sum(r["rain_sum"] for r in years[y])))
        if not write: continue
        done = complete_days(station_id)
        todo = [rows[d] for d in sorted(rows) if d not in done and rows[d]["temp_avg"] is not None]
        for at in range(0, len(todo), 500):
            api("readings_daily?on_conflict=station_id,day", "POST", todo[at:at + 500], "resolution=merge-duplicates,return=minimal")
        print(code, "geschrieben", len(todo), "unveraendert", len(done))
