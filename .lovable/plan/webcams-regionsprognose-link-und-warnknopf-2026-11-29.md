# Webcams, Regionsprognose-Link und Warnknopf

## 1. Webcams: normale Bilder statt Panoramen
- Betroffen sind die drei Rundum-Kameras Romanshorn, Erlen und Sitterdorf; Arbon, Güttingen und Münsterlingen liefern bereits normale Bilder und bleiben.
- Für die drei Orte zuerst eine gewöhnliche Webcam mit frei abrufbarem Bild suchen und eintragen (inkl. Quelle).
- Wo es keine gibt: aus dem Panorama nur einen normalen Bildausschnitt im Querformat zeigen (Vorschau, Webcam-Seite und wechselnde Kachel), statt des schmalen Rundum-Streifens. Der Ausschnitt ist pro Kamera in der Redaktion einstellbar (links / Mitte / rechts).
- Kameras, die weder das eine noch das andere brauchbar liefern, werden entfernt.

## 2. Regionsprognose auf dem Handy: kein Sprung mehr zur alten Seite
- Der einzige Link zur alten Webseite in der Regionsprognose ist der farbige Warnbalken über der Karte. Er fällt mit Punkt 3 weg; der neue Knopf öffnet die Warnkarte in der App.

## 3. Warnbalken durch Knopf ersetzen
- Regionsprognose (Handy und Desktop) und Post-Tagesprognose: Balken über der Karte entfernen, kein leerer Streifen.
- Stattdessen in der Kopfzeile der rote Knopf «Aktuelle Warnungen» wie auf der Desktop-Startseite – nur bei aktiver Warnung, führt zur Warnkarte in der App.
- Post-Tagesprognose: derselbe Knopf mit Text auch auf dem Handy. Adresse der Seite bleibt unverändert.
- Startseite Handy (runder Warnknopf beim Ort) und Desktop bleiben wie sie sind.
- Die Einbettungen auf der alten Webseite behalten ihren Balken unverändert.

## Technische Details
- `region-map.tsx`: `showWarnBanner` bleibt als Schalter, Standard nur noch für `/embed/*` aktiv; `karten.region.tsx` und `tagesprognose-post-obt.tsx` übergeben `showWarnBanner={false}`.
- Warnknopf aus `index.tsx` in eine gemeinsame Komponente (`components/warnings/header-warning-button.tsx`) auslagern; Auswahl über bestehendes `pickHomeWarning`/`useActiveWarnings`. Variante mit Text auf allen Breiten für die Post-Seite.
- `PublicWeatherLayout`: `headerAction` auch ausserhalb der Startseite anzeigen (Regionsprognose), ohne das X der Detailseiten zu verdrängen.
- Webcams: optionales Feld `crop` (`left|center|right`) im `webcamSchema`, Darstellung mit festem 16:9-Rahmen und `object-cover`/`object-position`; Roundshot-Einträge nutzen `large_url` als Bildquelle. Daten in `site_content.webcams` anpassen; Test für Schema-Standardwert.
- Prüfung: Regionsprognose (Handy), Post-Seite (Handy/Desktop) und Webcams im Browser; `/embed/region` unverändert.

## Offen
- Auf der Post-Seite erscheinen derzeit nur echte Warnungen, keine Testwarnungen; das bleibt so, sofern nicht anders gewünscht.
