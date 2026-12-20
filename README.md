# sunny

Sonneneinstrahlungs-Tracker für Berlin.

Dieser Prototyp zeigt auf einer 2D-/3D-Karte, wohin die geometrischen Gebäudeschatten zu einem gewählten Datum und einer gewählten Uhrzeit fallen.

## Entwicklungsstart

```bash
nvm use 26
npm install
npm test
npm run dev
```

Die Karte deckt sämtliche 97 amtlichen Berliner Ortsteile ab. Sie startet am hervorgehobenen AOK-Gebäude in der Rosenthaler Straße; alle Berliner Bereiche sind durch Verschieben und Zoomen erreichbar. Die Karte kann bis Zoom 9 herausgezoomt werden; die geneigte 3D-Kameraperspektive und Sonnenanzeige bleiben dabei erhalten. Detaillierte Gebäude-Extrusionen und Schatten werden erst ab Zoom 15,5 geladen, damit beim Stadtüberblick keine großflächigen WFS-Daten oder Schattengeometrien die Performance belasten. Die Ortsteilgrenzen werden als GeoJSON mitgeliefert, Gebäudegrundrisse und Höhen-Teilflächen live aus den Berliner WFS-Diensten geladen. Der frühere AOK-Ausschnitt bleibt als Regressionstest für die Schattenberechnung erhalten.

Die Kartenaktionen bieten einen Berlin-Überblick und eine Gebäudeansicht am aktuellen Kartenausschnitt. Die Gebäudeansicht verwendet Zoom 15,5 – den weitesten Zoom, bei dem Gebäudedetails geladen werden. Ein Klick auf ein Café oder Restaurant fokussiert den Ort; die vorherige Kameraposition kann anschließend mit „Zurück“ wiederhergestellt werden. Alle Ansichten bleiben frei verschieb- und zoombar.

Ein Kartenklick setzt den Wetter-Prüfpunkt. Für diesen Punkt zeigt Open-Meteo stündliche Bewölkung, Niederschlag und direkte Einstrahlung für gestern und die kommenden sieben Tage. Eine dezente Kartenfärbung wird bei Bewölkung stärker und bei Regen bläulicher; die dunklen Flächen bleiben die geometrischen Gebäudeschatten. Wetterdaten sind eine regionale Prognose, keine Garantie für tatsächliche Sonne am markierten Ort. Beim Abruf werden die Koordinaten an Open-Meteo übermittelt.

Cafés (2.611 Einträge) und Restaurants (4.760 Einträge) stammen aus OpenStreetMap-Overpass-Snapshots vom 20.12.2026. Über den Filter im Header wird jeweils eine Kategorie angezeigt; standardmäßig sind Cafés ausgewählt. Der Filter für bestätigte Außenbestuhlung gilt für Cafés und Restaurants. Wenn er ausgeschaltet wird, kommen Einträge mit fehlender Angabe hinzu; `outdoor_seating=no` bleibt immer ausgeschlossen. Die OSM-Daten stehen unter der ODbL; die OpenStreetMap-Attribution und Kartenlegende sind über das Info-Symbol erreichbar.

Die Karte bietet am unteren Rand nur Datums- und Zeitregler sowie „Now“ und „Noon“. Legende, Anzahl der Orte, Wetter am Karten-Pin und Modellhinweise sind im Info-Bedienfeld zusammengefasst.

Café- und Restaurant-Marker haben drei Zustände: wahrscheinlich sonnig (gelb), unbekannt (grau) und nicht sonnig/Schatten (schwarz). Liegt ein OSM-Punkt innerhalb eines Gebäudes, prüft die App bis zu 16 nahe Außenpunkte in 5 bis 20 m Entfernung; gelb oder schwarz wird nur vergeben, wenn mindestens 70 % der geprüften Punkte denselben Status haben. Diese Umgebungsschätzung ist weder eine bestätigte Gehweg- noch Terrassenposition. Bei kleinen Zoomstufen zeigen Cluster den häufigsten Status; ohne eindeutige Mehrheit bleibt der Cluster grau. Gebäudeschatten werden nur ab Zoom 15,5 für den sichtbaren Ausschnitt berechnet; bei niedrigerem Zoom kann ein sonniger Wetterstatus daher unbekannt bleiben. Ein Klick zeigt die regionale Wetterlage am aktuell gesetzten Karten-Pin und erklärt, ob Außenpunkte für die Schätzung verwendet wurden. OSM enthält keine Terrassenkoordinaten; Bäume, Markisen und lokale Wetterunterschiede sind nicht modelliert. Die Wetterprognose kommt vom aktuell gesetzten Karten-Pin und gilt als regionale Näherung.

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
- Bei Sonnenhöhen zwischen 0 und etwa 7 Grad wächst der Schattenpuffer aus der angenommenen maximalen Gebäudehöhe von 30 m. Er ist auf 2.000 m begrenzt; nachts bleibt er klein, weil dann keine Gebäudeschatten berechnet werden.
- Schattengeometrien werden in einem Web Worker berechnet; Viewport- und Zeitänderungen werden gebündelt, damit schnelle Eingaben keine unnötigen WFS-Anfragen erzeugen.
- `npm test` enthält Performance-Budgets für die Berliner Schatten-Testdaten (1,5 s) und 20.000 Tag/Nacht-Theme-Berechnungen (500 ms). Die Budgets sind großzügig gewählt, um Regressionen abzufangen, ohne normale Laufzeitunterschiede zwischen Geräten zu bestrafen.

## Funktionsprinzip

Für jedes Gebäude werden der Sonnenstand mit SunCalc und die Schattenlänge aus Höhe und Sonnenhöhe berechnet:

```text
Schattenlänge = Gebäudehöhe / tan(Sonnenhöhe)
Schattenrichtung = Sonnenazimut + 180 Grad
```

Jede Höhen-Teilfläche wird mit ihrer gemessenen Höhe in Sonnenrichtung verschoben. Die projizierten Flächen pro Teilfläche werden vereinigt und gemeinsam als Schatten dargestellt. Das ist genauer als eine einzige Höhe je Gebäude, bleibt aber ein vereinfachtes 2D-Prismenmodell: Dachschrägen und Höhenverläufe innerhalb einer Teilfläche werden nicht modelliert.

Die Schattenflächen haben eine einheitliche dunkle Darstellung, damit sich Überlappungen nicht weiter verdunkeln. Die MapLibre-Himmelsfarben, Gebäude- und Schattenfarben, Extrusionsbeleuchtung sowie das Nachtoverlay wechseln weich mit der Sonnenhöhe zwischen Nacht, Dämmerung und Tag. Im Header zeigt ein beweglicher Sonnenmarker den ungefähren Tagesverlauf.

## Grenzen

Die Karte zeigt geometrische Schatten und eine separate, stündliche Wetterprognose:

- Wetterdaten sind eine regionale Prognose, keine Garantie für tatsächliche Sonne am markierten Ort
- Bei Café-Punkten im Gebäude basiert der Status auf nahen Außenpunkten, nicht auf einer bekannten Terrasse oder Gehwegfläche; Bäume, Markisen und lokale Wetterunterschiede sind nicht modelliert
- keine Baumkronen oder Balkone
- keine genaue Geländehöhe
- keine Aussage über gefühlte Temperatur oder Aufenthaltsqualität

Die 3D-Darstellung ergänzt die Schattenkarte um Gebäudevolumen und eine geneigte Perspektive; sie lässt sich für eine flache Kartenansicht abschalten.
