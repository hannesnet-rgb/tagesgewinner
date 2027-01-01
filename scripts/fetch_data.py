#!/usr/bin/env python3
"""Holt Tagesgewinner und Börsennachrichten und schreibt sie als JSON nach app/data/.

Ablauf je Markt:
  1. Yahoo-Screener je Land abfragen (sortiert nach Tagesveränderung)
  2. Mindestwerte prüfen (siehe MARKETS), veraltete Kurse und Zweitnotierungen entfernen
  3. 30-Tage-Verlauf laden und die Tagesveränderung damit gegenprüfen
  4. JSON schreiben. Schlägt ein Markt fehl, bleibt seine alte Datei unverändert.

Aufruf: python scripts/fetch_data.py
"""

from __future__ import annotations

import email.utils
import html
import json
import math
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import yfinance as yf
from yfinance.data import YfData

from etfs import describe_etf
from industries import describe_industry, german_country

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "app" / "data"
COMPANY_CACHE = ROOT / "scripts" / "company_cache.json"

# ---------------------------------------------------------------------------
# Einstellungen
# ---------------------------------------------------------------------------

TOP_N = 10              # Aktien und ETFs je Markt
PAGE_SIZE = 250         # Obergrenze von Yahoo
MAX_PAGES = 4           # je Land
MAX_QUOTE_AGE_DAYS = 6  # übersteht Wochenenden und Feiertage
MAX_DEVIATION = 10      # erlaubte Abweichung in Prozentpunkten zum Kursverlauf

# Mindestwerte, alle in Euro umgerechnet:
#   min_price     Kurs, hält Pennystocks fern. In Asien niedriger, weil dort auch
#                 Großbanken oft für umgerechnet 1 bis 2 Euro gehandelt werden.
#   min_cap       Marktkapitalisierung
#   min_turnover  üblicher Tagesumsatz (Kurs x Durchschnittsvolumen über 3 Monate).
#                 Entfernt Werte, bei denen wenige Käufe den Kurs springen lassen.
MARKETS = {
    "deutschland": {
        "regions": ["de"],
        "min_price": 2, "min_cap": 300e6, "min_turnover": 250e3,
    },
    "europa": {
        "regions": ["de", "gb", "fr", "nl", "be", "ch", "it", "es", "se", "no",
                    "dk", "fi", "at", "pt", "ie", "pl"],
        "min_price": 2, "min_cap": 1e9, "min_turnover": 1e6,
    },
    "usa": {
        "regions": ["us"],
        "min_price": 5, "min_cap": 2e9, "min_turnover": 10e6,
    },
    "asien": {
        "regions": ["jp", "hk", "cn", "kr", "tw", "in", "sg"],
        "min_price": 1, "min_cap": 2e9, "min_turnover": 5e6,
    },
}

# ETFs: min_cap ist hier das Fondsvolumen. Yahoo nennt es ohne Währung. Umgerechnet
# wird mit der Handelswährung, bei Zweitnotierungen ist der Wert daher ungefähr.
ETF_MARKETS = {
    "deutschland": {
        "regions": ["de"],
        "min_price": 1, "min_cap": 100e6, "min_turnover": 100e3,
    },
    "europa": {
        "regions": ["de", "gb", "fr", "nl", "it", "ch"],
        "min_price": 1, "min_cap": 200e6, "min_turnover": 500e3,
    },
    "usa": {
        "regions": ["us"],
        "min_price": 5, "min_cap": 500e6, "min_turnover": 5e6,
    },
    "asien": {  # für China, Südkorea und Indien liefert Yahoo kein Fondsvolumen
        "regions": ["jp", "hk", "tw", "sg"],
        "min_price": 0.5, "min_cap": 100e6, "min_turnover": 500e3,
    },
}

# Nur Hauptbörsen. Regionalbörsen und der US-Freiverkehr bleiben außen vor.
EXCHANGES = {
    "de": ["GER"], "gb": ["LSE"], "fr": ["PAR"], "nl": ["AMS"], "be": ["BRU"],
    "ch": ["EBS"], "it": ["MIL"], "es": ["MCE"], "se": ["STO"], "no": ["OSL"],
    "dk": ["CPH"], "fi": ["HEL"], "at": ["VIE"], "pt": ["LIS"], "ie": ["ISE"],
    "pl": ["WSE"], "us": ["NMS", "NYQ", "NGM", "NCM", "ASE"], "jp": ["JPX"],
    "hk": ["HKG"], "cn": ["SHH", "SHZ"], "kr": ["KSC", "KOE"],
    "tw": ["TAI", "TWO"], "in": ["NSI"], "sg": ["SES"],
}

ETF_EXCHANGES = {**EXCHANGES, "us": ["PCX", "BTS", "NGM", "NMS", "ASE"]}

EXCHANGE_NAMES = {
    "PCX": "NYSE Arca", "BTS": "Cboe",
    "GER": "Xetra", "LSE": "London", "PAR": "Paris", "AMS": "Amsterdam",
    "BRU": "Brüssel", "EBS": "Zürich", "MIL": "Mailand", "MCE": "Madrid",
    "STO": "Stockholm", "OSL": "Oslo", "CPH": "Kopenhagen", "HEL": "Helsinki",
    "VIE": "Wien", "LIS": "Lissabon", "ISE": "Dublin", "WSE": "Warschau",
    "NMS": "Nasdaq", "NGM": "Nasdaq", "NCM": "Nasdaq", "NYQ": "NYSE",
    "ASE": "NYSE American", "JPX": "Tokio", "HKG": "Hongkong",
    "SHH": "Shanghai", "SHZ": "Shenzhen", "KSC": "Seoul", "KOE": "Kosdaq",
    "TAI": "Taipeh", "TWO": "Taipeh OTC", "NSI": "Mumbai (NSE)", "SES": "Singapur",
}

