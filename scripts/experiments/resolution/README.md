# Vergleichstest räumliche Auflösung ICON-CH1 (10.12.2026)

Offline, nicht Teil des Imports. Dieselbe ICON-CH1-Prognose im Abfrageraster 66×96 (3,4 km, live),
107×152 (2,1 km) und 202×287 (1,1 km), unveränderte Aufbereitung und Hybridanimation.
Ablauf im Datenordner ausserhalb des Repos: `run_all.sh` (res_case → res_render), `res_ana.py`,
`capall.sh` (drei Testvorschauen 8090–8092 mit `RADAR_MANIFEST_URL`, `../advect/serve.py`), `compose_res.py`;
`mch.py` prüft den Direktbezug bei MeteoSchweiz. Nutzt `../d2native/src.py` und `hyb.py`.

Befunde: 3,4 km ist eine Mengenbegrenzung des Open-Meteo-Abrufs; Open-Meteo rundet Niederschlag auf 0,1 mm,
genau die unterste Farbschwelle, was rechteckige Flächen erzeugt; MeteoSchweiz-Originale sind ungerundet.
Feinere Auflösung ändert die Bewegungswirkung nicht. Bericht: Dateien «ICON-CH1_Raumaufloesung_Vergleich_2026-12-10».
