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
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import yfinance as yf
from yfinance.data import YfData

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "app" / "data"
COUNTRY_CACHE = ROOT / "scripts" / "country_cache.json"

# ---------------------------------------------------------------------------
# Einstellungen
# ---------------------------------------------------------------------------

TOP_N = 20              # Aktien je Markt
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

# Nur Hauptbörsen. Regionalbörsen und der US-Freiverkehr bleiben außen vor.
EXCHANGES = {
    "de": ["GER"], "gb": ["LSE"], "fr": ["PAR"], "nl": ["AMS"], "be": ["BRU"],
    "ch": ["EBS"], "it": ["MIL"], "es": ["MCE"], "se": ["STO"], "no": ["OSL"],
    "dk": ["CPH"], "fi": ["HEL"], "at": ["VIE"], "pt": ["LIS"], "ie": ["ISE"],
    "pl": ["WSE"], "us": ["NMS", "NYQ", "NGM", "NCM", "ASE"], "jp": ["JPX"],
    "hk": ["HKG"], "cn": ["SHH", "SHZ"], "kr": ["KSC", "KOE"],
    "tw": ["TAI", "TWO"], "in": ["NSI"], "sg": ["SES"],
}

EXCHANGE_NAMES = {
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

# London notiert in Pence.
MINOR_UNITS = {"GBp": ("GBP", 100), "GBX": ("GBP", 100)}

# Kuratierte Feeds: (Kategorie, Quelle, Region oder None, Adresse).
# Die Reihenfolge zählt: Steht ein Artikel in zwei Feeds, gilt die obere Kategorie.
# Die Region ist nur die Vorgabe, Ortsangaben in der Überschrift gehen vor.
RSS_FEEDS = [
    ("maerkte", "tagesschau", None, "https://www.tagesschau.de/wirtschaft/finanzen/index~rss2.xml"),
    ("maerkte", "FAZ", None, "https://www.faz.net/rss/aktuell/finanzen/"),
    ("maerkte", "Handelsblatt", None, "https://www.handelsblatt.com/contentexport/feed/finanzen"),
    ("maerkte", "finanzen.net", None, "https://www.finanzen.net/rss/news"),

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
NEWS_CATEGORIES = ("maerkte", "wirtschaft", "politik")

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
NEWS_MAX_PER_CATEGORY = 30
NEWS_MAX_PER_SOURCE = 10  # je Kategorie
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
    histories = load_histories([f"EUR{c}=X" for c in currencies], period="5d")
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


def parse_quote(raw: dict, fx: dict[str, float]) -> dict | None:
    """Übersetzt einen Screener-Treffer. None, wenn Pflichtangaben fehlen."""
    price = number(raw.get("regularMarketPrice"))
    change = number(raw.get("regularMarketChangePercent"))
    cap = number(raw.get("marketCap"))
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

    try:
        zone = ZoneInfo(raw.get("exchangeTimezoneName") or "UTC")
    except (KeyError, ValueError):
        zone = timezone.utc
    moment = datetime.fromtimestamp(stamp, timezone.utc)
    average_volume = number(raw.get("averageDailyVolume3Month")) or 0
    return {
        "symbol": symbol,
        "name": (raw.get("longName") or raw.get("shortName") or symbol).strip(),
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
            and not FUND_NAME.search(quote["name"])
            and quote["price_eur"] >= market["min_price"]
            and quote["cap_eur"] >= market["min_cap"]
            and quote["turnover_eur"] >= market["min_turnover"])


def screen_region(region: str, fx: dict[str, float]) -> list[dict]:
    """Alle Gewinner eines Landes, die den lockersten Filter bestehen könnten."""
    limits = [m for m in MARKETS.values() if region in m["regions"]]
    strictest = max(limits, key=lambda m: m["min_cap"])
    exchanges = EXCHANGES[region]
    conditions = [
        yf.EquityQuery("eq", ["region", region]),
        yf.EquityQuery("is-in", ["exchange", *exchanges]),
        yf.EquityQuery("gt", ["percentchange", 0]),
        # Grobe Vorauswahl. Je nach Börse rechnet Yahoo in Landeswährung, deshalb
        # bewusst niedrig. Die genaue Prüfung in Euro folgt in passes_filter().
        yf.EquityQuery("gt", ["intradaymarketcap",
                              int(min(m["min_cap"] for m in limits) * 0.8)]),
    ]
    query = yf.EquityQuery("and", conditions)

    quotes: list[dict] = []
    for page in range(MAX_PAGES):
        response = retry(lambda: yf.screen(
            query, offset=page * PAGE_SIZE, size=PAGE_SIZE,
            sortField="percentchange", sortAsc=False))
        batch = response.get("quotes") or []
        for raw in batch:
            quote = parse_quote(raw, fx)
            if quote and quote["exchange"] in exchanges:
                quotes.append(quote)
        good = sum(passes_filter(q, strictest) for q in quotes)
        if len(batch) < PAGE_SIZE or good >= TOP_N * 3:
            break
        time.sleep(0.5)
    print(f"  {region}: {len(quotes)} Treffer")
    return quotes


def only_latest_day(quotes: list[dict], now: datetime) -> list[dict]:
    """Behält je Börse nur Kurse vom jüngsten Handelstag."""
    newest: dict[str, str] = {}
    for quote in quotes:
        newest[quote["exchange"]] = max(newest.get(quote["exchange"], ""), quote["day"])
    oldest = (now - timedelta(days=MAX_QUOTE_AGE_DAYS)).date().isoformat()
    return [q for q in quotes
            if q["day"] == newest[q["exchange"]] and q["day"] >= oldest]


class CountryLookup:
    """Firmensitz je Symbol. Der Zwischenspeicher im Repo spart Anfragen."""

    def __init__(self, path: Path = COUNTRY_CACHE):
        self.path = path
        self.failures = 0
        try:
            self.cache = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self.cache = {}

    def get(self, symbol: str) -> str | None:
        if symbol not in self.cache:
            try:
                info = retry(lambda: yf.Ticker(symbol).info, attempts=2, wait=2)
                country = (info or {}).get("country")
            except Exception as error:
                print(f"  Firmensitz von {symbol} nicht abrufbar: {error!r}")
                country = None
            if not country:
                self.failures += 1
                return None
            self.cache[symbol] = country
        return self.cache[symbol]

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


def build_market(key: str, by_region: dict[str, list[dict]],
                 countries: CountryLookup, now: datetime) -> dict:
    market = MARKETS[key]
    quotes = [q for r in market["regions"] for q in by_region.get(r, [])]
    if not quotes:
        raise RuntimeError("Screener lieferte keine Kurse")

    candidates = [q for q in only_latest_day(quotes, now) if passes_filter(q, market)]
    candidates.sort(key=lambda q: (-q["change"], -q["turnover_eur"]))

    homes = HOME_COUNTRIES.get(key)
    failures_before = countries.failures
    picked: dict[str, dict] = {}
    for quote in candidates:
        if len(picked) >= TOP_N + 10:  # Reserve für verworfene Kursverläufe
            break
        if homes and not (key == "deutschland" and quote["symbol"] in GERMAN_EXCEPTIONS):
            if countries.get(quote["symbol"]) not in homes:
                continue
        name = company_key(quote["name"])
        # Bei Doppelnotierung zählt die Börse mit dem höheren Umsatz.
        if name not in picked or quote["turnover_eur"] > picked[name]["turnover_eur"]:
            picked[name] = quote
    if candidates and not picked and countries.failures > failures_before:
        raise RuntimeError("Firmensitze nicht abrufbar")

    chosen = sorted(picked.values(), key=lambda q: -q["change"])
    histories = load_histories([q["symbol"] for q in chosen])
    if chosen and not histories:
        raise RuntimeError("Keine Kursverläufe erhalten")

    stocks = []
    for quote in chosen:
        history = finish_history(quote, histories.get(quote["symbol"]))
        if history is None:
            continue
        stocks.append({
            "symbol": quote["symbol"],
            "name": quote["name"],
            "exchange": EXCHANGE_NAMES.get(quote["exchange"], quote["exchange"]),
            "currency": quote["currency"],
            "price": rounded(quote["price"]),
            "change": round(quote["change"], 2),
            "marketCapEur": round(quote["cap_eur"]),
            "volume": round(quote["volume"]) if quote["volume"] else None,
            "quoteTime": iso(quote["time"]),
            "history": [[day, rounded(close)] for day, close in history],
        })
        if len(stocks) == TOP_N:
            break
    if chosen and not stocks:
        raise RuntimeError("Kein Kursverlauf passte zu den gemeldeten Kursen")

    return {
        "market": key,
        "updated": iso(now),
        "filter": {"minPriceEur": market["min_price"],
                   "minMarketCapEur": market["min_cap"],
                   "minTurnoverEur": market["min_turnover"]},
        "stocks": stocks,
    }


# ---------------------------------------------------------------------------
# Nachrichten
# ---------------------------------------------------------------------------

def detect_region(title: str, default: str | None = None) -> str | None:
    hits = [(match.start(), key) for key, pattern in REGION_PATTERNS.items()
            if (match := pattern.search(title))]
    return min(hits)[1] if hits else default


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
            items.append({"title": title, "source": source, "url": fields["link"],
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


def same_story(a: frozenset[str], b: frozenset[str]) -> bool:
    """Gleiche Agenturmeldung, auch wenn eine Redaktion die Überschrift leicht ändert."""
    shorter = min(len(a), len(b))
    return a == b or (shorter >= 5 and len(a & b) / shorter >= 0.8)


def select_news(items: list[dict], now: datetime) -> list[dict]:
    """Sortiert, entfernt Dubletten und begrenzt je Kategorie und Quelle.

    Bei gleichem Zeitpunkt gewinnt der frühere Eintrag der Liste, damit ein Artikel
    aus zwei Feeds derselben Redaktion die Kategorie des oberen Feeds behält.
    """
    oldest, newest = now - timedelta(days=NEWS_MAX_AGE_DAYS), now + timedelta(minutes=15)
    best_category: dict[str, str] = {}
    for item in items:
        key, rank = url_key(item["url"]), NEWS_CATEGORIES.index
        if key not in best_category or rank(item["category"]) < rank(best_category[key]):
            best_category[key] = item["category"]

    urls: set[str] = set()
    kept: list[tuple[datetime, frozenset[str]]] = []
    per_category: dict[str, int] = {}
    per_source: dict[tuple, int] = {}
    result = []
    for item in sorted(items, key=lambda i: i["published"], reverse=True):
        key = url_key(item["url"])
        category = best_category[key]
        slot = (category, item["source"])
        if (not item["url"].startswith(("https://", "http://"))
                or not oldest <= item["published"] <= newest
                or item["source"] in NEWS_BLOCKED_SOURCES
                or key in urls
                or per_category.get(category, 0) >= NEWS_MAX_PER_CATEGORY
                or per_source.get(slot, 0) >= NEWS_MAX_PER_SOURCE):
            continue
        words = title_words(item["title"])
        if any(moment - item["published"] < timedelta(hours=24) and same_story(words, other)
               for moment, other in kept):
            continue
        urls.add(key)
        kept.append((item["published"], words))
        per_category[category] = per_category.get(category, 0) + 1
        per_source[slot] = per_source.get(slot, 0) + 1
        result.append({**item, "category": category, "published": iso(item["published"])})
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
        by_region = {}
        print("Screener")
        for region in EXCHANGES:
            try:
                by_region[region] = screen_region(region, fx)
            except Exception as error:
                warn(f"Land {region} nicht abrufbar: {error!r}")

        countries = CountryLookup()
        for key in MARKETS:
            print(f"Markt {key}")
            try:
                payload = build_market(key, by_region, countries, now)
                write_json(DATA_DIR / f"{key}.json", payload, separators=(",", ":"))
                print(f"  {len(payload['stocks'])} Aktien gespeichert")
                written += 1
            except Exception as error:
                warn(f"Markt {key} nicht aktualisiert, alter Stand bleibt: {error!r}")
        countries.save()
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