# An europäischen und asiatischen Börsen sind auch ausländische Konzerne gelistet
# (Apple auf Xetra zum Beispiel). Der Firmensitz entscheidet, ob ein Wert zählt.
EUROPE = {
    "Germany", "United Kingdom", "France", "Netherlands", "Belgium", "Switzerland",
    "Italy", "Spain", "Sweden", "Norway", "Denmark", "Finland", "Austria",
    "Portugal", "Ireland", "Poland", "Luxembourg", "Jersey", "Guernsey",
    "Isle of Man", "Iceland", "Faroe Islands", "Liechtenstein", "Malta", "Cyprus",
    "Greece", "Czech Republic",
}
ASIA = {
    "Japan", "Hong Kong", "China", "South Korea", "Taiwan", "India", "Singapore",
    "Macau", "Thailand", "Malaysia", "Indonesia",
}
HOME_COUNTRIES = {"deutschland": {"Germany"}, "europa": EUROPE, "asien": ASIA}

# Deutsche Indexwerte, deren rechtlicher Sitz im Ausland liegt.
GERMAN_EXCEPTIONS = {"AIR.DE", "QIA.DE"}

# Yahoo führt manche Rohstoff- und Indexfonds als Aktie.
FUND_NAME = re.compile(
    r"\b(ETF|ETC|ETN|UCITS|iShares)\b|\bPhysical\b.*\bTrust\b|\b(Bitcoin|Ethereum) Trust\b",
    re.IGNORECASE)

# Keine gewöhnlichen ETFs: gehebelte und gegenläufige Produkte sowie ETCs, ETNs und
# ETPs (Schuldverschreibungen, oft auf einzelne Rohstoffe oder Kryptowährungen).
SPECIAL_ETF_NAME = re.compile(
    r"\b(Ultra\w*|Leveraged|Inverse|Bull|Bear|Daily|ET[CNP]s?|Physical)\b"
    r"|\bShort\b(?![ -]*(Term|Duration|Maturity|Dated))"
    r"|(?<![\w.])[-+]?\d(\.\d+)?X\b",
    re.IGNORECASE)

# London notiert in Pence.
MINOR_UNITS = {"GBp": ("GBP", 100), "GBX": ("GBP", 100)}

# Kuratierte Feeds: (Kategorie, Quelle, Region oder None, Adresse).
# Die Reihenfolge zählt: Steht ein Artikel in zwei Feeds, gilt die obere Kategorie.
# Die Region ist nur die Vorgabe, Ortsangaben in der Überschrift gehen vor.
RSS_FEEDS = [
    ("maerkte", "tagesschau", None, "https://www.tagesschau.de/wirtschaft/finanzen/index~rss2.xml"),
    ("maerkte", "FAZ", None, "https://www.faz.net/rss/aktuell/finanzen/"),
    ("maerkte", "Handelsblatt", None, "https://www.handelsblatt.com/contentexport/feed/finanzen"),

    ("wirtschaft", "tagesschau", None, "https://www.tagesschau.de/wirtschaft/index~rss2.xml"),
    ("wirtschaft", "ZEIT", None, "https://newsfeed.zeit.de/wirtschaft/index"),
    ("wirtschaft", "SPIEGEL", None, "https://www.spiegel.de/wirtschaft/index.rss"),
    ("wirtschaft", "n-tv", None, "https://www.n-tv.de/wirtschaft/rss"),
    ("wirtschaft", "SRF", "dach", "https://www.srf.ch/news/bnf/rss/1926"),

    ("politik", "tagesschau", "dach", "https://www.tagesschau.de/inland/innenpolitik/index~rss2.xml"),
    ("politik", "tagesschau", None, "https://www.tagesschau.de/ausland/index~rss2.xml"),
    ("politik", "ZEIT", None, "https://newsfeed.zeit.de/politik/index"),
    ("politik", "SPIEGEL", None, "https://www.spiegel.de/politik/index.rss"),
    ("politik", "Deutschlandfunk", None, "https://www.deutschlandfunk.de/politikportal-100.rss"),
]
NEWS_CATEGORIES = ("maerkte", "wirtschaft", "politik")  # speziellste zuerst

# Grobe Einordnung nach Orten und Institutionen in der Überschrift. Das früheste
# Wort entscheidet. Findet sich keines, bleibt die Meldung ohne Region.
REGION_WORDS = {
    "dach": r"Deutsch\w*|Berlin\w*|Bundes(?!staat)\w*|DAX|MDAX|SDAX|TecDAX|Xetra|Frankfurt\w*"
            r"|Österreich\w*|Wien\w*|ATX|Schweiz\w*|Zürich\w*|SMI",
    "europa": r"EU|EU-\w+|Euro(?:pa|pä|zone|raum)\w*|EZB|Brüssel\w*|EuroStoxx|Nato|Frankreichs?|Paris\w*"
              r"|französisch\w*|Italiens?|italienisch\w*|Spaniens?|spanisch\w*|Polens?|polnisch\w*|Ungarns?"
              r"|Niederlande\w*|Großbritanniens?|britisch\w*|London\w*|FTSE|Ukraine|ukrainisch\w*"
              r"|Schwedens?|Norwegens?|Dänemarks?|Finnlands?|Griechenlands?|Portugals?|Belgiens?|Irlands?"
              r"|Tschechiens?|Rumäniens?|Bulgariens?|Kroatiens?|Serbiens?",
    "usa": r"USA?|US-\w+|Amerikas?|amerikanisch\w*|Trumps?|Washingtons?|New York\w*|Wall Street"
           r"|Fed|Dow|Nasdaq|S&P",
    "asien": r"Asiens?|asiatisch\w*|Chinas?|chinesisch\w*|Pekings?|Hongkongs?|Japans?|japanisch\w*"
             r"|Tokios?|Nikkei|Indiens?|indisch\w*|(?:Süd|Nord)?Koreas?|(?:süd|nord)koreanisch\w*"
             r"|Taiwans?|Singapurs?|Hang Seng",
}
REGION_PATTERNS = {key: re.compile(rf"(?<![\w-])(?:{words})(?!\w)", re.IGNORECASE if key != "usa" else 0)
                   for key, words in REGION_WORDS.items()}

FEED_TIMEOUT = 10        # Sekunden ohne Antwort
FEED_DEADLINE = 25       # Sekunden für einen Abruf insgesamt
FEED_MAX_BYTES = 5_000_000

# Yahoo liefert zu diesen Werten deutschsprachige Meldungen, meist von dpa-AFX.
YAHOO_NEWS_URL = "https://query2.finance.yahoo.com/v1/finance/search"
YAHOO_NEWS_SYMBOLS = ["^GDAXI", "^MDAXI", "^STOXX50E", "^GSPC", "^DJI", "^IXIC",
                      "^N225", "^HSI", "EURUSD=X", "GC=F"]
