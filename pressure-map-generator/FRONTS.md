# Frontenanalyse der Bodendruckkarte

Verfahren: Hewson (1998) in der Umsetzung von Sansom & Catto (2024, GMD 17, 6137),
Referenzcode <https://github.com/phil-sansom/front_id> (MIT). Code: `front_analysis.py`,
Daten: `icon_data.py`, Tests: `test_front_analysis.py`.

## Daten

| | |
|---|---|
| Modell | ICON global des DWD, direkt von DWD Open Data (`opendata.dwd.de/weather/nwp/v1/m/icon/p/`) |
| Native Auflösung | Dreiecksgitter, rund 13 km |
| Analysegitter | 0,5° × 0,5°, Mittel aller nativen Zellen je Kästchen (keine Interpolation) |
| Gebiet | 37° W – 57° E, 20° – 82° N: Kartenausschnitt plus Rand von `nsmooth + 2` Kästchen |
| Niveaus | 925, 850, 700 hPa: Temperatur, relative Feuchte, Wind; Bodendruck für die Maske |
| Zeitpunkte | Gültigkeitszeit, 3 h und 6 h davor, je aus dem neuesten veröffentlichten Lauf |
| Glättung | 18 Durchgänge (Referenz: 8 bei 0,75°; gleiche physikalische Glättungslänge) |

Theta-W wird auf den nativen Zellen gerechnet und danach gemittelt. Zellen, deren
Druckfläche unter dem Boden liegt (Bodendruck < Niveau), zählen nicht; ein Kästchen
mit weniger als der Hälfte gültiger Zellen gilt als unterirdisch.

Isobaren und Niederschlag kommen aus demselben DWD-Lauf wie die Fronten (siehe Phase 4).
Nur beim fehlgeschlagenen DWD-Abruf wird Open-Meteo verwendet, dann ohne Fronten.

Abrufkorrektur vom 4. Dezember 2026: Die bisherige `icon/grib`-Struktur liefert 404.
DWD v1 führt Druckflächen unter `<PARAMETER>/lvt1/100/lv1/<Pa>/r/<Lauf>/s/PT<Stunde>H00M.grib2`,
Bodenfelder und Gitterkoordinaten ohne Druckflächenpfad. Dateien sind unkomprimiertes GRIB2;
Koordinaten stehen bei Vorhersagestunde 0. Cache-Schlüssel enthalten die vollständige URL,
damit gleiche Dateinamen verschiedener Parameter, Niveaus und Läufe nicht kollidieren.
Verfahren, Datenmodell, Schwellen und Algorithmusversion bleiben unverändert.

## Mit der Referenz identisch

Theta-W-Formeln (Bolton 1980, Davies-Jones 2008), Erdradius 6 378 137 m,
Fünf-Punkte-Glättung samt Randbehandlung, zentrale Differenzen zweiter Ordnung mit
Kugelmetrik, TFP, Locator (Laplace des Gradientenbetrags), Gradientkorrektur
(1/√2 · Länge eines Längengrads · |∇|∇θw||), Nulllinien des Locators über das ganze
Feld, Maskierung entlang der Linien mit TFP < −1,5·10⁻¹¹ K/m² und Gradient > 7,3·10⁻⁶ K/m,
Lückenüberbrückung 170 km, Frontgeschwindigkeit aus dem Wind entlang ∇|∇θw|,
Grenze 1,5 m/s für stationäre Fronten.

## Abweichungen von der Referenz

