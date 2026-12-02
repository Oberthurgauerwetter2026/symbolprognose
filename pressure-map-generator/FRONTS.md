# Frontenanalyse der Bodendruckkarte

Verfahren: Hewson (1998) in der Umsetzung von Sansom & Catto (2024, GMD 17, 6137),
Referenzcode <https://github.com/phil-sansom/front_id> (MIT). Code: `front_analysis.py`,
Daten: `icon_data.py`, Tests: `test_front_analysis.py`.

## Daten

| | |
|---|---|
| Modell | ICON global des DWD, direkt von DWD Open Data (`opendata.dwd.de/weather/nwp/icon`) |
| Native Auflösung | Dreiecksgitter, rund 13 km |
| Analysegitter | 0,5° × 0,5°, Mittel aller nativen Zellen je Kästchen (keine Interpolation) |
| Gebiet | 37° W – 57° E, 20° – 82° N: Kartenausschnitt plus Rand von `nsmooth + 2` Kästchen |
| Niveaus | 925, 850, 700 hPa: Temperatur, relative Feuchte, Wind; Bodendruck für die Maske |
| Zeitpunkte | Gültigkeitszeit, 3 h und 6 h davor, je aus dem neuesten veröffentlichten Lauf |
| Glättung | 18 Durchgänge (Referenz: 8 bei 0,75°; gleiche physikalische Glättungslänge) |

Theta-W wird auf den nativen Zellen gerechnet und danach gemittelt. Zellen, deren
Druckfläche unter dem Boden liegt (Bodendruck < Niveau), zählen nicht; ein Kästchen
mit weniger als der Hälfte gültiger Zellen gilt als unterirdisch.

Isobaren und Niederschlag der Karte kommen weiterhin von Open-Meteo (ICON). Die
Fronten werden nur gezeichnet, wenn ihre Gültigkeitszeit mit der der Karte übereinstimmt.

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