NEWS_BLOCKED_SOURCES = {"BeInCrypto", "loveMONEY"}  # Krypto und Spartipps statt Börse
NEWS_PER_CATEGORY = {"politik": 8, "wirtschaft": 8, "maerkte": 6}
NEWS_MAX_PER_SOURCE = 3   # je Kategorie, für Abwechslung
NEWS_HALF_LIFE_HOURS = 18 # so schnell verliert eine Meldung an Gewicht
SUMMARY_MAX = 220         # Zeichen
# Ohne Bezahlschranke. Berichten mehrere, verlinkt die App bevorzugt diese Quellen.
FREE_SOURCES = {"tagesschau", "Deutschlandfunk", "SRF", "n-tv"}
NEWS_MAX_AGE_DAYS = 5


# ---------------------------------------------------------------------------
# Hilfsfunktionen
# ---------------------------------------------------------------------------

def warn(message: str) -> None:
    """Erscheint im Actions-Protokoll als Warnung."""
    print("::warning::" + message.replace("\n", " "), flush=True)


def retry(func, attempts: int = 3, wait: float = 5):
    for attempt in range(1, attempts + 1):
        try:
            return func()
        except Exception as error:  # yfinance wirft sehr unterschiedliche Fehler
            permanent = (isinstance(error, urllib.error.HTTPError)
                         and 400 <= error.code < 500 and error.code != 429)
            if attempt == attempts or permanent:
                raise
            print(f"  Versuch {attempt} fehlgeschlagen ({error!r}), neuer Anlauf")
            time.sleep(wait * attempt ** 2)