| Abweichung | Begründung |
|---|---|
| Glättungsdurchgänge skaliert: 8 · (0,75° / Gitterweite)² | Die Referenz ist auf ERA-Interim 0,75° geeicht; so bleibt die Glättungslänge in Kilometern gleich und die Schwellen bleiben gültig. `calibrate.R` der Referenz (Angleichen der TFP-Verteilung) wurde nicht nachgebaut. |
| Unterirdische Kästchen werden aus der Umgebung aufgefüllt | Die Referenz lässt Linien an fehlenden Werten enden; auf einer Wetterkarte laufen Fronten über die Alpen weiter. |
| Mindestlänge 500 km statt 250 km | Die Karte zeigt synoptische Fronten, keine Klimatologie aller Frontstücke. |
| Scharfer Kern nötig: irgendwo 400 km mit mittlerem TFP ≤ −1,1·10⁻¹⁰ K/m² | Die Maskierungsschwellen beschreiben jede barokline Zone. Analysten zeichnen nur Fronten mit scharfem Kern; schwächere Abschnitte an einem Kern bleiben (Doppelschwelle). Geeicht an DWD-Analysen. |
| Kern-Ausnahmen: 75 % der Schwelle genügen, wenn die Front 3 h zuvor einen Kern hatte; ohne Kern bleibt eine Front, wenn zu 70 % eine 925-hPa-Linie mit Kern innerhalb 150 km verläuft | Kein Flackern beim Abschwächen; flache, bodennah scharfe Fronten. |
| Ersatz in kontrastarmen Lagen (Version 2.1): liegen nach Kern- und Zeitprüfung weniger als 2000 km Front im Kartenausschnitt, werden die schärfsten Linien ohne Kern gezeichnet (mindestens 500 km im Ausschnitt, Kern ≥ 55 % der Kernschwelle und ≥ 75 % der schärfsten solchen Linie); Zeitprüfung und Doppellinien gelten weiter, die Abschnitte tragen `weak: true` | Am 6. Dezember 2026 (00, 06, 12 UTC) erreichte keine Linie den Kern, die Karte blieb leer, während der DWD 1260–1300 Frontpunkte analysierte. Nachgerechnet an 18 archivierten Terminen (Wetterlagen 1 und 2): 16 Termine unverändert (dort mindestens 5200 km Front), 00 UTC Recall 0 → 0,94 bei Präzision 0,79, 06 UTC Recall 0 → 0,83 bei Präzision 0,55 (200 km); gepoolt Recall 0,62 → 0,70, Präzision 0,65 unverändert. Beide Auslösefälle stammen aus derselben Wetterlage; die Regel bleibt deshalb im Archiv unter Beobachtung. Maskierungs- und Kernschwelle selbst sind unverändert. |
| Front muss 3 h zuvor innerhalb 300 km bestanden haben (50 % der Punkte) | Unterdrückt kurzlebige Artefakte; die Vorläuferlinie darf schwach und kurz sein, Frontogenese bleibt also möglich. |
| Typ = Mittel aus Wind-Frontgeschwindigkeit und gemessener Verlagerung über 6 h | Der Wind allein nannte ruhende Fronten Kaltfront. |
| Gleitendes Mittel (300 km) der Frontgeschwindigkeit, Typabschnitte unter 400 km übernehmen den Nachbartyp | Die Referenz klassifiziert jeden Punkt einzeln; Symbole brauchen zusammenhängende Abschnitte. |
| Endhaken (über 60° auf 150 km) werden abgeschnitten, die schwächere von zwei Linien innerhalb 250 km entfällt | Nulllinien biegen an ihren Enden oft um oder laufen doppelt. |
| Okklusionen: nur Kandidaten (warme Zunge auf 850 und 700 hPa, zyklonale Vorticity), nicht gezeichnet | Die Referenz kennt keine Okklusionen; der Abgleich mit DWD-Analysen bestätigt das Kriterium nicht. |
| Nicht übernommen: Differenzen vierter Ordnung, globale Felder, `filter_fronts.R`, `merge_fronts.R` | Für einen regionalen Ausschnitt mit einem Zeitpunkt nicht nötig. |

## Rolle der Niveaus

- 850 hPa liefert alle gezeichneten Linien (Eichniveau der Referenz, kleinste Lageabweichung gegenüber DWD).
- 925 hPa rettet flache Fronten (siehe oben) und steht in `support925`.
- 700 hPa zeigt in `support700`, ob die Front hochreicht (Suchradius 300 km wegen der Frontneigung), und liefert die zweite Ebene für Okklusionskandidaten.

