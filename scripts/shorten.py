#!/usr/bin/env python3
"""Fasst Firmenbeschreibungen in ein bis zwei einfache deutsche Sätze.

Nutzt das kostenlose Kontingent von GitHub Models. Den Zugang (GITHUB_TOKEN) stellt der
Workflow bereit, es ist kein eigener Schlüssel nötig. Jede Firma wird einmal gekürzt und
unter "short" in company_cache.json gespeichert. Dort lässt sich ein Text auch von Hand
ändern. Scheitert der Dienst, übersetzt danach translate.py die englischen Texte.
"""

import json
import os
import re
import sys

import requests

from fetch_data import COMPANY_CACHE, DATA_DIR, warn, write_json
from translate import load_markets

URL = "https://models.github.ai/inference/chat/completions"
MODELS = ("openai/gpt-4.1", "openai/gpt-4o", "openai/gpt-4.1-mini")  # der erste, der antwortet
BATCH = 10
MAX_LENGTH = 190

PROMPT = """Du erklärst Börsenneulingen auf Deutsch, was eine Firma macht.
Du bekommst ein JSON-Objekt: Kürzel der Firma und dazu eine Beschreibung.
Antworte nur mit einem JSON-Objekt mit denselben Kürzeln und deinem Text als Wert.

Regeln für jeden Text:
- Ein oder zwei kurze Sätze, zusammen höchstens 25 Wörter.
- Sag, was die Firma herstellt oder anbietet und wer es nutzt oder wofür man es braucht.
- Alltagswörter. Keine Fachbegriffe und kein Englisch, sonst kurz umschreiben: statt
  "Remote Connectivity" etwa "Software, mit der man andere Computer aus der Ferne steuert".
- Nur Tatsachen aus der Beschreibung, nichts dazuerfinden. Begriffe erklären ist erlaubt.
- Weglassen: Börse, Index, Gründungsjahr, Rechtsform, Länderlisten, Sparten, Firmensitz.
- Beginne direkt mit dem Verb, ohne Firmennamen: "Baut Roboter, die in Lagern Kisten tragen."
- Keine Werbung, keine Gedankenstriche."""


def source_of(entry: dict) -> dict | None:
    """Der ungekürzte Text mit seiner Quelle: erst Wikipedia, sonst Yahoo."""
    if entry.get("wikipedia"):
        return entry["wikipedia"]
    if entry.get("english"):
        return {"about": entry["english"], "aboutSource": "Yahoo Finance"}
    return None


def acceptable(text) -> bool:
    return (isinstance(text, str) and 15 <= len(text) <= MAX_LENGTH
            and not re.search(r"[–—*#]|\b(the|and|company)\b", text))


def ask(texts: dict[str, str]) -> dict:
    """Schickt einen Stapel Texte an das erste Modell, das antwortet."""
    error = None
    for model in MODELS:
        try:
            response = requests.post(
                URL, timeout=60, headers={"Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}"},
                json={"model": model, "temperature": 0.2, "response_format": {"type": "json_object"},
                      "messages": [{"role": "system", "content": PROMPT},
                                   {"role": "user", "content": json.dumps(texts, ensure_ascii=False)}]})
            if not response.ok:
                raise RuntimeError(f"HTTP {response.status_code}: {response.text[:150]}")
            return json.loads(response.json()["choices"][0]["message"]["content"])
        except Exception as problem:
            error = problem
            print(f"  {model}: {problem!r}")
    raise RuntimeError(f"Kein Modell hat geantwortet, zuletzt: {error!r}")


def main() -> int:
    markets = load_markets()
    cache = json.loads(COMPANY_CACHE.read_text(encoding="utf-8"))
    stocks = [stock for market in markets.values() for stock in market["stocks"]]
    sources = {stock["symbol"]: source for stock in stocks
               if "short" not in (entry := cache.get(stock["symbol"], {}))
               and (source := source_of(entry))}
    symbols, done = list(sources), 0
    for start in range(0, len(symbols), BATCH):
        batch = symbols[start:start + BATCH]
        try:
            answer = ask({symbol: sources[symbol]["about"] for symbol in batch})
        except Exception as error:
            warn(f"Beschreibungen nicht gekürzt: {error}")
            break
        for symbol in batch:
            if not acceptable(answer.get(symbol)):
                print(f"  {symbol} verworfen: {answer.get(symbol)!r}")
                continue
            source = sources[symbol]
            cache[symbol]["short"] = {**source, "about": answer[symbol], "aboutLang": "de",
                                      "aboutSource": f"{source['aboutSource']}, mit KI gekürzt"}
            done += 1

    write_json(COMPANY_CACHE, cache, indent=0, sort_keys=True)
    for stock in stocks:
        stock.update(cache.get(stock["symbol"], {}).get("short", {}))
    for key, market in markets.items():
        write_json(DATA_DIR / f"{key}.json", market, separators=(",", ":"))
    print(f"{done} von {len(symbols)} Beschreibungen gekürzt")
    return 0


if __name__ == "__main__":
    sys.exit(main())