def number(value) -> float | None:
    if isinstance(value, dict):
        value = value.get("raw")
    try:
        value = float(value)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def write_json(path: Path, payload, **options) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(
        json.dumps(payload, ensure_ascii=False, allow_nan=False, **options) + "\n",
        encoding="utf-8")
    temporary.replace(path)


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def iso(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def etf_name(name: str) -> str:
    """Lässt den Namen der Fondshülle weg: "Multi Units Luxembourg - Amundi ..." """
    return re.sub(r"^[^-]*\b(Luxembourg|Solutions|ICAV|SICAV|OFC|plc)\b[^-]* - ", "", name,
                  flags=re.IGNORECASE)


def etf_key(name: str) -> str:
    """Name ohne Währung und Anteilsklasse: Acc und Dist sind derselbe Fonds."""
    words = re.sub(r"[^\w&+]", " ", name.lower()).split()
    drop = {"usd", "eur", "gbp", "chf", "acc", "dist", "accumulating", "distributing",
            "dis", "inc", "cap", "class", "a", "c", "d", "etf", "ucits", "the", "hedged"}
    return " ".join(w for w in words if w not in drop) or name.lower()


def company_key(name: str) -> str:
    """Vereinheitlicht Namen, damit Aktiengattungen nicht doppelt erscheinen."""
    name = re.sub(r"\(.*?\)", " ", name.lower())
    name = re.sub(r"[.,'&/-]", " ", name)
    words = [w for w in name.split() if w not in {
        "ag", "se", "kgaa", "co", "plc", "sa", "nv", "n", "v", "s", "a", "spa", "p",
        "ab", "asa", "oyj", "inc", "corp", "corporation", "ltd", "limited", "class",
        "b", "c", "publ", "the", "company", "holding", "holdings", "group"}]
    return " ".join(words) or name.strip()


# ---------------------------------------------------------------------------
# Kurse
# ---------------------------------------------------------------------------

def load_fx() -> dict[str, float]:
    """Wechselkurse: Einheiten der Währung je Euro."""
    currencies = ["USD", "GBP", "CHF", "SEK", "NOK", "DKK", "PLN", "JPY", "HKD",
                  "CNY", "KRW", "TWD", "INR", "SGD"]
    symbols = [f"EUR{c}=X" for c in currencies]
    histories = load_histories(symbols, period="5d")
    # yfinance verliert beim gleichzeitigen Laden manchmal einzelne Kurse ("database is
    # locked"). Ohne Wechselkurs fiele ein ganzes Land aus der Liste, daher ein neuer Anlauf.
    for symbol in symbols:
        if symbol not in histories:
            try:
                time.sleep(1)
                histories |= load_histories([symbol], period="5d")
            except Exception as error:
                print(f"  {symbol} erneut fehlgeschlagen: {error!r}")
    rates = {"EUR": 1.0}
    for currency in currencies:
        points = histories.get(f"EUR{currency}=X")
        if points:
            rates[currency] = points[-1][1]
        else:
            warn(f"Kein Wechselkurs für {currency}")
    if len(rates) == 1:
        raise RuntimeError("Keine Wechselkurse erhalten")
    return rates


def load_histories(symbols: list[str], period: str = "1mo") -> dict[str, list]:
    """Tagesschlusskurse als {Symbol: [[Datum, Kurs], ...]}."""
    if not symbols:
        return {}

    def download():
        frame = yf.download(symbols, period=period, interval="1d", group_by="ticker",
                            auto_adjust=False, progress=False, threads=4, timeout=30)
        if frame is None or frame.empty:
            raise RuntimeError("Yahoo lieferte keinen Kursverlauf")
        return frame

    frame = retry(download)
    available = set(frame.columns.get_level_values(0))
    result = {}
    for symbol in symbols:
        if symbol not in available:
            continue
        closes = frame[symbol]["Close"].dropna()
        points = [[day.strftime("%Y-%m-%d"), float(close)]
                  for day, close in closes.items() if close > 0]
        if points:
            result[symbol] = points
    return result


def parse_quote(raw: dict, fx: dict[str, float], etf: bool = False) -> dict | None:
    """Übersetzt einen Screener-Treffer. None, wenn Pflichtangaben fehlen."""
    price = number(raw.get("regularMarketPrice"))
    change = number(raw.get("regularMarketChangePercent"))
    cap = number(raw.get("netAssets" if etf else "marketCap"))
    stamp = number(raw.get("regularMarketTime"))
    symbol, exchange = raw.get("symbol"), raw.get("exchange")
    currency = raw.get("currency")
    if not all([symbol, exchange, currency, price, cap, stamp]) or change is None:
        return None

    currency, divisor = MINOR_UNITS.get(currency, (currency, 1))
    rate = fx.get(currency)
    if not rate:
        return None
    price /= divisor
    if etf and exchange == "LSE" and symbol.startswith("0"):
        return None  # US-Fonds als Zweitnotiz in London

    try:
        zone = ZoneInfo(raw.get("exchangeTimezoneName") or "UTC")
    except (KeyError, ValueError):
        zone = timezone.utc
    moment = datetime.fromtimestamp(stamp, timezone.utc)
    name = (raw.get("longName") or raw.get("shortName") or symbol).strip()
    average_volume = number(raw.get("averageDailyVolume3Month")) or 0
    return {
        "symbol": symbol,
        "etf": etf,
        "name": etf_name(name) if etf else name,
        "exchange": exchange,
        "currency": currency,
        "divisor": divisor,
        "price": price,
        "change": change,
        "price_eur": price / rate,
        "cap_eur": cap / rate,
        "turnover_eur": price * average_volume / rate,
        "volume": number(raw.get("regularMarketVolume")),
        "time": moment,
        "day": moment.astimezone(zone).date().isoformat(),
    }


def passes_filter(quote: dict, market: dict) -> bool:
    return (quote["change"] > 0
            and not (SPECIAL_ETF_NAME if quote["etf"] else FUND_NAME).search(quote["name"])
            and quote["price_eur"] >= market["min_price"]
            and quote["cap_eur"] >= market["min_cap"]
            and quote["turnover_eur"] >= market["min_turnover"])


def screen_region(region: str, fx: dict[str, float], etf: bool = False) -> list[dict]:
    """Alle Gewinner eines Landes, die den lockersten Filter bestehen könnten."""
    markets = ETF_MARKETS if etf else MARKETS
    limits = [m for m in markets.values() if region in m["regions"]]
    strictest = max(limits, key=lambda m: m["min_cap"])
    exchanges = (ETF_EXCHANGES if etf else EXCHANGES)[region]
    make = yf.ETFQuery if etf else yf.EquityQuery
    query = make("and", [
        make("eq", ["region", region]),
        make("is-in", ["exchange", *exchanges]),
        make("gt", ["percentchange", 0]),
        # Grobe Vorauswahl. Je nach Börse rechnet Yahoo in Landeswährung, deshalb
        # bewusst niedrig. Die genaue Prüfung in Euro folgt in passes_filter().
        make("gt", ["fundnetassets" if etf else "intradaymarketcap",
                    int(min(m["min_cap"] for m in limits) * 0.8)]),
    ])

    quotes: list[dict] = []
    for page in range(MAX_PAGES):
        response = retry(lambda: yf.screen(
            query, offset=page * PAGE_SIZE, size=PAGE_SIZE,
            sortField="percentchange", sortAsc=False))
        batch = response.get("quotes") or []
        for raw in batch:
            quote = parse_quote(raw, fx, etf)
            if quote and quote["exchange"] in exchanges:
                quotes.append(quote)
        good = sum(passes_filter(q, strictest) for q in quotes)
        if len(batch) < PAGE_SIZE or good >= TOP_N * 3:
            break
        time.sleep(0.5)
    print(f"  {region}{' ETF' if etf else ''}: {len(quotes)} Treffer")
    return quotes


def only_latest_day(quotes: list[dict], now: datetime) -> list[dict]:
    """Behält je Börse nur Kurse vom jüngsten Handelstag."""
    newest: dict[str, str] = {}
    for quote in quotes:
        newest[quote["exchange"]] = max(newest.get(quote["exchange"], ""), quote["day"])
    oldest = (now - timedelta(days=MAX_QUOTE_AGE_DAYS)).date().isoformat()
    return [q for q in quotes
            if q["day"] == newest[q["exchange"]] and q["day"] >= oldest]


TRANSLATED_SOURCE = "Yahoo Finance, automatisch übersetzt"  # siehe translate.py
WIKIPEDIA_URL = "https://de.wikipedia.org/w/api.php"
ABOUT_MAX = 320            # Zeichen
WIKIPEDIA_PER_RUN = 8      # Wikipedia bremst schnelle Abrufe. Der Rest folgt im nächsten Lauf,
WIKIPEDIA_PAUSE = 2        # gefundene Texte bleiben gespeichert. Pause in Sekunden.
COMPANY_SENTENCE = re.compile(
    r"unternehmen|konzern|hersteller|anbieter|gesellschaft|bank\b|versicher|betreiber|händler"
    r"|produzent|reederei|holding|dienstleister|zulieferer|verlag|brauerei|versorger|entwickler",
    re.IGNORECASE)


def wikipedia_about(name: str) -> dict | None:
    """Einleitung des deutschen Wikipedia-Artikels. None, wenn keiner sicher passt."""
    query = urllib.parse.urlencode({
        "action": "query", "format": "json", "generator": "search", "gsrsearch": name,
        "gsrlimit": 5, "prop": "extracts|info", "inprop": "url", "exintro": 1,
        "explaintext": 1, "exlimit": "max"})
    pages = json.loads(download(f"{WIKIPEDIA_URL}?{query}")).get("query", {}).get("pages", {})
    wanted = company_key(name)
    for page in sorted(pages.values(), key=lambda p: p.get("index", 99)):
        title = company_key(page["title"])
        # Lieber kein Text als einer zur falschen Firma: Der Titel muss passen, und
        # schon die ersten beiden Sätze müssen von einem Unternehmen handeln.
        if title != wanted and not (len(title) >= 5 and wanted.startswith(title + " ")):
            continue
        text = page.get("extract") or ""
        while (cleaned := re.sub(r"\s*\([^()]*\)", "", text)) != text:
            text = cleaned
        about = shorten(text, "", ABOUT_MAX)
        if about and COMPANY_SENTENCE.search(" ".join(SENTENCE_END.split(about)[:2])):
            return {"about": about, "aboutSource": "Wikipedia", "aboutUrl": page["fullurl"],
                    "aboutLang": "de"}
    return None


def load_fund(symbol: str) -> dict:
    """Zusammensetzung eines ETFs: Anteile, Branchen und die fünf größten Aktien."""
    response = YfData().get(
        f"https://query2.finance.yahoo.com/v10/finance/quoteSummary/{symbol}",
        params={"modules": "topHoldings", "formatted": "false"})
    response.raise_for_status()
    top = (response.json()["quoteSummary"]["result"] or [{}])[0].get("topHoldings") or {}
    stocks = number(top.get("stockPosition"))
    holdings = []
    for holding in top.get("holdings") or []:
        share = number(holding.get("holdingPercent"))
        # Aktiengattungen sagen Laien nichts: "Okta Inc Class A" wird zu "Okta Inc".
        name = re.sub(r"\s+(-\s*)?(Ordinary Shares?|Class [A-Z]|PRF|Registered|ADR)\b.*$", "",
                      holding.get("holdingName") or "")
        if name and share:
            holdings.append([name, round(share * 100, 1)])
    return {"stocks": stocks, "bonds": number(top.get("bondPosition")),
            "sectors": {key: value for item in top.get("sectorWeightings") or []
                        for key, raw in item.items() if (value := number(raw))},
            # Ohne Aktien stehen hier nur Geldmarktfonds und Terminkontrakte.
            "holdings": holdings[:5] if (stocks or 0) >= 0.5 else []}


class CompanyLookup:
    """Sitz, Branche und Beschreibung je Symbol. Der Zwischenspeicher spart Anfragen."""

    def __init__(self, path: Path = COMPANY_CACHE):
        self.path = path
        self.failures = 0
        self.wikipedia_left = WIKIPEDIA_PER_RUN
        try:
            stored = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            stored = {}
        # Frühere Fassungen speicherten nur das Land als Text.
        self.cache = {symbol: {"country": entry} if isinstance(entry, str) else entry
                      for symbol, entry in stored.items()}

    def _load(self, symbol: str) -> dict:
        entry = self.cache.get(symbol, {})
        try:
            info = retry(lambda: yf.Ticker(symbol).info, attempts=2, wait=2) or {}
        except Exception as error:
            print(f"  Firmendaten von {symbol} nicht abrufbar: {error!r}")
            return entry
        if info.get("country") or info.get("industry"):
            entry = {"country": info.get("country"), "industry": info.get("industry"),
                     "english": shorten(info.get("longBusinessSummary") or "", "", ABOUT_MAX)}
            self.cache[symbol] = entry
        return entry

    def country(self, symbol: str) -> str | None:
        country = (self.cache.get(symbol) or self._load(symbol)).get("country")
        if not country:
            self.failures += 1
        return country

    def profile(self, symbol: str, name: str) -> dict:
        """Angaben für die App. Was fehlt, fehlt, die Aktie erscheint trotzdem."""
        entry = self.cache.get(symbol, {})
        if "industry" not in entry:
            entry = self._load(symbol)
        if "wikipedia" not in entry and "industry" in entry and self.wikipedia_left > 0:
            self.wikipedia_left -= 1
            try:
                time.sleep(WIKIPEDIA_PAUSE)
                # Auch "nichts gefunden" wird gemerkt, ein Netzfehler dagegen nicht.
                entry["wikipedia"] = wikipedia_about(name)
            except Exception as error:
                self.wikipedia_left = 0  # gesperrt oder offline: für diesen Lauf genug
                print(f"  Wikipedia pausiert bis zum nächsten Lauf: {error!r}")
        result = {"business": describe_industry(entry.get("industry"), entry.get("english") or ""),
                  "country": german_country(entry.get("country"))}
        if entry.get("short"):  # siehe shorten.py
            result.update(entry["short"])
        elif entry.get("wikipedia"):
            result.update(entry["wikipedia"])
        elif entry.get("german"):
            result.update(about=entry["german"], aboutSource=TRANSLATED_SOURCE, aboutLang="de")
        elif entry.get("english"):
            result.update(about=entry["english"], aboutSource="Yahoo Finance", aboutLang="en")
        return {key: value for key, value in result.items() if value}

    def etf_profile(self, symbol: str, name: str, now: datetime) -> dict:
        """Ein Satz zum Inhalt und die größten Positionen, monatlich aufgefrischt."""
        entry = self.cache.get(symbol, {})
        if entry.get("date", "") < (now - timedelta(days=30)).date().isoformat():
            try:
                entry = {**retry(lambda: load_fund(symbol), attempts=2, wait=2),
                         "date": now.date().isoformat()}
                self.cache[symbol] = entry
            except Exception as error:
                print(f"  Fondsdaten von {symbol} nicht abrufbar: {error!r}")
        result = {"business": describe_etf(name, entry.get("stocks"), entry.get("bonds"),
                                           entry.get("sectors")),
                  "holdings": entry.get("holdings")}
        return {key: value for key, value in result.items() if value}

    def save(self) -> None:
        write_json(self.path, self.cache, indent=0, sort_keys=True)


def finish_history(quote: dict, points: list | None) -> list | None:
    """Ergänzt den aktuellen Kurs und verwirft Werte mit unplausiblem Tagessprung."""
    points = [[day, close / quote["divisor"]] for day, close in points or []
              if day <= quote["day"]]
    earlier = [p for p in points if p[0] < quote["day"]]
    if len(earlier) < 4:
        return None
    implied = (quote["price"] / earlier[-1][1] - 1) * 100
    if abs(implied - quote["change"]) > MAX_DEVIATION:
        print(f"  {quote['symbol']} verworfen: {quote['change']:.1f} % gemeldet, "
              f"{implied:.1f} % laut Kursverlauf")
        return None
    return earlier + [[quote["day"], quote["price"]]]


def rounded(value: float) -> float:
    return round(value, 4 if value < 10 else 2)


def build_list(key: str, rules: dict, by_region: dict[str, list[dict]],
               companies: CompanyLookup, now: datetime) -> list[dict]:
    """Die Tagesgewinner eines Marktes. Bei ETFs zählt der Firmensitz nicht."""
    quotes = [q for r in rules["regions"] for q in by_region.get(r, [])]
    if not quotes:
        raise RuntimeError("Screener lieferte keine Kurse")

    candidates = [q for q in only_latest_day(quotes, now) if passes_filter(q, rules)]
    candidates.sort(key=lambda q: (-q["change"], -q["turnover_eur"]))

    homes = None if rules is ETF_MARKETS[key] else HOME_COUNTRIES.get(key)
    failures_before = companies.failures
    picked: dict[str, dict] = {}
    for quote in candidates:
        if len(picked) >= TOP_N + 10:  # Reserve für verworfene Kursverläufe
            break
        if homes and not (key == "deutschland" and quote["symbol"] in GERMAN_EXCEPTIONS):
            if companies.country(quote["symbol"]) not in homes:
                continue
        name = (etf_key if quote["etf"] else company_key)(quote["name"])
        # Bei Doppelnotierung zählt die Börse mit dem höheren Umsatz.
        if name not in picked or quote["turnover_eur"] > picked[name]["turnover_eur"]:
            picked[name] = quote
    if candidates and not picked and companies.failures > failures_before:
        raise RuntimeError("Firmensitze nicht abrufbar")

    chosen = sorted(picked.values(), key=lambda q: -q["change"])
    histories = load_histories([q["symbol"] for q in chosen])
    if chosen and not histories:
        raise RuntimeError("Keine Kursverläufe erhalten")

    entries = []
    for quote in chosen:
        history = finish_history(quote, histories.get(quote["symbol"]))
        if history is None:
            continue
        entries.append({
            "symbol": quote["symbol"],
            "name": quote["name"],
            "exchange": EXCHANGE_NAMES.get(quote["exchange"], quote["exchange"]),
            "currency": quote["currency"],
            "price": rounded(quote["price"]),
            "change": round(quote["change"], 2),
            # Börsenwert der Firma, bei ETFs das Fondsvolumen
            "marketCapEur": round(quote["cap_eur"]),
            "volume": round(quote["volume"]) if quote["volume"] else None,
            "quoteTime": iso(quote["time"]),
            "history": [[day, rounded(close)] for day, close in history],
            **(companies.etf_profile(quote["symbol"], quote["name"], now) if quote["etf"]
               else companies.profile(quote["symbol"], quote["name"])),
        })
        if len(entries) == TOP_N:
            break
    if chosen and not entries:
        raise RuntimeError("Kein Kursverlauf passte zu den gemeldeten Kursen")
    return entries


def filter_info(rules: dict) -> dict:
    return {"minPriceEur": rules["min_price"], "minMarketCapEur": rules["min_cap"],
            "minTurnoverEur": rules["min_turnover"]}


def build_market(key: str, stocks_by_region: dict, etfs_by_region: dict,
                 companies: CompanyLookup, now: datetime) -> dict:
    stocks = build_list(key, MARKETS[key], stocks_by_region, companies, now)
    try:
        etfs = build_list(key, ETF_MARKETS[key], etfs_by_region, companies, now)
    except Exception as error:  # ETFs dürfen die Aktienliste nicht blockieren
        warn(f"ETFs für {key} nicht aktualisiert, alter Stand bleibt: {error!r}")
        try:
            etfs = json.loads((DATA_DIR / f"{key}.json").read_text(encoding="utf-8"))["etfs"]
        except (OSError, ValueError, KeyError, TypeError):
            etfs = []
    return {"market": key, "updated": iso(now),
            "filter": filter_info(MARKETS[key]), "etfFilter": filter_info(ETF_MARKETS[key]),
            "stocks": stocks, "etfs": etfs}


# ---------------------------------------------------------------------------
# Nachrichten
# ---------------------------------------------------------------------------

def detect_region(title: str, default: str | None = None) -> str | None:
    hits = [(match.start(), key) for key, pattern in REGION_PATTERNS.items()
            if (match := pattern.search(title))]
    return min(hits)[1] if hits else default


# Kein Satzende: Abkürzungen, einzelne Buchstaben ("z. B.") und Ordnungszahlen ("1. Januar").
SENTENCE_END = re.compile(
    r"(?<=[.!?…])(?<!\b\w\.)(?<!\d\.)(?<!\b(?:Dr|Nr|St|ca|vs|Co)\.)(?<!\b(?:Inc|Ltd)\.)(?<!\b(?:Mio|Mrd|bzw|usw)\.)"
    r"(?<!\bProf\.)\s+(?=[A-ZÄÖÜ„\"»0-9])")


def shorten(text: str, title: str, limit: int = SUMMARY_MAX) -> str:
    """Macht aus dem Anrisstext der Redaktion ein bis drei kurze Sätze ohne HTML."""
    text = html.unescape(re.sub(r"<[^>]+>", " ", html.unescape(text)))
    text = " ".join(text.split())
    text = re.sub(r"\s*\[?(Mehr|mehr|Weiterlesen)( lesen)?( \.\.\.|\.\.\.|…)?\]?$", "", text)
    text = re.sub(r"(?<=[.!?])\s*Von( [A-ZÄÖÜ][\w.-]+){2,4}\.?$", "", text)  # Autorenzeile
    if not text or title_words(text) <= title_words(title):
        return ""
    result = ""
    for sentence in SENTENCE_END.split(text):
        if result and len(result) + 1 + len(sentence) > limit:
            break
        result = f"{result} {sentence}".strip()
    if len(result) > limit + 60:
        result = result[:limit].rsplit(" ", 1)[0].rstrip(",;:–- ") + " …"
    return result


def parse_date(text: str) -> datetime | None:
    """Versteht RSS 2.0 (RFC 822) sowie Atom und RSS 1.0 (ISO 8601)."""
    for parse in (email.utils.parsedate_to_datetime, datetime.fromisoformat):
        try:
            moment = parse(text.strip())
        except (TypeError, ValueError):
            continue
        return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)
    return None


