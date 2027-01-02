# Sport-Dashboard

Persönliches Dashboard für Schritte, Kalorien, Wasser und Trainings. Alle Daten werden von Hand eingetragen und liegen in einer SQLite-Datei auf dem eigenen Rechner.

## Starten

Nötig sind Python ab 3.10 und Node.js ab 22.12.

```bash
cd sport-dashboard/frontend
npm install
npm run build

cd ../backend
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app
```

Danach läuft die App unter http://localhost:8000, die API-Beschreibung unter http://localhost:8000/docs. Beim nächsten Mal reichen `source .venv/bin/activate` und `uvicorn app.main:app` im Ordner `backend`.

## Auf dem Handy

1. Das Backend für das WLAN öffnen: `uvicorn app.main:app --host 0.0.0.0`
2. Die IP-Adresse des Rechners nachsehen. Mac: `ipconfig getifaddr en0`, Linux: `hostname -I`, Windows: `ipconfig`.
3. Auf dem Handy im selben WLAN `http://DIE-IP:8000` öffnen.
4. In Safari „Teilen“ und „Zum Home-Bildschirm“ wählen, in Chrome „Zum Startbildschirm hinzufügen“.

Der Rechner muss laufen, während die App benutzt wird. Es gibt keine Anmeldung: Jeder im selben WLAN kann die Daten sehen und ändern. Deshalb den Port nicht ins Internet freigeben.

## Demo-Daten

Beim allerersten Start legt die App Beispieldaten für 30 Tage an. Das verhindert `DEMO_MODE=false` vor dem Startbefehl. Von Hand, im Ordner `backend`:

```bash
python -m app.seed --clear    # alles löschen und mit eigenen Daten beginnen
python -m app.seed --reset    # alles löschen und Demo-Daten neu anlegen
```

Beide Befehle löschen auch eigene Einträge. Die Ziele bleiben erhalten.

## Daten

- Speicherort: `backend/data/dashboard.db`, änderbar über `DASHBOARD_DB`. Diese Datei zu kopieren genügt als Sicherung.
- Tabellen: `daily_logs`, `workouts` und `settings` (Ziele und Grundumsatz).
- Distanzen stehen immer in Metern in der Datenbank, die Oberfläche rechnet in Kilometer um.
- Fehlen verbrannte Kalorien, werden sie geschätzt: Grundumsatz + Trainingskalorien + 0,04 kcal je Schritt. Je gelaufenem Kilometer werden vorher 1.200 Schritte abgezogen, damit Läufe nicht doppelt zählen. Für heute steckt schon der Grundumsatz des ganzen Tages darin.

## Entwickeln

In zwei Terminals, die Oberfläche unter http://localhost:5173 lädt Änderungen sofort:

```bash
cd backend && uvicorn app.main:app --reload
cd frontend && npm run dev
```

Tests:

```bash
cd backend && pip install -r requirements-dev.txt && python -m pytest
cd frontend && npm test
```
