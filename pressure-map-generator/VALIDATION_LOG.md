# Beobachtungsprotokoll der 30-Tage-Prüfung

Auffällige Frontverläufe aus dem laufenden Archiv, als Material für die spätere Auswertung. Hier wird nur beobachtet:
Algorithmus und Schwellen (`front_analysis.py`, Version `2.0+21cfbae0`) bleiben bis zum Abschluss der Prüfung unverändert.
Grundlage je Termin: `fronts-archive/<Termin>/v/<Version>/fronts.geojson`, `validation.json`, `compare.png`.
Kenngrössen: Länge, Windung (Länge / Sehne), Summe der Richtungsänderungen, Selbstüberschneidungen; Typwechsel =
gleicher Abschnitt (mittlerer Abstand < 300 km zum Termin 6 h davor) mit anderem Typ.

## Wetterlage 1 (Südwest, antizyklonal) – 2. Dezember 2026, 00 bis 18 UTC

| Termin | Abschnitte | Recall / Präzision 200 km | Typ gleich / getroffen | Fehlfronten (km) |
|---|---|---|---|---|
| 00 UTC | 6 (2 kalt, 3 warm, 1 stationär) | 0,95 / 0,55 | 186 / 312 | 2475 verlagert, 2475 ohne Referenz |
| 06 UTC | 6 (2 kalt, 3 warm, 1 stationär) | 0,84 / 0,90 | 346 / 544 | keine |
| 12 UTC | 13 (3 kalt, 5 warm, 5 stationär) | 0,78 / 0,65 | 313 / 434 | 1600 verlagert, 725 ohne Referenz |
| 18 UTC | 6 (2 kalt, 3 warm, 1 stationär) | 0,81 / 0,76 | 269 / 450 | 2325 verlagert, 575 schwach |

### Fehlfronten
- 00 UTC: Warmfront Benelux–Südskandinavien (1900 km, um 4° E / 50° N, nächste DWD-Front 516 km entfernt; Gradient 1,55,
  Stütze 925 hPa nur 0,64) – beim DWD nicht analysiert. Dieselbe Linie liegt um 06 und 12 UTC 150–350 km vor der
  DWD-Warmfront (parallel versetzt) und fehlt um 18 UTC ganz.
- 00 UTC: Warmfront Biskaya–Irische See (2475 km, um 11° W / 43° N) parallel 350 km neben der Kaltfront: doppelte Linie
  an derselben Luftmassengrenze.
- 00 und 12 UTC: kurze Front über dem Schwarzen Meer / Kaukasus (575–725 km, 38–39° E / 43° N, über 1500 km von jeder
  DWD-Front): vermutlich Gebirgs- bzw. Land-See-Kontrast, keine synoptische Front.
- 12 und 18 UTC: Warmfront Westrussland (1325–2325 km, 32–38° E / 59–62° N), 200–330 km neben der DWD-Front.

### Schleifen und Haken
Keine Selbstüberschneidung in den vier Terminen. Auffällige Haken ohne Überschneidung:
- 18 UTC, Abschnitt 4 (warm, 30–32° E, 52–68° N): S-förmiger Doppelhaken bei 57–59° N, Windung 1,30, Richtungsänderung 541°.
- 18 UTC, Abschnitt 5 (warm, 34–39° E, 63–70° N): Haken am Nordende, Windung 1,30.
- 12 UTC, Abschnitt 7 (stationär, 34–47° E, 35–43° N): rechtwinkliger Knick über Ostanatolien, Windung 1,28.
- 00–18 UTC, Hauptkaltfront: kleine Zacken über der Biskaya und vor Portugal (Richtungsänderung um 1000° auf 3000–4700 km).

### Wechselnde Frontentypen
- Hauptfront Atlantik–Skandinavien: 00 und 06 UTC ein durchgehender Kaltfrontabschnitt (4743 bzw. 3681 km); 12 UTC in
  fünf Abschnitte zerfallen (kalt / stationär / kalt / stationär / warm); 18 UTC wieder drei (kalt / stationär / kalt).
  Der Abschnitt Ärmelkanal–Bretagne (1° E–6° W) wechselt 06→12 UTC von kalt auf stationär, der Abschnitt vor Galicien
  (11–20° W) 06→12 UTC von kalt auf stationär und 12→18 UTC zurück auf kalt. Die DWD-Analyse führt diesen Bereich als
  Kaltfront mit stationären Teilstücken; der Wechsel liegt an der Grenze der Geschwindigkeitsschwelle (Frontgeschwindigkeit
  −3,5 bis −5,4).
- Südfrankreich (0–3° E, 44–48° N): 06 UTC warm, 12 UTC stationär (14 km Abstand zum Vorgänger), 18 UTC nicht mehr vorhanden.
- Verwechslungsmatrix (Referenz > eigen), alle vier Termine: stationär beim DWD wird überwiegend als kalt gezeichnet
  (81, 103, 52, 102 Punkte), warm als kalt (41, 95, 4, 52).

### Fehlende Fronten
- Okklusion Nordmeer / Barentssee (DWD violett, 12 und 18 UTC): wie vorgesehen nicht gezeichnet; 18 UTC liegen 27
  DWD-Okklusionspunkte im Kartenausschnitt, die eigene Analyse zeigt dort eine Kaltfront.
- Warmfront Polen–Baltikum (DWD, 18 UTC): eigene Linie fehlt (um 12 UTC noch 150–350 km versetzt vorhanden).

### Für die Auswertung vorgemerkt (ohne Änderung jetzt)
Parallele Doppellinien an einer Luftmassengrenze; Zerfall langer Fronten in Typabschnitte an der Geschwindigkeitsschwelle;
kurze Fronten an Gebirgen und Küsten im Südosten; Haken an Abschnittsenden nach der Glättung.

## 6. Dezember 2026 – leere Karte, Version 2.1
00 UTC ein Abschnitt am Kartenrand, 06 und 12 UTC keine Front (57 Linien unter der Maskierungsschwelle, 19 zu kurz,
11 ohne Kern; schärfste Linie bei 83 % der Kernschwelle), DWD mit durchgehender Kalt- und Warmfront. Auf Wunsch des
Betreibers wurde die Ersatzregel für kontrastarme Lagen eingeführt (FRONTS.md, Abweichungen). Ab hier läuft die Prüfung
mit Version 2.1; Termine mit Fronten rechnen identisch zu 2.0, Ersatzabschnitte sind im GeoJSON mit `weak` markiert und
getrennt auswertbar.