def parse_feed(xml: bytes, category: str, source: str, region: str | None) -> list[dict]:
    """Liest RSS 2.0, RSS 1.0 und Atom. Unvollständige Einträge werden übergangen."""
    items = []
    for entry in ET.fromstring(xml.lstrip()).iter():
        if entry.tag.rpartition("}")[2] not in ("item", "entry"):
            continue
        fields: dict[str, str] = {}
        for child in entry:
            name = child.tag.rpartition("}")[2]
            value = "".join(child.itertext()).strip()
            if name == "link" and not value and child.get("rel", "alternate") == "alternate":
                value = child.get("href", "").strip()
            if value:
                fields.setdefault(name, value)
        title = " ".join(html.unescape(re.sub(r"<[^>]+>", "", fields.get("title", ""))).split())
        published = parse_date(fields.get("pubDate") or fields.get("published")
                               or fields.get("date") or fields.get("updated") or "")
        if title and fields.get("link") and published:
            items.append({"title": title, "source": source,
                          "summary": shorten(fields.get("description") or fields.get("summary")
                                             or "", title),
                          "url": fields["link"],
                          "published": published, "lang": "de", "category": category,
                          "region": detect_region(title, region)})
    return items


def download(url: str) -> bytes:
    """Lädt einen Feed. Die Gesamtfrist stoppt auch Server, die nur tröpfeln."""
    deadline = time.monotonic() + FEED_DEADLINE
    request = urllib.request.Request(url, headers={
        "User-Agent": "Mozilla/5.0 (RSS reader)",
        "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9"})
    body = bytearray()
    with urllib.request.urlopen(request, timeout=FEED_TIMEOUT) as response:
        while chunk := response.read1(65536):
            body += chunk
            if time.monotonic() > deadline:
                raise TimeoutError(f"länger als {FEED_DEADLINE} Sekunden")
            if len(body) > FEED_MAX_BYTES:
                raise ValueError("Feed ist zu groß")
    return bytes(body)