## Kontrollbilder

Jeder Kartenlauf legt neun Ebenen als Artefakt `front-debug` ab: Theta-W, Gradient, TFP,
Locator mit Nulllinien, Kandidaten, verworfene Linien mit Grund (schwach, kurz, ohne Kern,
nicht beständig, doppelt), finale Fronten, Linien der Niveaus 925/700, Okklusionskandidaten.

## Lokal rechnen

    python3 front_analysis.py --valid 2026-12-03T12:00 --out fronts.geojson --debug dbg --cache /tmp/icon

## Phase 3: Archiv und Prüfung

Code: `dwd_reference.py` (DWD-Karten lesen), `front_validation.py` (Kennzahlen), `front_archive.py` (Archivlauf),
Tests: `test_front_validation.py`. Lauf: `.github/workflows/front-archive.yml`, viermal täglich.
An den Schwellen der Analyse wurde in Phase 3 nichts verändert.

### Archiv (R2, `fronts-archive/`)

Je DWD-Bodenanalyse (00, 06, 12, 18 UTC): die Karte wie veröffentlicht, ihre georeferenzierten Fronten (GeoJSON),
die ICON-Felder der Analyse (drei Niveaus, drei Zeitpunkte, Bodendruck auf Meereshöhe), Modelllauf und Vorhersagestunde,
je Algorithmusversion die eigenen Fronten (GeoJSON), alle neun Kontrollbilder, ein Vergleichsbild und die Kennzahlen
mit den verwendeten Parametern. `index.json` führt alle Termine, `status.json` den letzten Lauf und die DWD-Versorgung.
Gelöscht wird nichts; pro Termin fallen rund 8 MB an (rund 1 GB pro Monat).

Nutzung: DWD Open Data steht unter der GeoNutzV / CC BY 4.0, Speichern und Auswerten ist mit Quellenangabe
(«Deutscher Wetterdienst») erlaubt; die Karten werden nicht öffentlich gezeigt.

Der DWD hält die Karten rund zwei Tage, die Modellläufe rund einen Tag vor. Ein Termin ohne Modellfelder wird bis
20 h nach dem Termin erneut versucht und danach nur mit der Referenz archiviert.

### Referenzfronten

Die Karten tragen keine Koordinaten. Die Projektion (polarstereografisch, Mittelmeridian 10° E) ist einmal an den
Küstenlinien angepasst; jede Karte wird daran geprüft (Land/See an Testpunkten, Mindestübereinstimmung 93 %). Passt sie
nicht, zählt der Termin nicht. Fronten werden nach Farbe gelesen (rot, blau, violett; abwechselnd rot und blau gilt als
stationär). Unsicherheit eines Referenzpunkts: rund 21 km (Rasterzelle, seitlich sitzende Symbole) plus die gemessene
Blattverschiebung. Farbige Beschriftungen können vereinzelt als Frontpunkte gelesen werden; Gruppen unter acht Zellen
entfallen. Eine Toleranz unter dem Doppelten der Unsicherheit wird als nicht auflösbar markiert.

### Kennzahlen

Für 50, 100, 150 und 200 km: Recall (Anteil der Referenzpunkte mit eigener Front), Präzision (Anteil der eigenen
Frontlänge mit Referenzfront), F1; dazu Median, 90. und 95. Perzentil der Lageabweichung der gefundenen Referenzpunkte.
Getrennt nach Kalt-, Warm-, stationären Fronten und Okklusionen, als Verwechslungsmatrix, und auf drei Ebenen:
Frontpunkte (Referenz, Zellen von rund 24 km), Frontlänge (eigene Fronten, ein Punkt je 25 km) und ganze Systeme
(gefunden, wenn mindestens die Hälfte der Punkte passt). Eigene Punkte ausserhalb des DWD-Kartenblatts oder des
Kartenrands zählen nicht. Termine werden über Zählwerte zusammengefasst, nicht über gemittelte Prozentwerte.

