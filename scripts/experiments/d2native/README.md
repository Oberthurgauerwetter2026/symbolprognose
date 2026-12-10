# Vergleichstest «ICON-D2 – Native 15 Minuten» (10.12.2026)

Offline-Vergleich, nicht Teil des Imports und nicht in der App wählbar.
Links ICON-CH1 mit der unveränderten Hybridanimation, rechts die originalen
15-Minuten-Summen von ICON-D2 (TOT_PREC-Differenzen, ×4 → mm/h), dazu Radar.

Ablauf: `build_case.py` (DWD-GRIB der letzten ~24 h oder Open-Meteo-Archiv
`data_spatial` der letzten Woche) → `hyb.py` → `ana.py` → `render_cmp.py` →
`capture2.py` (zweite Vorschau mit `RADAR_MANIFEST_URL`, `../advect/serve.py`)
→ `compose.py`. Ältere Lagen: `fetch_west.py` + `west_npz.py` (Einzellauf-API,
mengenbegrenzt). Braucht `omfiles`, `eccodes`, `pyproj`, `h5py`.

Befunde: Open-Meteo rundet 15-Minuten-Niederschlag auf 0.1 mm (Stufen von
0.4 mm/h); die DWD-Originale unter `opendata.dwd.de/weather/nwp/v1/m/icon-d2/p/`
nicht. Bericht: Dateien «ICON-D2_Native_15min_Vergleich_2026-12-10».