def load_feed(feed: tuple) -> list[dict]:
    """Ein defekter Feed ergibt eine Warnung und eine leere Liste, nie einen Abbruch."""
    category, source, region, url = feed
    try:
        found = parse_feed(retry(lambda: download(url), attempts=2, wait=2),
                           category, source, region)
    except Exception as error:
        warn(f"Feed {source} ({category}) ausgelassen, {url}: {error!r}")
        return []
    if not found:
        warn(f"Feed {source} ({category}) enthält keine lesbaren Meldungen: {url}")
    else:
        print(f"  {source} ({category}): {len(found)} Meldungen")
    return found


def parse_yahoo_news(raw: dict) -> dict | None:
    title, url, stamp = raw.get("title"), raw.get("link"), number(raw.get("providerPublishTime"))
    if not title or not url or not stamp:
        return None
    title = " ".join(title.split())
    return {"title": title,
            "summary": "",  # Yahoo liefert keinen Anrisstext
            "source": raw.get("publisher") or "Yahoo Finance",
            "url": url,
            "published": datetime.fromtimestamp(stamp, timezone.utc),
            "lang": "de" if "//de." in url else "en",
            "category": "maerkte",
            "region": detect_region(title)}


def load_yahoo_news(symbol: str) -> list[dict]:
    response = YfData().get(YAHOO_NEWS_URL, params={
        "q": symbol, "newsCount": 10, "quotesCount": 0, "lang": "de-DE", "region": "DE"})
    response.raise_for_status()
    parsed = (parse_yahoo_news(raw) for raw in response.json().get("news") or [])
    return [item for item in parsed if item]