Eigene Systeme ohne Gegenstück werden beschrieben, nicht gefiltert: «versetzt» (DWD-Front 200–400 km daneben),
«schwach» (mittlerer Gradient unter 1,46 K/100 km, dem Doppelten der Maskierungsschwelle), sonst «ohne Erklärung».
Ob Letzteres eine Fehlfront oder eine bewusste Auslassung des Analytikers ist, lässt sich automatisch nicht trennen.

Zeitprüfung: Recall getrennt für Referenzfronten, die 6 h zuvor im Umkreis von 300 km noch nicht analysiert waren,
und für bestehende; Anteil der eigenen Fehlfrontpunkte, an denen die DWD-Front 6 h zuvor noch lag.

Okklusionskandidaten bleiben ungezeichnet; ihr Abgleich mit den DWD-Okklusionen (Treffer und Präzision bei 200 km)
wird je Termin mitgeschrieben und ist die Grundlage für eine spätere, getrennte Entwicklung.

### Wetterlagen, Kalibrierung und Prüfung

Eine Wetterlage ist eine Folge von Terminen, deren Bodendruckmuster im Kartenausschnitt mit dem ersten Termin der Folge
noch zu mindestens 0,6 korreliert; eine Lücke über 12 h beginnt eine neue. Die Wetterlagen wechseln sich als Ganzes
zwischen Kalibrierung und unabhängiger Prüfung ab, eine Lage dient also nie beidem. Dazu ein Etikett aus der
Strömung über Mitteleuropa (Richtung, zyklonal/antizyklonal). Die Grenze 0,6 ist eine Festlegung, keine geeichte Grösse.

Als belastbar gilt die Prüfung erst ab 30 Tagen, 120 gezählten Terminen und acht Wetterlagen (davon mindestens drei in
der Prüfung). Gezählt wird ein Termin nur mit brauchbarer Georeferenz, Modellanalyse (Vorhersagestunde 0) und beiden Vorzeiten.

### Algorithmusversion

`VERSION` in `front_analysis.py` plus Kürzel der Parameter (z. B. `2.0+21cfbae0`). Jede Parameteränderung ergibt eine
neue Kennung. `front_archive.py --revalidate` rechnet die aktuelle Version auf allen archivierten Feldern nach, damit
Versionen auf denselben Daten verglichen werden.

### Einheitliche Modelldaten (Phase 4)

Isobaren, 850-hPa-Temperatur, Niederschlag und Fronten der Karte stammen aus demselben Lauf von ICON global
(DWD Open Data): `front_analysis.py --grids` schreibt Bodendruck (`pmsl`), Temperatur (`t` 850 hPa) und Niederschlag
als Kästchenmittel der nativen Zellen auf das 1,25°-Gitter der Karte; die Vorzeiten der Frontenanalyse (3 h, 6 h)
kommen aus demselben Lauf, solange er so weit zurückreicht. Kopfzeile und Quellenzeile der Karte nennen Modell und Lauf.
Scheitert der DWD-Abruf, fällt die Karte auf Open-Meteo zurück (dann ohne Fronten); `europe-pressure-status.json`
führt `consistent`, Lauf, Vorhersagestunde und das Niederschlagsfenster.

Niederschlag: `tot_prec` ist seit Laufbeginn aufsummiert; gezeichnet wird `tot_prec(T+3 h) − tot_prec(T−3 h)`, also
genau die sechs Stunden von 3 h vor bis 3 h nach dem Kartentermin. Die frühere Open-Meteo-Summe (sechs Stundenwerte,
jeder über die vorangehende Stunde) deckte dasselbe Intervall ab. Legende: «Niederschlag 6 h (±3 h zum Kartentermin) · mm».

### Aufbewahrung und Speicherlimit (Phase 4)

Code: `front_retention.py`, Tests: `test_front_retention.py`. Läuft nach jedem Archivlauf; Löschen nach Alter einmal
täglich (Lauf 03:50 UTC) oder auf Knopfdruck aus dem Dashboard.

