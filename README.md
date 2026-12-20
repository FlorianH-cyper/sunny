# sunny

Sonneneinstrahlungs-Tracker für Berlin.

Dieser Prototyp zeigt auf einer Karte, wohin die geometrischen Gebäudeschatten zu einem gewählten Datum und einer gewählten Uhrzeit fallen. Die erste Ausbaustufe ist bewusst als 2D-Karte mit Zeitregler umgesetzt.

## Entwicklungsstart

```bash
nvm use 26
npm install
npm test
npm run dev
```

Die Karte deckt sämtliche 97 amtlichen Berliner Ortsteile ab. Sie startet am hervorgehobenen AOK-Gebäude in der Rosenthaler Straße; alle Berliner Bereiche sind durch Verschieben und Zoomen erreichbar. Die Ortsteilgrenzen werden als GeoJSON mitgeliefert, Gebäudegrundrisse und Höhen-Teilflächen live aus den Berliner WFS-Diensten geladen. Der frühere AOK-Ausschnitt bleibt als Regressionstest für die Schattenberechnung erhalten.

Ein Kartenklick setzt den Wetter-Prüfpunkt. Für diesen Punkt zeigt Open-Meteo stündliche Bewölkung, Niederschlag und direkte Einstrahlung für gestern und die kommenden sieben Tage. Eine dezente Kartenfärbung wird bei Bewölkung stärker und bei Regen bläulicher; die dunklen Flächen bleiben die geometrischen Gebäudeschatten. Wetterdaten sind eine regionale Prognose, keine Garantie für tatsächliche Sonne am markierten Ort. Beim Abruf werden die Koordinaten an Open-Meteo übermittelt.

Cafés stammen aus einem OpenStreetMap-Overpass-Snapshot vom 20.12.2026 (`amenity=cafe`; 2.611 eindeutige Einträge). Cafés mit erfasstem Außenbereich sind standardmäßig sichtbar; beim Ausschalten von „Only confirmed outdoor seating“ kommen Cafés mit fehlender Angabe hinzu. Einträge mit bestätigtem `outdoor_seating=no` werden immer ausgeschlossen. Fehlende OSM-Angaben werden nicht als „kein Außenbereich“ interpretiert. Café-Daten stehen unter der ODbL; die Kartenansicht verlinkt auf die OpenStreetMap-Attribution.

Die Café-Marker haben drei Zustände: wahrscheinlich sonnig (gelb), unbekannt (grau) und nicht sonnig/Schatten (schwarz). Die Schätzung bezieht sich auf den OSM-Café-Punkt, nicht auf die Terrasse. Bei kleinen Zoomstufen zeigen Café-Cluster den häufigsten Status; ohne eindeutige Mehrheit bleibt der Cluster grau. Gebäudeschatten werden nur ab Zoom 15,5 für den sichtbaren Ausschnitt berechnet; bei niedrigerem Zoom kann ein sonniger Wetterstatus daher unbekannt bleiben. Ein Klick zeigt Wetter und Schatten am Café-Punkt getrennt. OSM enthält keine Terrassenkoordinaten, die Terrasse selbst lässt sich daher nicht sicher bewerten. Die Wetterprognose kommt vom aktuell gesetzten Karten-Pin und gilt als regionale Näherung.

## Datenabdeckung

- Ortsteilgrenzen: [ALKIS Berlin Ortsteile](https://gdi.berlin.de/services/wfs/alkis_ortsteile), Layer `alkis_ortsteile:ortsteile`
- Gebäudegrundrisse: [ALKIS Gebäude](https://gdi.berlin.de/services/wfs/alkis_gebaeude), Layer `alkis_gebaeude:gebaeude`
- Höhen-Teilflächen: [Umweltatlas Gebäudehöhen](https://gdi.berlin.de/services/wfs/ua_gebaeudehoehen), Layer `ua_gebaeudehoehen:gebaeudehoehen`
- Die WFS-Daten werden nur für den sichtbaren Kartenausschnitt angefordert, erweitert um einen dynamischen Schattenpuffer (mindestens 250 m, höchstens 2.000 m). Dadurch muss der Browser nicht zehntausende Gebäude auf einmal laden.
- Ab einem Kartenzoom von 15,5 werden Daten geladen. Ausschnitte mit mehr als 5.000 Treffern erfordern weiteres Hineinzoomen, damit die Berechnung responsiv bleibt.
- Bei sehr niedrigem Sonnenstand können Schatten länger als der begrenzte Datenpuffer sein; dann können außerhalb des Datenpuffers liegende Gebäude fehlen.
- Die amtlichen Höhenattribute kennzeichnen Dachhöhen aus Laserscan-Daten und Geländehöhen aus der Verschneidung mit dem DGM10. Die Daten sind unter der [Datenlizenz Deutschland – Zero 2.0](https://www.govdata.de/dl-de/zero-2-0) veröffentlicht.

## Weiterentwicklung

- Die sichtbaren Gebäudedaten werden in maximal 64 räumlichen 500-m-Kacheln zwischengespeichert; beim erneuten Besuch einer Kachel werden keine neuen WFS-Abfragen gestartet.
- Bei Sonnenhöhen unter etwa 7 Grad wächst der Schattenpuffer aus der angenommenen maximalen Gebäudehöhe von 30 m. Er ist auf 2.000 m begrenzt, damit tiefer Sonnenstand nicht zu unkontrolliert großen WFS-Abfragen führt.

## Funktionsprinzip

Für jedes Gebäude werden der Sonnenstand mit SunCalc und die Schattenlänge aus Höhe und Sonnenhöhe berechnet:

```text
Schattenlänge = Gebäudehöhe / tan(Sonnenhöhe)
Schattenrichtung = Sonnenazimut + 180 Grad
```

Jede Höhen-Teilfläche wird mit ihrer gemessenen Höhe in Sonnenrichtung verschoben. Die projizierten Flächen pro Teilfläche werden vereinigt und gemeinsam als Schatten dargestellt. Das ist genauer als eine einzige Höhe je Gebäude, bleibt aber ein vereinfachtes 2D-Prismenmodell: Dachschrägen und Höhenverläufe innerhalb einer Teilfläche werden nicht modelliert.

Die Schattenflächen haben eine einheitliche dunkle Darstellung, damit sich Überlappungen nicht weiter verdunkeln. Sobald die Sonne unter dem Horizont steht, dimmt eine zusätzliche Nachtfläche die gesamte Karte. Im Header zeigen ein beweglicher Sonnenmarker und die Gradangabe den aktuellen Sonnenstand.

## Grenzen

Die Karte zeigt geometrische Schatten und eine separate, stündliche Wetterprognose:

- Wetterdaten sind eine regionale Prognose, keine Garantie für tatsächliche Sonne am markierten Ort
- Café-Status ist eine Näherung am OSM-Kartenpunkt, nicht an der exakten Terrasse; Bäume, Markisen und lokale Wetterunterschiede sind nicht modelliert
- keine Baumkronen oder Balkone
- keine genaue Geländehöhe
- keine Aussage über gefühlte Temperatur oder Aufenthaltsqualität

3D-Darstellung kann später ergänzt werden, ist für den Hauptzweck aber nicht erforderlich.