def url_key(url: str) -> str:
    """Adresse ohne Protokoll, Sprungmarke und Kampagnen-Parameter."""
    parts = urllib.parse.urlsplit(url)
    query = [(k, v) for k, v in urllib.parse.parse_qsl(parts.query)
             if not re.match(r"utm_|wt_|xtor|ref$|cid$", k)]
    return (parts.netloc.lower().removeprefix("www.") + parts.path.rstrip("/")
            + "?" + urllib.parse.urlencode(query))


def title_words(title: str) -> frozenset[str]:
    return frozenset(re.findall(r"\w+", title.lower())) - {"roundup", "schluss", "update"}


STORY_STOPWORDS = frozenset(
    "nicht einen einer eines einem haben werden wurde wegen nach über unter gegen jahr jahre jahren "
    "mehr neues neuen neuer neue diese dieser dieses wieder weiter sollen sollte könnte können sowie "
    "beim seine seiner ihre ihrer zwischen wird sind auch oder aber kommt macht will steigt roundup "
    "aktien schluss ausblick".split())


def story_words(title: str) -> frozenset[str]:
    """Inhaltswörter, grob auf den Stamm gekürzt (Angriffe, Angriffen: angrif)."""
    return frozenset(w[:6] for w in re.findall(r"\w{4,}", title.lower())
                     if w not in STORY_STOPWORDS and not w.isdigit())


# Finanzressorts mischen Ratgeber unter die Marktberichte (Steuern, Reisen, Immobilien).
# Ohne eines dieser Wörter in der Überschrift rutscht eine Meldung nach hinten.
MARKET_WORDS = re.compile(
    r"aktie|börse|\bdax\b|dow\b|nasdaq|s&p|nikkei|stoxx|ftse|wall street|anleihe|rendite|zins|gold"
    r"|silber|kupfer|ölpreis|rohstoff|bitcoin|dollar|devisen|\betf|kurs|fed\b|ezb|notenbank|anleger"
    r"|dividende|quartal|gewinn|übernahme|börsengang", re.IGNORECASE)


def group_stories(items: list[dict]) -> list[list[dict]]:
    """Fasst Meldungen zum selben Ereignis zusammen, auch aus verschiedenen Redaktionen.

    Verglichen werden die Überschriften, bei genügend Treffern auch mit Kurztext.
    Seltene Wörter zählen mehr als häufige.
    """
    def similarity(texts: list[str]):
        words = [story_words(text) for text in texts]
        frequency = Counter(word for group in words for word in group)
        weight = {w: math.log((len(items) + 1) / n) for w, n in frequency.items()}
        total = [sum(weight[w] for w in group) for group in words]

        def compare(a: int, b: int) -> tuple[int, float]:
            shared = words[a] & words[b]
            smaller = min(total[a], total[b])
            return len(shared), sum(weight[w] for w in shared) / smaller if smaller > 0 else 0
        return compare

    by_title = similarity([item["title"] for item in items])
    by_text = similarity([f"{item['title']} {item.get('summary') or ''}" for item in items])

    def same_event(a: int, b: int) -> bool:
        if title_words(items[a]["title"]) == title_words(items[b]["title"]):
            return True
        count, share = by_title(a, b)
        if count < 2:  # sonst verschmelzen etwa zwei Kriege mit ähnlichem Vokabular
            return False
        if share >= 0.42 or (count >= 3 and share >= 0.34):
            return True
        count, share = by_text(a, b)
        return count >= 4 and share >= 0.26

    parent = list(range(len(items)))

    def root(index: int) -> int:
        while parent[index] != index:
            index = parent[index]
        return index

    for a in range(len(items)):
        for b in range(a):
            if same_event(a, b):
                parent[root(a)] = root(b)

    groups: dict[int, list[dict]] = {}
    for index, item in enumerate(items):
        groups.setdefault(root(index), []).append(item)
    return list(groups.values())


