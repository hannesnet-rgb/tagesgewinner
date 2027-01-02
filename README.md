# Tagesgewinner

Web-App fürs iPhone mit den größten Tagesgewinnern in Deutschland, Europa, USA und Asien, dazu Börsennachrichten. Ein Python-Skript holt die Daten, GitHub Actions führt es stündlich aus, GitHub Pages liefert die App aus.

## Einrichtung

1. **Repo anlegen.** Auf github.com oben rechts auf „+“ und „New repository“ tippen. Name zum Beispiel `tagesgewinner`, Sichtbarkeit „Public“ (GitHub Pages ist bei privaten Repos kostenpflichtig). Kein README anlegen lassen. Dann die Dateien hochladen:

   ```bash
   git remote add origin https://github.com/DEIN-NAME/tagesgewinner.git
   git push -u origin main
   ```

2. **Pages einschalten.** Im Repo unter Settings, Pages, „Build and deployment“ als Source „GitHub Actions“ wählen.

3. **Ersten Lauf starten.** Unter Actions den Workflow „Daten aktualisieren und veröffentlichen“ öffnen, „Run workflow“ drücken. War der Lauf direkt nach dem Hochladen rot, lag das meist an Schritt 2. Ab dann läuft er von selbst.

4. **App öffnen.** Die Adresse steht danach unter Settings, Pages: `https://DEIN-NAME.github.io/tagesgewinner/`

5. **Auf den Home-Bildschirm.** Adresse in Safari öffnen, Teilen-Symbol antippen, „Zum Home-Bildschirm“ wählen. Falls angezeigt, „Als Web-App öffnen“ eingeschaltet lassen, dann „Hinzufügen“.

Meldet der Commit-Schritt „Permission denied“ oder 403: Settings, Actions, General, „Workflow permissions“ auf „Read and write permissions“ stellen.

## Filter

Festgelegt in `scripts/fetch_data.py` unter `MARKETS`, alle Werte in Euro umgerechnet.

| Markt | Mindestkurs | Marktkapitalisierung | Tagesumsatz (3-Monats-Schnitt) |
|---|---|---|---|
| Deutschland | 2 € | 300 Mio. € | 250.000 € |
| Europa | 2 € | 1 Mrd. € | 1 Mio. € |
| USA | 5 € | 2 Mrd. € | 10 Mio. € |
| Asien | 1 € | 2 Mrd. € | 5 Mio. € |

Weitere Regeln:

- Nur Hauptbörsen (Xetra, London, NYSE, Nasdaq, Tokio usw.), kein US-Freiverkehr.
- In Deutschland, Europa und Asien zählt der Firmensitz. Apple auf Xetra erscheint also nicht unter Deutschland. Ausnahmen wie Airbus stehen in `GERMAN_EXCEPTIONS`.
- Fonds, die Yahoo als Aktie führt, werden am Namen erkannt und entfernt.
- Europa enthält auch deutsche Aktien.
- Mehrere Aktiengattungen einer Firma erscheinen einmal.
- Weicht die gemeldete Veränderung um mehr als 10 Prozentpunkte vom Kursverlauf ab, fliegt der Wert heraus. Das fängt Datenfehler nach Aktiensplits ab.

## Was macht die Firma?

Jede Aktienkarte nennt in einem Satz das Geschäft. Die Sätze stehen je Yahoo-Branche in `scripts/industries.py`. Die Detailansicht zeigt dazu die Einleitung des deutschen Wikipedia-Artikels, sofern Titel und Inhalt sicher zur Firma passen, sonst die Kurzbeschreibung von Yahoo. `scripts/shorten.py` fasst beide in ein bis zwei einfache Sätze, mit einem freien Sprachmodell, das über Ollama im Workflow selbst läuft. Klappt das nicht, übersetzt `scripts/translate.py` die englischen Texte mit dem freien Modell Opus-MT (Helsinki-NLP, CC BY 4.0). Texte lassen sich in `scripts/company_cache.json` unter `short` von Hand ändern. Wikipedia wird höchstens achtmal je Lauf gefragt, neue Firmen bekommen den deutschen Text deshalb manchmal erst Stunden später. Einmal geladene Firmendaten bleiben in `scripts/company_cache.json`. Ist ein Text falsch, lösche dort den Eintrag der Firma oder setze `"wikipedia": null`.

## ETFs

Jeder Markt zeigt Aktien und ETFs getrennt, je zehn. Die Mindestwerte für ETFs stehen in `ETF_MARKETS`:

