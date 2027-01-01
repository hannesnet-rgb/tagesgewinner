#!/usr/bin/env python3
"""Fasst Firmenbeschreibungen in ein bis zwei einfache deutsche Sätze.

  python scripts/shorten.py --count   zeigt, wie viele Texte offen sind
  python scripts/shorten.py           kürzt sie (braucht Ollama und das Modell aus MODEL)

Das Sprachmodell läuft im Workflow selbst, ohne Konto und ohne Kosten. Jede Firma wird
einmal gekürzt und unter "short" in company_cache.json gespeichert. Dort lässt sich ein
Text auch von Hand ändern. Klappt es nicht, übersetzt translate.py die englischen Texte.
"""

import json
import os
import re
import sys

import requests

from fetch_data import COMPANY_CACHE, DATA_DIR, warn, write_json
from translate import load_markets

URL = "http://localhost:11434/api/chat"
MODEL = os.environ.get("SHORTEN_MODEL", "gemma4:e4b")
MAX_LENGTH = 190

PROMPT = """Du erklärst Börsenneulingen auf Deutsch, was eine Firma macht.

Regeln:
- Ein oder zwei kurze Sätze, zusammen höchstens 25 Wörter.
- Sag, was die Firma herstellt oder anbietet und wofür man es braucht.
- Alltagswörter. Fachbegriffe und Englisch kurz umschreiben oder weglassen.
- Nur Tatsachen aus der Beschreibung, nichts dazuerfinden.
- Weglassen: Börse, Index, Gründungsjahr, Rechtsform, Länderlisten, Sparten, Firmensitz.
- Beginne direkt mit dem Verb, ohne Firmennamen. Schreib "Stellt Stecker her", nie "Herstellt Stecker".
- Keine Werbung, keine Gedankenstriche. Antworte nur mit dem Text."""

EXAMPLES = (
    ("TeamViewer SE, together with its subsidiaries, provides remote connectivity solutions worldwide.",
     "Bietet Software, mit der man andere Computer aus der Ferne steuert."),
    ("Die Sto SE & Co. KGaA mit Sitz in Weizen ist ein Hersteller von Farben, Putzen, Lacken und "
     "Beschichtungssystemen sowie Wärmedämmverbundsystemen.",
     "Stellt Farben, Putze und Lacke her. Dazu kommen Dämmungen für Hauswände."),
    ("Okeanis Eco Tankers Corp., a shipping company, owns and operates tanker vessels worldwide. It "
     "operates a fleet of 16 tanker vessels focusing on the transportation of crude oil.",
     "Transportiert Rohöl mit 16 eigenen Tankschiffen."),
)


def source_of(entry: dict) -> dict | None:
    """Der ungekürzte Text mit seiner Quelle: erst Wikipedia, sonst Yahoo."""
    if entry.get("wikipedia"):
        return entry["wikipedia"]
    if entry.get("english"):
        return {"about": entry["english"], "aboutSource": "Yahoo Finance"}
    return None


def acceptable(text) -> bool:
    return (isinstance(text, str) and 15 <= len(text) <= MAX_LENGTH
            and not re.search(r"[–—*#]|\b(the|and|company)\b|^Herstellt\b", text))


def ask(text: str) -> str:
    messages = [{"role": "system", "content": PROMPT}]
    for source, answer in EXAMPLES:
        messages += [{"role": "user", "content": source}, {"role": "assistant", "content": answer}]
    response = requests.post(URL, timeout=180, json={
        "model": MODEL, "stream": False, "think": False, "options": {"temperature": 0.2, "num_predict": 120},
        "messages": [*messages, {"role": "user", "content": text}]})
    response.raise_for_status()
    return fix_german(" ".join(response.json()["message"]["content"].split()).strip('"„“'))


def fix_german(text: str) -> str:
    """Das Modell trennt "herstellen" oft nicht: "Herstellt Stecker." """
    return re.sub(r"^Herstellt ([^.]+)", r"Stellt \1 her", text)


def main() -> int:
    markets = load_markets()
    cache = json.loads(COMPANY_CACHE.read_text(encoding="utf-8"))
    stocks = [stock for market in markets.values() for stock in market["stocks"]]
    sources = {stock["symbol"]: source for stock in stocks
               if "short" not in (entry := cache.get(stock["symbol"], {}))
               and (source := source_of(entry))}
    if "--count" in sys.argv:
        print(len(sources))
        return 0

    done = 0
    for symbol, source in sources.items():
        try:
            answer = ask(source["about"])
        except Exception as error:
            warn(f"Beschreibungen nicht gekürzt: {error!r}")
            break
        if not acceptable(answer):
            print(f"  {symbol} verworfen: {answer!r}")
            continue
        cache[symbol]["short"] = {**source, "about": answer, "aboutLang": "de",
                                  "aboutSource": f"{source['aboutSource']}, mit KI gekürzt"}
        done += 1

    write_json(COMPANY_CACHE, cache, indent=0, sort_keys=True)
    for stock in stocks:
        stock.update(cache.get(stock["symbol"], {}).get("short", {}))
    for key, market in markets.items():
        write_json(DATA_DIR / f"{key}.json", market, separators=(",", ":"))
    print(f"{done} von {len(sources)} Beschreibungen gekürzt")
    return 0


if __name__ == "__main__":
    sys.exit(main())
