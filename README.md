# sunny
sonneneinstrahlungs Tracker

- Gebäudeflächen und möglichst auch Gebäudehöhen für Berlin als Kartendaten laden.
- Den Sonnenstand aus Datum, Uhrzeit und Standort berechnen.
- Für jedes Gebäude den Schatten anhand seiner Höhe und des Sonnenstands projizieren.
- Das Ergebnis auf einer 2D- oder 3D-Karte anzeigen, idealerweise mit einem Zeitregler.

Der Knackpunkt ist weniger die Sonnenberechnung als die **Qualität der Gebäudedaten**: Ohne verlässliche Höhen sind Schatten nur grob. Bäume, Balkone und lokale Details wären ebenfalls schwierig. Außerdem sagt die Karte zunächst nur etwas über **geometrischen Schatten** – nicht über Wolken, Wetter oder ob es sich vor Ort angenehm sonnig anfühlt.

Für einen ersten Prototyp wäre eine 2D-Karte mit Zeitregler und vereinfachten Gebäudedaten sinnvoll. 3D kann später dazukommen; es sieht eindrucksvoller aus, ist für die grundlegende Schattenberechnung aber nicht zwingend nötig. Ziel ist es zu wissen, wo man jetzt die nächsten stunden noch sonne hat, beispielweise wenn man sich für ein cafe entscheidet in dem man draußen den abend verbringen möchte.
