#!/usr/bin/env python3
"""Übersetzt englische Firmenbeschreibungen ins Deutsche, ohne fremden Dienst.

  python scripts/translate.py --count   zeigt, wie viele Texte offen sind
  python scripts/translate.py           übersetzt sie (braucht requirements-translate.txt)

Das Ergebnis landet in company_cache.json, jede Firma wird also nur einmal übersetzt,
und in den JSON-Dateien der App.
"""

import json
import re
import sys

from fetch_data import COMPANY_CACHE, DATA_DIR, MARKETS, SENTENCE_END, TRANSLATED_SOURCE, warn, write_json

MODEL = "Helsinki-NLP/opus-mt-en-de"
# Die Hauptfassung liegt nur im alten Pickle-Format vor. Dieser Stand enthält dieselben
# Gewichte als Safetensors, das beim Laden keinen Code ausführen kann.
REVISION = "refs/pr/4"


def load_markets() -> dict:
    return {key: json.loads(path.read_text(encoding="utf-8"))
            for key in MARKETS if (path := DATA_DIR / f"{key}.json").exists()}


def open_texts(markets: dict) -> dict[str, str]:
    """Alle Aktien, die in der App noch einen englischen Text zeigen, schon vereinfacht."""
    return {stock["symbol"]: simplify(stock["about"], stock["name"]) for market in markets.values()
            for stock in market["stocks"] if stock.get("aboutLang") == "en"}


def simplify(text: str, name: str = "") -> str:
    """Schreibt Börsenenglisch so um, dass die Übersetzung natürlicher klingt."""
    # Eigennamen übersetzt das Modell mit ("CHAPTERS" wurde zu "KAPITELS"). Der Name
    # steht ohnehin als Überschrift darüber.
    if name and text.lower().startswith(name.lower()):
        text = "The company" + text[len(name):]
    text = re.sub(r",? together with its (consolidated )?subsidiar(y|ies),?", "", text)
    text = re.sub(r"^The company, (an? [^,]+), (?=[a-z]+s\b)", r"The company is \1. The company ", text)
    text = re.sub(r"(^|(?<=[.!?] ))It (?=[a-z])", "The company ", text)
    text = re.sub(r"\bengages in the\b", "is active in the", text)
    text = re.sub(r"\bexplores for\b", "searches for", text)
    return re.sub(r",? and internationally\b", " and in other countries", text)


def plausible(english: str, german: str) -> bool:
    """Erkennt abgebrochene Übersetzungen und Endlosschleifen des Modells."""
    words = german.lower().split()
    return (0.5 <= len(german) / max(len(english), 1) <= 2.2
            and len(set(words)) >= 0.45 * len(words))


def translate_all(texts: dict[str, str], translate) -> dict[str, str]:
    """`translate` nimmt eine Liste englischer Sätze und gibt deutsche zurück."""
    result = {}
    for symbol, source in texts.items():
        german = " ".join(s.strip() for s in translate(SENTENCE_END.split(source)))
        if plausible(source, german):
            result[symbol] = german
        else:
            warn(f"Übersetzung für {symbol} unbrauchbar, der englische Text bleibt: {german[:80]}")
    return result


def load_model():
    from transformers import MarianMTModel, MarianTokenizer
    tokenizer = MarianTokenizer.from_pretrained(MODEL)
    model = MarianMTModel.from_pretrained(MODEL, revision=REVISION, use_safetensors=True)

    def translate(sentences: list[str]) -> list[str]:
        batch = tokenizer(sentences, return_tensors="pt", padding=True, truncation=True)
        output = model.generate(**batch, num_beams=5, max_new_tokens=300)
        return tokenizer.batch_decode(output, skip_special_tokens=True)
    return translate


def main() -> int:
    markets = load_markets()
    texts = open_texts(markets)
    if "--count" in sys.argv:
        print(len(texts))
        return 0
    if not texts:
        return 0

    german = translate_all(texts, load_model())
    cache = json.loads(COMPANY_CACHE.read_text(encoding="utf-8"))
    for symbol, text in german.items():
        cache.setdefault(symbol, {})["german"] = text
    write_json(COMPANY_CACHE, cache, indent=0, sort_keys=True)
    for key, market in markets.items():
        for stock in market["stocks"]:
            if stock.get("aboutLang") == "en" and stock["symbol"] in german:
                stock.update(about=german[stock["symbol"]], aboutLang="de",
                             aboutSource=TRANSLATED_SOURCE)
        write_json(DATA_DIR / f"{key}.json", market, separators=(",", ":"))
    print(f"{len(german)} von {len(texts)} Beschreibungen übersetzt")
    return 0


if __name__ == "__main__":
    sys.exit(main())
