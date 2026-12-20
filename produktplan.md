# Sunny – Produktplan

## Ziel

Sunny soll dem Nutzer in wenigen Sekunden eine einfache Antwort geben:

> „Wo kann ich jetzt oder bald in der Sonne sitzen?“

Die Karte bleibt wichtig, wird aber nicht zur Hauptoberfläche. Das Produkt soll sich wie ein Werkzeug anfühlen, nicht wie eine Wetter- oder GIS-Anwendung.

## Grundprinzip

**Je einfacher das Interface für den Nutzer, desto besser.**

- Eine klare Hauptfrage pro Bildschirm
- Maximale Konzentration auf das nächste Handlungsziel
- Keine dauerhaft sichtbaren technischen Details
- Keine doppelten Steuerungen
- Keine Panels oder Legenden, die nicht aktiv benötigt werden
- Auf dem Mobilbildschirm zuerst Liste und Handlungsoptionen, dann Karte
- Unsicherheit nur zeigen, wenn sie eine Entscheidung beeinflusst
- Technikbegriffe wie „Schattenmodell“, „WFS“, „Cluster“ oder „GeoJSON“ nicht in der Hauptoberfläche verwenden

## Produktversprechen

Sunny verbindet drei Dinge:

1. Gebäudeschatten am gewählten Ort und Zeitpunkt
2. Regionale Wetterlage
3. Praktische Orte wie Cafés und Restaurants

Das Ergebnis ist keine genaue Vorhersage, sondern eine verständliche Empfehlung.

## MVP

Die erste produktionsnahe Erweiterung sollte nur aus diesen drei Kernfunktionen bestehen:

### 1. Standort finden

- Standortberechtigung einmalig anbieten
- Ohne Zustimmung: Berlin-Übersicht oder manuelle Kartenposition
- Standardvorschlag: „In meiner Nähe“
- Radius wählen können, aber nicht zu viele Optionen anbieten

Empfohlene Radiusstufen:

- 5 Gehminuten
- 10 Gehminuten
- 15 Gehminuten

### 2. Sonnige Orte anzeigen

Der Nutzer sieht eine kurze, sortierte Liste:

- Platzname
- Entfernung
- Fußwegzeit
- Sonnensituation
- Kategorie
- optional bestätigte Außenbestuhlung

Das erste Ergebnis soll die beste naheliegende Option darstellen. Weitere Ergebnisse erscheinen darunter.

Die Karte ist eine sekundäre Ansicht und zeigt dieselben Ergebnisse, nicht eine separate Informationswelt.

### 3. Favoriten speichern und teilen

- Einen Ort als Favorit speichern
- Favorit beim Öffnen erneut aufrufen
- Aktuellen Vorschlag per Link oder Messenger teilen
- Geteilte Links sollen Datum, Uhrzeit und Ort vorselektieren

Diese Funktionen schaffen Wiederholungsnutzen und werden die Karte zu einer Alltagsanwendung.

## Wichtigster Hauptflow

```text
1. Sunny öffnen
2. Standort erkennen
3. Zeitpunkt auswählen: Jetzt / Bald / Eigene Uhrzeit
4. Liste sonniger Orte sehen
5. Ort öffnen
6. Weiteren Ort auswählen oder Vorschlag teilen
```

Der normale Ablauf sollte mit maximal zwei bis drei Aktionen abgeschlossen werden können.

## Zeitpunktauswahl

Nicht mehrere komplexe Kalenderregler auf dem Startbildschirm anzeigen.

Eine einfache Auswahl reicht:

- **Jetzt**
- **In einer Stunde**
- **Mittags**
- **Später** mit Datum und Uhrzeit

Für die Karte kann der bestehende Datum- und Zeitregler erhalten bleiben, aber zunächst ausgeblendet werden, bis der Nutzer „Später“ oder „Auf Karte bearbeiten“ wählt.

## Sonnensituationen