| Kategorie | Dateien | Frist |
|---|---|---|
| Modellfelder | `fields.npz` | 60 Tage |
| Kontroll- und Vergleichsbilder | `v/<Version>/debug/*.png`, `compare.png` | 60 Tage |
| DWD-Referenzkarten | `reference.png` | 90 Tage |
| Fronten | `fronts.geojson`, `reference.geojson` | 365 Tage |
| Kennzahlen | `index.json`, `meta.json`, `validation.json`, `status.json`, `storage.json` | dauerhaft |

Fristen, Gesamtlimit (Vorgabe 3 GB) und der Anteil für geschützte Wetterlagen (0,5 GB) stehen in der Datenbank
(`site_content`, Schlüssel `fronten_archiv`) und werden über `/api/public/fronts/archive-config` gelesen; sonst liegt
nichts vom Archiv in der Datenbank. Sind die Einstellungen nicht lesbar, wird nur gemessen und nichts gelöscht.
Fristen unter 35 Tagen sind nicht einstellbar (laufende 30-Tage-Prüfung).

Limit: Unter dem Limit bleibt Platz für einen Archivlauf frei (acht Termine, höchstens 10 % des Limits). Wird diese
Marke erreicht, werden die ältesten Bilder, Modellfelder und Referenzkarten vorzeitig gelöscht, zuerst ungeschützte,
danach geschützte (das Dashboard meldet diesen Eingriff). Termine der letzten 35 Tage (laufende Prüfung) werden für das
Limit nie gelöscht. Reicht das nicht, setzt `storage.json` `archiving.mode` auf `reduced`: `front_archive.py` legt neue
Termine dann nur noch mit Fronten und Kennzahlen ab (keine DWD-Karte, keine Modellfelder, keine Bilder; die Auswertung
rechnet aus dem Arbeitsspeicher, die Wetterlage des Vortermins läuft weiter, solche Termine lassen sich später nicht neu
rechnen). Sobald wieder Platz ist, wird vollständig archiviert. Der Kartenlauf (`pressure-map.yml`) liest und schreibt
nichts im Archiv und ist davon nicht betroffen. Warnungen ab 80 und 90 %.

Selbsttest: `front_retention.py --selftest` legt Testdateien unter `fronts-archive-selftest/` an, lässt dort dieselbe
Bereinigung laufen (Fristen, eingestellte Fristen, Verwaiste, Index, unlesbare Einstellungen, Limit, reduzierter Modus),
entfernt sie wieder und prüft, dass `fronts-archive/` unverändert ist. Läuft im Archivlauf bei jeder Änderung am
Bereinigungscode und auf Wunsch (`selftest`); das Ergebnis steht in `storage.json` und im Dashboard. Geschützte Wetterlagen behalten ihre schweren Dateien über
die Frist hinaus, die jüngsten zuerst, bis ihr Anteil am Limit aufgebraucht ist.

Verwaiste Dateien (zu keinem Termin des Index gehörig, älter als 48 h, oder unbekannter Art) werden gelöscht. Der Index
führt je Termin unter `kept`, welche Kategorien noch vorhanden sind; ein Termin ohne Modellfelder wird nicht neu gerechnet.

Kosten: Cloudflare R2 Standard, 0,015 USD je GB und Monat, die ersten 10 GB des ganzen Speichers frei (Stand 2. Dez. 2026).
`storage.json` führt Verbrauch je Kategorie, Tagesverlauf, Wachstum und die dem Archiv zurechenbaren Kosten; die Grösse des
ganzen Speichers wird einmal täglich gemessen. Erwarteter Dauerzustand mit den Vorgabefristen aus dem Probelauf
(1,6 MB Felder, 1,0 MB Bilder, 4,8 MB DWD-Karte je Termin): rund 2,4 GB, also knapp unter der 80-%-Warnung.

### Okklusionen: Stand der Literatur

