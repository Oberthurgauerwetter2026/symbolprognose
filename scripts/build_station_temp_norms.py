"""Standortbezogene Temperatur- und Niederschlagsnorm 1991-2020 je Wetterstation aus dem offiziellen
1-km-Raster der MeteoSchweiz (Open Data, ogd-climate-normals-grid): TnormM9120/TnormY9120 (Monats- und
Jahresmittel, Grad Celsius) und RnormM9120/RnormY9120 (Monats- und Jahressummen, Millimeter), Raster in LV95.

Je Station wird die Rasterzelle genommen, in der sie liegt (WGS84 -> LV95 nach swisstopo,
Naeherungsformeln, ~1 m). Zur Kontrolle muss die Zelle mit der uebereinstimmen, die die im
Datensatz mitgelieferten Laengen-/Breitengrade ergeben; leere Zellen (See, Ausland) brechen ab.
Es wird nie ein Ersatzwert geschaetzt.

    pip install netCDF4 numpy
    python scripts/build_station_temp_norms.py   ->  SQL (Upsert in station_temperature_norms) auf stdout
"""
import sys, urllib.request, tempfile, os

BASE = "https://data.geo.admin.ch/ch.meteoschweiz.ogd-climate-normals-grid/ch/"
MONTHLY = "ogd-climate-normals-grid.tnormm9120_ch01r.swiss.lv95_19910101000000_19911201000000.nc"
YEARLY = "ogd-climate-normals-grid.tnormy9120_ch01r.swiss.lv95_19910101000000_19910101000000.nc"
RAIN_MONTHLY = "ogd-climate-normals-grid.rnormm9120_ch01r.swiss.lv95_19910101000000_19911201000000.nc"
RAIN_YEARLY = "ogd-climate-normals-grid.rnormy9120_ch01r.swiss.lv95_19910101000000_19910101000000.nc"
# Kennung, Name, Breite, Laenge: dieselben wie in own-stations.server.ts und station-extremes.ts.
STATIONS = [
    ("69a6f29c-6603-43fe-90a7-c92796183531", "Amriswil", 47.5531, 9.3204),
    ("ba4b631b-cf76-4b79-8f0d-4f9a334e02a4", "Uttwil", 47.578, 9.3504),
    ("6a6d8137-9ce5-4292-a2a8-1c89c0d70be7", "Horn", 47.492, 9.4524),
    ("03528d1a-939b-4410-9155-9f44c1ea8a8d", "Landschlacht", 47.6263, 9.2474),
    ("08a9336c-79c7-4b31-9fad-8db3feb2ad84", "Egnach", 47.5326, 9.3815),
    ("49335a93-c655-4459-a1be-45a7cedad550", "Opfershofen", 47.5592, 9.1733),
    ("2f0d7491-788a-494c-a03c-0b4fc96460e5", "Roggwil", 47.5076, 9.3806),
    ("22222222-2222-4222-8222-222222222222", "Sitterdorf-Bischofszell", 47.5104, 9.2607),
    ("11111111-1111-4111-8111-111111111111", "Güttingen", 47.6019, 9.2789),
]


def lv95(lat, lon):
    """WGS84 -> LV95 (swisstopo, Naeherungsformeln)."""
    p, l = (lat * 3600 - 169028.66) / 10000, (lon * 3600 - 26782.5) / 10000
    e = 2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3
    n = 1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3
    return e, n


def main():
    import netCDF4, numpy as np
    tmp = tempfile.mkdtemp()
    paths = []
    for name in (MONTHLY, YEARLY, RAIN_MONTHLY, RAIN_YEARLY):
        path = os.path.join(tmp, name)
        urllib.request.urlretrieve(BASE + name, path)
        paths.append(path)
    m, y = netCDF4.Dataset(paths[0]), netCDF4.Dataset(paths[1])
    rm_, ry_ = netCDF4.Dataset(paths[2]), netCDF4.Dataset(paths[3])
    tm, ty, rm, ry = m["TnormM9120"], y["TnormY9120"], rm_["RnormM9120"], ry_["RnormY9120"]
    if rm.units != "millimeter" or ry.units != "millimeter": sys.exit("Unerwartete Einheiten im Niederschlagsraster")
    for d in (y, rm_, ry_):
        if not (np.array_equal(d["E"][:].data, m["E"][:].data) and np.array_equal(d["N"][:].data, m["N"][:].data)): sys.exit("Raster nicht deckungsgleich")
    if tm.units != "degree" or ty.units != "degree" or m["E"].units != "meters":
        sys.exit("Unerwartete Einheiten im Datensatz")
    E, N, lon, lat = m["E"][:].data, m["N"][:].data, m["lon"][:].data, m["lat"][:].data
    generated = str(m.history)[:10]
    rows = []
    for sid, name, la, lo in STATIONS:
        e, n = lv95(la, lo)
        ie, i_n = int(np.argmin(abs(E - e))), int(np.argmin(abs(N - n)))
        if abs(E[ie] - e) > 500 or abs(N[i_n] - n) > 500: sys.exit(f"{name}: ausserhalb des Rasters")
        check = np.unravel_index(np.argmin(((lon - lo) * np.cos(np.radians(la))) ** 2 + (lat - la) ** 2), lon.shape)
        if (int(check[0]), int(check[1])) != (i_n, ie): sys.exit(f"{name}: Zellenzuordnung nicht eindeutig")
        months, year = tm[:, i_n, ie], ty[0, i_n, ie]
        if np.ma.is_masked(months) or np.ma.is_masked(year): sys.exit(f"{name}: Rasterzelle ohne Wert")
        rmonths, ryear = rm[:, i_n, ie], ry[0, i_n, ie]
        if np.ma.is_masked(rmonths) or np.ma.is_masked(ryear) or float(np.min(rmonths)) < 0: sys.exit(f"{name}: Rasterzelle ohne Niederschlagswert")
        vals = ",".join(f"{float(v):.4f}" for v in months)
        rvals = ",".join(f"{float(v):.2f}" for v in rmonths)
        rows.append((f"  ('{sid}', ARRAY[{vals}]::double precision[], {float(year):.4f}, ARRAY[{rvals}]::double precision[], {float(ryear):.2f}, {int(E[ie])}, {int(N[i_n])}, '{generated}')", name))
    print("INSERT INTO public.station_temperature_norms (station_id, months, year, rain_months, rain_year, cell_e, cell_n, source_generated) VALUES")
    for i, (sql, name) in enumerate(rows): print(f"{sql}{',' if i < len(rows) - 1 else ''} -- {name}")
    print("ON CONFLICT (station_id) DO UPDATE SET months = EXCLUDED.months, year = EXCLUDED.year, rain_months = EXCLUDED.rain_months, rain_year = EXCLUDED.rain_year, cell_e = EXCLUDED.cell_e, cell_n = EXCLUDED.cell_n, source_generated = EXCLUDED.source_generated, updated_at = now();")


if __name__ == "__main__":
    main()