def select_news(items: list[dict], now: datetime) -> list[dict]:
    """Wählt je Kategorie die wichtigsten Themen, jedes mit genau einer Meldung.

    Wichtig heißt: viele Redaktionen berichten und die Meldung ist frisch.
    """
    oldest, newest = now - timedelta(days=NEWS_MAX_AGE_DAYS), now + timedelta(minutes=15)
    by_url: dict[str, dict] = {}
    rank = NEWS_CATEGORIES.index
    for item in items:
        if (not item["url"].startswith(("https://", "http://"))
                or not oldest <= item["published"] <= newest
                or item["source"] in NEWS_BLOCKED_SOURCES):
            continue
        key = url_key(item["url"])
        # Derselbe Artikel in zwei Feeds: Die speziellere Kategorie gewinnt.
        if key not in by_url or rank(item["category"]) < rank(by_url[key]["category"]):
            by_url[key] = item

    stories = []
    for group in group_stories(list(by_url.values())):
        sources = {item["source"] for item in group}
        # Aktuellste Meldung, bevorzugt mit Kurztext und ohne Bezahlschranke.
        best = max(group, key=lambda i: (bool(i.get("summary")), i["source"] in FREE_SOURCES,
                                         i["published"]))
        votes = Counter(category for category, _ in {(i["category"], i["source"]) for i in group})
        category = max(votes, key=lambda c: (votes[c], c == best["category"]))
        age = (now - max(item["published"] for item in group)).total_seconds() / 3600
        score = (1 + 1.5 * (len(sources) - 1)) * 0.5 ** (max(age, 0) / NEWS_HALF_LIFE_HOURS)
        if category == "maerkte" and not MARKET_WORDS.search(best["title"]):
            score *= 0.1
        stories.append((score, {**best, "category": category,
                                "others": max(len(sources) - 1, best.get("others", 0)),
                                "published": iso(best["published"])}))

    result = []
    per_category, per_source = Counter(), Counter()
    for _, story in sorted(stories, key=lambda s: s[0], reverse=True):
        category, slot = story["category"], (story["category"], story["source"])
        if (per_category[category] >= NEWS_PER_CATEGORY[category]
                or per_source[slot] >= NEWS_MAX_PER_SOURCE):
            continue
        per_category[category] += 1
        per_source[slot] += 1
        result.append(story)
    return result


def previous_news(path: Path) -> list[dict]:
    """Meldungen des letzten Laufs, als Ersatz für ausgefallene Kategorien."""
    try:
        items = json.loads(path.read_text(encoding="utf-8"))["items"]
        return [{**item, "published": datetime.fromisoformat(item["published"])}
                for item in items if item.get("category") in NEWS_CATEGORIES]
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return []


def build_news(now: datetime) -> dict:
    with ThreadPoolExecutor(max_workers=6) as pool:
        items = [item for found in pool.map(load_feed, RSS_FEEDS) for item in found]
    for symbol in YAHOO_NEWS_SYMBOLS:
        try:
            found = retry(lambda: load_yahoo_news(symbol), attempts=2, wait=2)
            print(f"  Yahoo {symbol}: {len(found)} Meldungen")
            items += found
        except Exception as error:
            warn(f"Yahoo-Nachrichten zu {symbol} nicht abrufbar: {error!r}")
    if not items:
        raise RuntimeError("Keine einzige Nachrichtenquelle erreichbar")

    missing = set(NEWS_CATEGORIES) - {item["category"] for item in items}
    if missing:
        warn(f"Keine neuen Meldungen für {', '.join(sorted(missing))}, alter Stand bleibt")
        items += [i for i in previous_news(DATA_DIR / "news.json") if i["category"] in missing]

    selected = select_news(items, now)
    if not selected:
        raise RuntimeError("Keine aktuellen Nachrichten erhalten")
    for category in NEWS_CATEGORIES:
        print(f"  {category}: {sum(i['category'] == category for i in selected)} ausgewählt")
    return {"updated": iso(now), "items": selected}


# ---------------------------------------------------------------------------
# Ablauf
# ---------------------------------------------------------------------------

def main() -> int:
    now = utc_now()
    written = 0

    try:
        print("Wechselkurse")
        fx = load_fx()
        print("Screener")
        found: dict[bool, dict[str, list[dict]]] = {False: {}, True: {}}
        for etf, markets in ((False, MARKETS), (True, ETF_MARKETS)):
            for region in dict.fromkeys(r for m in markets.values() for r in m["regions"]):
                try:
                    found[etf][region] = screen_region(region, fx, etf)
                except Exception as error:
                    warn(f"Land {region} ({'ETFs' if etf else 'Aktien'}) nicht abrufbar: {error!r}")

        companies = CompanyLookup()
        for key in MARKETS:
            print(f"Markt {key}")
            try:
                payload = build_market(key, found[False], found[True], companies, now)
                write_json(DATA_DIR / f"{key}.json", payload, separators=(",", ":"))
                print(f"  {len(payload['stocks'])} Aktien und {len(payload['etfs'])} ETFs gespeichert")
                written += 1
            except Exception as error:
                warn(f"Markt {key} nicht aktualisiert, alter Stand bleibt: {error!r}")
        companies.save()
    except Exception as error:
        warn(f"Kursabruf abgebrochen: {error!r}")

    print("Nachrichten")
    try:
        news = build_news(now)
        write_json(DATA_DIR / "news.json", news, separators=(",", ":"))
        print(f"  {len(news['items'])} Meldungen gespeichert")
    except Exception as error:
        warn(f"Nachrichten nicht aktualisiert, alter Stand bleibt: {error!r}")

    if not written:
        print("::error::Kein einziger Markt konnte aktualisiert werden")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