Okklusionen werden weiterhin nicht gezeichnet. Ausgewertet (Zusammenfassungen und frei zugängliche Teile):

| Arbeit | Ansatz | Umsetzbarkeit hier |
|---|---|---|
| Schultz & Vaughan (2011), BAMS 92 | Konzept: Okklusion als Einrollen der Warmluftzunge um das Tief, nicht als «Einholen» der Warmfront | Begründet, warum ein Kriterium an der Warmluftzunge und am Tief ansetzen muss; kein Algorithmus |
| ZAMG, Manual of Synoptic Satellite Meteorology (Okklusion) | Schlüsselgrössen: Rücken der äquivalenten Schichtdicke, TFP an der Rückseite, Warmluftadvektion mit Maximum am Okklusionspunkt | Mit den vorhandenen Feldern rechenbar (Schichtdicke bräuchte zusätzlich Geopotential 500/1000 hPa von DWD Open Data) |
| Naud et al. (2023), QJRMS, doi:10.1002/qj.4491 | Automatische Erkennung okkludierter Sektoren von Tiefs über den Schichtdickenrücken und Theta-E auf 700 hPa (MERRA-2) | Am nächsten an einem regelbasierten Verfahren; braucht eine Zyklonenerkennung und liefert Sektoren, keine Linien. Geeignetster Kandidat: Sektor bestimmen, darin liegende Frontabschnitte als Okklusion führen |
| Niebler et al. (2022), WCD 3, 113–137 | Neuronales Netz auf mehreren ERA5-Niveaus, trainiert an DWD- und NWS-Karten, klassifiziert auch Okklusionen (im Anhang für DWD: Trefferquote rund 68 %, CSI rund 51 %) | Beste belegte Güte, aber Training, Modellgewichte und Rechenzeit; mit dem Archiv entstünde ein eigener Trainingsdatensatz erst nach vielen Monaten |
| Justin et al. (2023), AIES 2(3); FrontFinder AI (Justin, McGovern & Allen) | UNet 3+ für Kalt-, Warm-, stationäre und okkludierte Fronten über Nordamerika, rund drei Viertel der Analystenfronten | Wie oben; auf Nordamerika trainiert, nicht ohne Weiteres übertragbar |

Folgerung: Das bisherige Kriterium (warme Zunge auf 850 und 700 hPa, zyklonale Vorticity) lässt das Tief selbst ausser
Acht. Nächster Schritt, sobald das Archiv genügend Tiefdrucklagen mit DWD-Okklusionen enthält: Zyklonenzentren aus dem
archivierten Bodendruck, Schichtdicken- bzw. Theta-W-Rücken zum Zentrum hin, Bewertung gegen die mitgeschriebenen
DWD-Okklusionspunkte. Bis zum Nachweis bleibt die Darstellung aus.

### Stand der Prüfung

Lokaler Probelauf vom 2. Dezember 2026: sieben DWD-Karten archiviert, davon drei mit Modellfeldern und zwei zählbar
(2. Dez. 06 und 12 UTC, eine Wetterlage). Das ist keine Validierung. Offen bis genügend Daten vorliegen:
Einordnung der Fehlfronten, Verwechslung stationär/kalt, Wirkung von Glättung und Lückenüberbrückung auf die Lage,
Okklusionserkennung (Literatur noch nicht ausgewertet).

### Kartenlauf im Betrieb

Der erste automatische Lauf der Phase-2-Fassung (2. Dez. 2026, 20:40 UTC) veröffentlichte die Karte ohne Fronten:
der Abruf der ICON-Dateien nacheinander überschritt auf dem Build-Rechner das Zeitlimit von sieben Minuten. Die Dateien
eines Zeitpunkts werden seither gleichzeitig geladen (lokal 63 statt 114 s) und das Limit beträgt 15 Minuten. Der Lauf
schreibt `maps/europe-pressure-status.json` (Fronten gelaufen oder nicht, Version, Modelllauf), die das Dashboard zeigt.
