# Zwei Wetter-Einbettungen für oberthurgau.ch

## Ziel

Die beiden nicht mehr funktionierenden Fenster auf oberthurgau.ch erhalten eigene, schlanke Ansichten von Oberthurgauer Wetter:

- **Radarloop:** `/embed/radar`, für die vorhandene Fläche mit 180 × 300 Pixeln und flexibler Breite.
- **Regionskarte mit Prognose:** `/embed/aussichten`, für 180 × 520 Pixel.
- Beide Ansichten sind ohne Redaktionsanmeldung erreichbar, nirgends in der App verlinkt und von Suchmaschinen ausgeschlossen.
- `/embed/region`, `/tagesprognose-post-obt`, die Workbench-Einbettungen und die internen `/vorschau/…`-Seiten bleiben unverändert.

## Radarloop

- Ausschliesslich echte Radarmessungen der letzten zwei Stunden bis zum aktuellsten verfügbaren Bild; keine Modellprognose und keine künstlich erzeugten Zwischenbilder.
- Automatischer, wiederholter Ablauf mit kurzer Pause auf dem neuesten Bild.
- Kleine Zeitangabe sowie eine gut erreichbare Play-/Pause-Taste; kein Filmstreifen, kein Einstellungsmenü und keine grossflächige Legende.
- Bei reduzierter Bewegung erscheint zunächst die aktuelle Messung als Standbild; die Wiedergabe lässt sich manuell starten.
- Ein Klick auf die Karte öffnet `/karten/radar` in einem neuen Tab.
- Fehlende oder verspätete Radardaten werden als Lade- beziehungsweise Datenproblem angezeigt und niemals als trockenes Wetter interpretiert.
- Bestehende Radarquellen, Phasenfarben, Kartenbasis und kompakte Quellenangabe werden wiederverwendet.

## Regionskarte und Prognose

- Kompakte Regionskarte für die schmale Seitenleiste mit den vier festen Orten Amriswil, Romanshorn, Arbon und Bischofszell.
- Deutlich reduzierte Marker ohne Warnbanner, Ortssuche oder Stundenregler, damit sich Symbole, Temperaturen und Ortsnamen bei 180 Pixeln nicht überdecken.
- Die Karte zeigt die Tagesübersicht für heute; darunter stehen Heute, Morgen und Übermorgen mit Wochentag, Wettersymbol sowie Tiefst- und Höchsttemperatur.
- Ein Klick öffnet `/karten/region` in einem neuen Tab.
- Die Prognosewerte kommen aus dem vorhandenen regionalen Prognoseabruf; die neue Auswahl erhält einen eigenen Zwischenspeicher und verändert die bestehende Regionskarte nicht.

## Vorschaubilder und Test

- Nach der Umsetzung erhältst du zwei echte Bildschirmfotos als PNG-Dateien: Radarloop in 180 × 300 Pixeln und Regionsprognose in 180 × 520 Pixeln.
- Zusätzlich erhältst du direkte Testlinks auf beiden neuen Ansichten; die Vorschaubilder sind nur für deine Kontrolle und keine starren Ersatzbilder im späteren Betrieb.
- Browserprüfung mit echten Daten: schmale Originalmasse, eine breitere Seitenleiste, keine abgeschnittenen Inhalte oder horizontalen Bildläufe, funktionierende Pause-Taste und korrekte Ziele der Weiterlinks.
- Zusätzlich werden reduzierte Bewegung, Ladezustand und ein simulierter Datenfehler geprüft.
- Die geschützte Post-Einbettung und die bisherige interne Radar-Vorschau werden als Rückfallkontrolle ebenfalls geöffnet.

## Alte Adressen und Einbau

- `/radar_oberthurgau/index.html` leitet dauerhaft auf `/embed/radar` weiter.
- `/aussichten-frames2/` leitet dauerhaft auf `/embed/aussichten` weiter.
- Dadurch funktionieren die Fenster auch, wenn auf oberthurgau.ch lediglich die alte Domain durch `oberthurgauerwetter.ch` ersetzt wird.
- Du erhältst zusätzlich zwei fertige iframe-Zeilen mit `width="100%"`, den bestätigten Höhen 300 und 520 Pixel sowie ohne sichtbaren Rahmen und ohne eingebetteten Bildlauf.
- Die öffentlichen Adressen funktionieren erst nach dem Veröffentlichen; vorher kannst du die Vorschau-Versionen testen.

## Technische Details

- Neue TanStack-Start-Routen für beide Einbettungen sowie zwei ausdrückliche Weiterleitungsrouten mit maskiertem Punkt in `index[.]html`.
- Der bisherige Sammelredirect unter `/embed/$` bleibt für alle übrigen alten Einbettungsadressen bestehen; die Redirect-Tests werden für die beiden Ausnahmen erweitert.
- Ein neuer, klar abgegrenzter Einbettungsmodus kapselt die vereinfachte Radarbedienung und die schmale Regionsdarstellung; Standardverhalten und freigegebene Abspielverfahren der App-Karten bleiben unangetastet.
- Reine Auswahl- und Zeitlogik für den Messungsloop wird klein und testbar gehalten. Für die Zeitsteuerung gelten die vorhandenen Radardaten und keine neuen Modell- oder Datenbankänderungen.
- Beide Seiten erhalten eigene Titel/Beschreibungen, `noindex, nofollow`, keine Sitemap-Aufnahme und die vorhandenen kurzen Embed-Cache-Regeln.
- Die Projektdokumentation und die gespeicherte Einbettungsregel werden um diese ausdrücklich gewünschten zwei Ausnahmen ergänzt; in der Redaktion erscheinen weiterhin keine Einbettungscodes.
- Abschliessend laufen die betroffenen Tests und die Build-Prüfung. Veröffentlicht wird nicht automatisch.
