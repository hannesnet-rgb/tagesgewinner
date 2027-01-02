# Sport

Dashboard für Schritte, Kalorien, Wasser und Trainings, gebaut mit React, Tailwind CSS und Recharts. Die fertige App liegt in `app/sport/` und wird mit den anderen Apps über GitHub Pages veröffentlicht. Hier liegt ihr Quelltext.

## Ändern

Nötig ist Node.js ab 22.12.

```bash
cd sport-dashboard
npm install
npm run dev      # Vorschau mit sofortiger Aktualisierung
npm test         # Tests der Rechenlogik und des Speichers
npm run build    # schreibt die fertige App nach app/sport/
```

Nach jeder Änderung `npm run build` ausführen und `app/sport/` mit committen, der Workflow baut nicht selbst. Dateien in `app/sport/` nicht von Hand ändern, der nächste Build überschreibt sie. Die Version des Offline-Speichers setzt der Build.

## Daten

- Alles liegt im Browser des Geräts (`localStorage`, Schlüssel `sport.data`). Safari und die App auf dem Home-Bildschirm haben getrennte Speicher, eine Sicherungsdatei überträgt den Stand.
- Sichern und Einlesen: Regler-Symbol im Banner der Übersicht. Einlesen ersetzt den ganzen Stand.
- Beim ersten Start gibt es Beispieldaten für 30 Tage. „Beispiele löschen“ entfernt nur sie, eigene und bearbeitete Einträge bleiben.
- Fehlen verbrannte Kalorien, werden sie geschätzt: Grundumsatz + Trainingskalorien + 0,04 kcal je Schritt. Je gelaufenem Kilometer werden vorher 1.200 Schritte abgezogen, damit Läufe nicht doppelt zählen. Für heute steckt schon der Grundumsatz des ganzen Tages darin.
