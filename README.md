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

Die Karte deckt die amtlichen Berliner Ortsteile Mitte und Prenzlauer Berg ab. Sie startet am AOK-Gebäude in der Rosenthaler Straße mit sichtbaren Gebäudedetails und Schatten; die restlichen Bereiche sind durch Verschieben und Zoomen erreichbar. Die Ortsteilgrenzen werden als GeoJSON mitgeliefert, Gebäudegrundrisse und Höhen-Teilflächen live aus den Berliner WFS-Diensten geladen. Der frühere AOK-Ausschnitt bleibt als Regressionstest für die Schattenberechnung erhalten.

## Datenabdeckung

- Ortsteilgrenzen: [ALKIS Berlin Ortsteile](https://gdi.berlin.de/services/wfs/alkis_ortsteile), Layer `alkis_ortsteile:ortsteile`
- Gebäudegrundrisse: [ALKIS Gebäude](https://gdi.berlin.de/services/wfs/alkis_gebaeude), Layer `alkis_gebaeude:gebaeude`
- Höhen-Teilflächen: [Umweltatlas Gebäudehöhen](https://gdi.berlin.de/services/wfs/ua_gebaeudehoehen), Layer `ua_gebaeudehoehen:gebaeudehoehen`
- Die WFS-Daten werden nur für den sichtbaren Kartenausschnitt angefordert, erweitert um 250 m für nahe Schatten. Dadurch muss der Browser nicht zehntausende Gebäude auf einmal laden.
- Ab einem Kartenzoom von 15,5 werden Daten geladen. Ausschnitte mit mehr als 5.000 Treffern erfordern weiteres Hineinzoomen, damit die Berechnung responsiv bleibt.
- Bei niedrigem Sonnenstand können Schatten länger als 250 m sein; dann können außerhalb des Datenpuffers liegende Gebäude fehlen.
- Die amtlichen Höhenattribute kennzeichnen Dachhöhen aus Laserscan-Daten und Geländehöhen aus der Verschneidung mit dem DGM10. Die Daten sind unter der [Datenlizenz Deutschland – Zero 2.0](https://www.govdata.de/dl-de/zero-2-0) veröffentlicht.

## Weiterentwicklung

- Gekacheltes Caching kann wiederholte WFS-Abfragen beim Schwenken reduzieren.
- Für sehr niedrige Sonnenstände wäre ein größerer, dynamischer Schattenpuffer nötig; dieser sollte mit einer Obergrenze versehen werden, um die Datenabfrage klein zu halten.

## Funktionsprinzip

Für jedes Gebäude werden der Sonnenstand mit SunCalc und die Schattenlänge aus Höhe und Sonnenhöhe berechnet:

```text
Schattenlänge = Gebäudehöhe / tan(Sonnenhöhe)
Schattenrichtung = Sonnenazimut + 180 Grad
```

Jede Höhen-Teilfläche wird mit ihrer gemessenen Höhe in Sonnenrichtung verschoben. Die projizierten Flächen pro Teilfläche werden vereinigt und gemeinsam als Schatten dargestellt. Das ist genauer als eine einzige Höhe je Gebäude, bleibt aber ein vereinfachtes 2D-Prismenmodell: Dachschrägen und Höhenverläufe innerhalb einer Teilfläche werden nicht modelliert.

Die Schattenflächen haben eine einheitliche dunkle Darstellung, damit sich Überlappungen nicht weiter verdunkeln. Sobald die Sonne unter dem Horizont steht, dimmt eine zusätzliche Nachtfläche die gesamte Karte. Im Header zeigen ein beweglicher Sonnenmarker und die Gradangabe den aktuellen Sonnenstand.

## Grenzen

Die Karte zeigt ausschließlich geometrische Schatten:

- keine Wolken oder Wettervorhersage
- keine Baumkronen oder Balkone
- keine genaue Geländehöhe
- keine Aussage über gefühlte Temperatur oder Aufenthaltsqualität

3D-Darstellung kann später ergänzt werden, ist für den Hauptzweck aber nicht erforderlich.