Die Statussprache soll verständlich und nicht zu technisch sein:

| Status | Bedeutung |
|---|---|
| Sonne erwartet | Verschattungsmodell und günstige Wetterlage passen zusammen |
| Vermutlich sonnig | Gebäudegeometrie deutet auf Sonne hin; Wetter kann sich ändern |
| Wahrscheinlich Schatten | Gebäudegeometrie deutet auf Schatten hin |
| Unsicher | Zu wenig Daten oder zu weit herausgezoomt |

Für den MVP nicht mehr als diese vier Zustände anzeigen.

Gelb, grau und schwarz können als sekundäre Kartenfarben erhalten bleiben. Die Liste sollte zusätzlich klaren Text verwenden.

## Sichtbare Informationshierarchie

### Startansicht

- Titel oder Ort
- „In meiner Nähe“
- Zeitpunkt
- Liste der besten Plätze
- kleiner Karten-/Listenumschalter

### Ortsansicht

- Name und Entfernung
- Sonnensituation für den gewählten Zeitraum
- Außenbestuhlung, wenn vorhanden
- Öffnungszeiten
- Adresse
- Teilen
- Karte/Route öffnen

### Karte

Die Karte bleibt für:

- örtliche Orientierung
- Gebäudeschatten
- manuelle Verschiebung
- Rückkehr zur Vorschlagsliste

Sie sollte nicht die primären Inhalte und Filter dauerhaft überdecken.

## Bewusst weglassen

Die folgenden Ideen sind attraktiv, sollten aber nach dem MVP und nicht gleichzeitig umgesetzt werden:

- Mehrere Startpunkte
- Community-Berichte
- Fotos
- Bewertergebnisse
- Social-Profil
- Push-Benachrichtigungen
- Saisonkalender
- Wetterkarten für viele Parameter
- Komplexe Filter
- 3D als Standardansicht
- Schattensicherheit in Prozent
- Öffentliche Platzdaten als eigener Content-Bereich

## Erweiterung nach dem MVP

### Phase 2 – Alltag verbessern

- Favoritenliste
- Sonnensuche für einen Zeitraum
- „Wann wird es hier sonnig?“
- „Wie lange bleibt es sonnig?“
- Kleine Tagesübersicht am Ort
- Öffnungszeiten stärker berücksichtigen
- Bessere leere Zustände und Fehlertexte

### Phase 3 – Wiederkehrende Nutzung

- Favoritenwarnungen
- „Heute ab 15:30 Sonne in deiner Nähe“
- Premium-Wetterpräferenzen
- Mehrere Favoriten
- Standortprofile, etwa Wohnung oder Arbeit
- Frühe Nutzungsmöglichkeiten per Saisonpass

### Phase 4 – Planung für mehrere Personen

- Treffpunkt für mehrere Orte
- Gemeinsame sonnige Zeit finden
- Link-basierte Planung ohne Account
- Ergebnis teilen

Community-Bestätigungen erst danach einführen, wenn eine klare Moderation und Qualitätskontrolle möglich ist.

## UX-Leitlinien

### Smartphone

- Keine horizontale Informationsüberflutung
- Primäre Karte erst nach einer Nutzeraktion oder als Umschaltansicht
- Große, stabile Aktionsbuttons
- Liste mit klaren Abständen
- Vollbild oder Bottom Sheet für Ortsdetails
- Zurück-Funktion immer sichtbar

### Desktop

- Karte kann Hauptfläche bleiben
- Liste und Karte müssen parallel lesbar sein
- Keine dauerhaft offenen, großen Informationsboxen
- Technische Hinweise in einem kleinen „Mehr erfahren“-Bereich

### Texte

- Kurz und direkt
- Keine Vorhersage als absolute Gewissheit
- Keine doppelte Aussage von Karte und Text
- Unsicherheit in normaler Sprache erklären

## Vertrauen und Transparenz

