# Getrennte Nowcast-Untersuchung

Nur offline; kein produktiver Import, keine Änderungen an Messradar, Verlauf,
Nowcast-Publikation oder App-Auswahl. Benötigt numpy/scipy, h5py, pyproj,
omfiles, requests, PIL und ffmpeg. Alle Abrufe und Ausgabe in einem separaten
Arbeitsverzeichnis ausführen. `fetch.py` lädt ICON-D2- und CH1-Archivfelder
und gepufferte Radarbilder für 8.–10.12.2026, `fetch2.py` Radar für 26./29.11.
`evalnc.py d2 2` / `evalnc.py ch1 2` vergleichen reine Verlagerung,
bestehende gemessene Tendenz, Modelltendenzen und Mengenblends.
`eval2.py` prüft ortsfesten Anteil und einen per Rückblick gewählten
Geschwindigkeitsfaktor. `eval3.py` validiert diese auf älteren Radar-Lagen;
`eval4.py dez|bise|west` wählt aus den Kandidaten nach dem Rückblick.
`agg.py` / `agg2.py` fassen die Rohzählungen zusammen.
`vid.py` erstellt diagnostische Videos, NICHT die tatsächliche App-Ansicht,
OHNE Phasenvalidierung. `scripts/_nowcast_guided.py` ist der pure Testbaustein.

Wichtig: D2-Archivmengen werden ×4 in mm/h umgerechnet. Für den punktweisen
Vergleich mit Radar werden Intervallmittel zeitlich interpoliert. Das ist
keine native 5-Minuten-Prognose. Archivwerte sind gerundet, DWD-Originale
müssen separat geprüft werden. Historischer Guard/Steuerwind und die damalige
Stationsbasis sind nicht rekonstruiert; die Spalte «bisher» ist eine Offline-
Rekonstruktion von Radarvektor + gemessener Tendenz, kein Replay aller damals
veröffentlichten Nowcast-PNGs. Kein Beleg für eine produktive Umstellung.