| Markt | Fondsvolumen | Tagesumsatz (3-Monats-Schnitt) |
|---|---|---|
| Deutschland | 100 Mio. € | 100.000 € |
| Europa | 200 Mio. € | 500.000 € |
| USA | 500 Mio. € | 5 Mio. € |
| Asien | 100 Mio. € | 500.000 € |

Was im ETF steckt, leitet `scripts/etfs.py` aus Name und Zusammensetzung ab. Die Detailansicht zeigt dazu die fünf größten Positionen, sofern Yahoo sie nennt.

Gehebelte und gegenläufige Produkte sowie ETCs, ETNs und ETPs werden am Namen erkannt (`SPECIAL_ETF_NAME`) und weggelassen. Anteilsklassen desselben Fonds (Acc, Dist) erscheinen einmal. Der Börsenplatz bestimmt den Markt, nicht das Land, in das der ETF investiert. Für China, Südkorea und Indien nennt Yahoo kein Fondsvolumen, diese Börsen fehlen deshalb bei den ETFs.

## Nachrichten

Die Quellen stehen mit Kategorie in `RSS_FEEDS` (`scripts/fetch_data.py`), eine Zeile je Feed. Für Märkte kommt Yahoo Finance hinzu.

- **Auswahl:** Meldungen zum selben Ereignis werden zusammengefasst. Oben steht, worüber viele Redaktionen berichten und was frisch ist. Je Rubrik bleiben 8 Themen für Politik und Wirtschaft und 6 für Märkte. Der Überblick zeigt davon 3, 3 und 2 (`OVERVIEW` in `app/app.js`).
- **Zusammenfassung:** Der Anrisstext der Redaktion aus dem RSS-Feed, auf ein bis drei Sätze gekürzt. Yahoo liefert keinen.
- **Quelle:** Berichten mehrere, führt der Link bevorzugt zu einer ohne Bezahlschranke (`FREE_SOURCES`).
- **Ausfälle:** Je Feed höchstens 10 Sekunden Wartezeit auf eine Antwort und 25 Sekunden je Abruf. Ein defekter Feed ergibt eine Warnung im Actions-Protokoll. Fällt eine ganze Rubrik aus, bleiben ihre alten Meldungen bis zu 5 Tage stehen.
- **Region:** DACH, Europa, USA oder Asien, erkannt an Orten und Institutionen in der Überschrift (`REGION_WORDS`). Ohne Treffer fehlt die Angabe.

## Zeitplan

Montag bis Freitag stündlich von 01:17 bis 21:17 UTC, am Wochenende zweimal täglich. GitHub startet geplante Läufe bei hoher Last verspätet. Ändern lässt sich das in `.github/workflows/update.yml`.

Liefert Yahoo für einen Markt nichts, bleibt dessen alter Stand erhalten. Fallen alle Märkte aus, wird der Lauf rot und GitHub schickt eine E-Mail.

## Zweite App: Täglich

Unter `app/taeglich/` liegt eine eigenständige App mit täglicher Abhakliste und 2027-Challenge (Liegestütze und Klimmzüge). Der Workflow veröffentlicht sie mit, sobald die Dateien auf `main` liegen: `https://DEIN-NAME.github.io/tagesgewinner/taeglich/`. Auf den Home-Bildschirm kommt sie wie in Schritt 5 oben.

- Die Daten liegen nur auf dem Gerät. Safari und die App auf dem Home-Bildschirm haben getrennte Speicher, eine Sicherungsdatei überträgt den Stand.
- Nach Änderungen an den Dateien `VERSION` in `app/taeglich/sw.js` erhöhen, sonst zeigt das iPhone die alte Fassung.
- Tests der Rechenlogik: `node --test tests/taeglich.test.mjs`

## Dritte App: Sport

Unter `app/sport/` liegt ein Dashboard für Schritte, Kalorien, Wasser und Trainings, erreichbar unter `https://DEIN-NAME.github.io/tagesgewinner/sport/`, sobald die Dateien auf `main` liegen. Auf den Home-Bildschirm kommt es wie in Schritt 5 oben. Die Daten liegen nur auf dem Gerät.

`app/sport/` ist ein Build-Ergebnis. Quelltext und Anleitung: [sport-dashboard/README.md](sport-dashboard/README.md)

## Lokal ausführen

```bash
pip install -r requirements.txt pytest
python scripts/fetch_data.py
python -m pytest
python -m http.server 8000 --directory app
```

yfinance ist kein offizielles Angebot von Yahoo und für private Nutzung gedacht. Keine Anlageberatung.