Die Produktoberfläche soll zwischen drei Ebenen unterscheiden:

1. Modell: tatsächliche Gebäudegeometrie
2. Wetter: regionale Prognose
3. Ort: OSM-Daten oder Community-Daten

Technische Details dürfen in einer kleinen „Details“-Ansicht liegen, müssen aber nicht Teil des normalen Flows sein.

Ein Platz in der Karte darf nicht als „Sonnensicher“ bezeichnet werden, wenn:

- Außenplätze unbekannt sind
- der OSM-Punkt im Gebäude liegt
- die Wetterlage unsicher ist
- Bäume oder Markisen fehlen

## Datenerweiterungen

Für nachgelagerte Verbesserungen können ergänzt werden:

- Öffentliche Sitzplätze
- Parks
- Grünflächen
- Seen und Badestellen
- Wintergärten
- Spielplätze
- Terrassen mit bestätigter Nutzung

Die erste Erweiterung sollte nicht neue Inhalte liefern, sondern den bestehenden Vorschlag besser filtern und sortieren.

## Monetarisierung

Die Kernkarte bleibt kostenlos nutzbar.

### Kostenlos

- Standortsuche
- 7-Tage-Basisansicht
- Grundkarte
- wenige Favoriten
- Teilen

### Saisonpass

Möglicher Preis:

- 5 bis 7 Euro für Frühling oder Sommer
- 9 bis 12 Euro für eine ganze Sonnensaison

### Monatliches Abo

Nur falls stabile Wiederholungsnutzung und Mehrwert nachweisbar sind:

- etwa 2,99 Euro pro Monat

### Premium-Funktionen

- mehrere Favoriten
- persönliche Sonnensuche für einen Zeitraum
- Push-Erinnerungen
- Treffpunkt-Planung
- erweiterte Ortsdetails
- Werbefreiheit

Keine Werbung auf der Hauptkarte. Eine visuelle Werbefläche würde dem Prinzip der einfachen Nutzung widersprechen.

## Priorisierte Roadmap

### Sprint 1 – Einfacher Hauptflow

- Standort
- Jetzt/Bald
- einfache Liste sonniger Orte
- Karten-/Listenumschalter
- klarere Statustexte

Akzeptanzkriterien:

- Eine Sonnensuche benötigt maximal drei Aktionen
- Das beste Ergebnis ist in unter 30 Sekunden verständlich
- Die mobile Startansicht zeigt keine Technikdetails
- Ohne Geolocation bleibt Sunny vollständig nutzbar

### Sprint 2 – Wiederkehrende Nutzung

- Favoriten
- Teilen
- geteilte Vorwahl von Ort und Zeitpunkt
- gespeicherte Ansicht

### Sprint 3 – Mehr Planung

- Sonnendauer
- Tagesübersicht pro Ort
- „Nächste Sonne“-Sortierung
- Öffnungszeiten

### Sprint 4 – Monetarisierung testen

- Saisonpass
- Premium-Status
- 1 bis 2 Paywall-Momente
- Messung der Conversion

Die Zahlung darf den Basisnutzen nicht abschneiden. Sunny muss zuerst klar kostenlos sinnvoll sein.

## Erfolgskriterien

Relevante Kennzahlen:

- Anteil der Nutzer, die einen Vorschlag öffnen
- Anteil der Nutzer, die einen Vorschlag teilen
- Anteil der Nutzer, die einen Ort speichern
- Rückkehrende Nutzer innerhalb von sieben Tagen
- Anzahl abgeschlossener Sonnensuchen
- Anteil der Nutzer, die einen Premium-Angebot sehen
- Conversion auf Saisonpass
- Anteil als falsch gemeldeter Vorschläge
- Nutzung auf dem Smartphone gegenüber Desktop

Nicht als Kernmetrik:

- reine Kartenaufrufe
- Anzahl angezeigter Gebäude
- Anzahl berechneter Schatten
- technischer Featureumfang
