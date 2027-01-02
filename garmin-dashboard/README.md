# Garmin-Dashboard

Persönliches Dashboard für Garmin-Connect-Daten: FastAPI und SQLite im Backend, React, Tailwind und Recharts im Frontend. Ohne API-Key läuft es mit erfundenen Beispieldaten.

## Starten

Nötig sind Python ab 3.12 und Node.js ab 22. Alle Befehle gehen vom Ordner `garmin-dashboard` aus.

```bash
# Frontend bauen
cd frontend
npm install
npm run build

# Backend starten
cd ../backend
python3 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app
```

Danach http://127.0.0.1:8000 öffnen. Das Backend liefert das gebaute Frontend mit aus.

Zum Entwickeln das Backend mit `uvicorn app.main:app --reload` starten und in einem zweiten Terminal `npm run dev` im Ordner `frontend`. Die Seite liegt dann unter http://localhost:5173.

## Echte Daten

1. Key auf https://connect.garmin.com/app/settings/personalApiToken erstellen.
2. In `backend/.env` eintragen: `GARMIN_PERSONAL_API_KEY=...` und `DEMO_MODE=false`.
3. Backend neu starten.

Der erste Abruf holt 90 Tage. Pulsverläufe von Trainings kommen in Gruppen von 25 je Abruf, bei vielen Einheiten sind sie also erst nach ein paar Läufen vollständig. Danach werden alle 30 Minuten die letzten Tage aktualisiert. Zeiträume und Abstand stehen in `.env.example`.

Demo-Daten liegen in `backend/data/demo.db`, echte in `backend/data/garmin.db`.

Die App hat keine Anmeldung. Wer den Port erreicht, sieht deine Gesundheitsdaten. `uvicorn` lauscht ohne weitere Angaben nur auf dem eigenen Rechner. Mit `--host 0.0.0.0` ist sie im ganzen Heimnetz erreichbar, ins offene Internet gehört sie so nicht.

## Was Garmin nicht liefert

- Zum Schlaf gibt die Personal API je Stadium nur die Dauer heraus, nicht die Abfolge in der Nacht. Die Stufen zeigen deshalb Anteile.
- Zu Gym-Einheiten kommen Übungen, keine Muskeln. Die Zuordnung steht in `backend/app/muscles.py` und lässt sich dort ändern. Ohne erfasste Übungen bleibt die Figur grau.
- Der Pulsverlauf eines Trainings stammt aus der FIT-Datei. Von Hand eingetragene Einheiten haben keine.

## Aufbau

```
backend/app/config.py    Einstellungen aus .env
backend/app/db.py        Tabellen und Schreibzugriffe
backend/app/garmin.py    Abruf und Umwandlung der Garmin-Daten
backend/app/demo.py      Beispieldaten
backend/app/sync.py      Ablauf eines Abrufs
backend/app/muscles.py   Übung zu Muskelgruppe
backend/app/main.py      API und Zeitplan
frontend/src/pages       Übersicht, Detailseiten, Sport
frontend/src/components  Kacheln, Diagramme, Muskelfigur
```

Die API-Beschreibung steht bei laufendem Backend unter `/docs`.

Tests: im Ordner `backend` einmal `pip install -r requirements-dev.txt`, dann `python -m pytest`.
