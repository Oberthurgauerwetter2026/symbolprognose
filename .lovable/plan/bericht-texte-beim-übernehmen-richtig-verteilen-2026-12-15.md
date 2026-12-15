# Bericht: Texte beim Übernehmen richtig verteilen

## Bestätigter Fehler
Im Screenshot steht «Föhnbedingt meist trocken, in der Folgenacht vereinzelt wenig Regen nicht ganz ausgeschlossen.» im Feld «Wind». Die aktuelle Zuordnung erkennt bereits das Wortstück «föhn» als Windangabe. Daher wird dieser Wettersatz falsch einsortiert. Beide «Folgetag übernehmen»-Knöpfe kopieren den Text; anschliessend verteilt dieselbe Zuordnung ihn auf Wetter, Temperatur und Wind.

## Anpassung
1. Die Satzzuordnung präzisieren: «föhnbedingt trocken» beschreibt Wetter und gehört nicht allein wegen «Föhn» ins Windfeld. Echte Windangaben wie «Mässiger Föhn» oder «Kräftiger Südwestwind» bleiben bei Wind; eindeutige Temperaturangaben bleiben bei Temperatur.
2. Gemischte oder uneindeutige Sätze ohne Textverlust im Wetterfeld belassen, statt allein aufgrund eines Wortstücks Wind oder Temperatur anzunehmen.
3. Beide Übernahmewege sowie das erneute Laden eines Berichtstextes mit der verbesserten Zuordnung prüfen. Die Veröffentlichung bleibt ein gemeinsamer Textblock; bestehende Texte werden nicht automatisch umgeschrieben oder veröffentlicht.

## Prüfung
- Den Satz aus deinem Screenshot als dauerhaften Fehlerfall testen: vollständig bei Wetter, Wind und Temperatur leer.
- Echte Föhn-/Windangaben, Temperaturangaben und gemischte Absätze als Gegenproben testen.
- In der Redaktion «Folgetag übernehmen» bei Prognose und Aussichten ausführen und die drei Zielfelder prüfen, ohne den Bericht zu veröffentlichen.
- Vor Abschluss die aktuellen App-Prüfungen kontrollieren.

## Technische Details
Die Anpassung betrifft die gemeinsame Klassifizierung in `src/lib/report-editor-text.ts` und zugehörige Tests. Die Kopierfunktionen in `src/lib/weather-report.ts` sowie die Verwendung in `ReportTextFields` werden auf unveränderten Textinhalt und korrekte Verteilung geprüft. Keine Änderung an Speicherung oder öffentlicher Darstellung vorgesehen.
