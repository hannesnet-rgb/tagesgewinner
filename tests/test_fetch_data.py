import json
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import fetch_data as fd  # noqa: E402

NOW = datetime(2026, 12, 30, 16, 0, tzinfo=timezone.utc)  # Mittwoch
FX = {"EUR": 1.0, "GBP": 0.85, "USD": 1.1, "JPY": 170.0}


def raw(symbol="AAA.DE", change=5.0, **extra):
    return {"symbol": symbol, "longName": f"{symbol} AG", "exchange": "GER",
            "currency": "EUR", "regularMarketPrice": 105.0,
            "regularMarketChangePercent": change, "marketCap": 5e9,
            "averageDailyVolume3Month": 100_000, "regularMarketVolume": 120_000,
            "regularMarketTime": int(NOW.timestamp()),
            "exchangeTimezoneName": "Europe/Berlin", **extra}


def quote(**kwargs):
    return fd.parse_quote(raw(**kwargs), FX)


def test_pence_become_pounds():
    q = quote(symbol="X.L", currency="GBp", exchange="LSE", regularMarketPrice=850.0)
    assert q["currency"] == "GBP"
    assert q["price"] == 8.5
    assert q["price_eur"] == pytest.approx(10)


def test_local_currency_is_converted_before_filtering():
    # 100 Mrd. Yen sind nur rund 590 Mio. Euro.
    q = quote(symbol="1.T", currency="JPY", exchange="JPX",
              regularMarketPrice=5000.0, marketCap=100e9)
    assert not fd.passes_filter(q, fd.MARKETS["asien"])


@pytest.mark.parametrize("extra", [
    {"regularMarketPrice": 1.5}, {"marketCap": 100e6},
    {"averageDailyVolume3Month": 10}, {"change": -1.0},
    {"longName": "Sprott Physical Silver Trust"}])
def test_small_illiquid_and_falling_are_removed(extra):
    assert not fd.passes_filter(quote(**extra), fd.MARKETS["deutschland"])


def test_incomplete_quotes_are_ignored():
    for key in ("marketCap", "regularMarketPrice", "regularMarketTime", "currency"):
        assert quote(**{key: None}) is None


def test_only_latest_trading_day_per_exchange():
    yesterday = int((NOW - timedelta(days=1)).timestamp())
    quotes = [quote(symbol="A"), quote(symbol="B", regularMarketTime=yesterday),
              quote(symbol="C", exchange="LSE", regularMarketTime=yesterday)]
    assert [q["symbol"] for q in fd.only_latest_day(quotes, NOW)] == ["A", "C"]


def test_history_ends_with_current_price_and_rejects_bad_jumps():
    points = [[f"2026-12-{d}", 100.0] for d in (21, 22, 23, 28, 29)] + [["2026-12-30", 103.0]]
    assert fd.finish_history(quote(), points)[-1] == ["2026-12-30", 105.0]
    assert fd.finish_history(quote(change=90.0), points) is None
    assert fd.finish_history(quote(), points[-3:]) is None


def test_company_key_merges_share_classes():
    assert fd.company_key("Alphabet Inc. (Class A)") == fd.company_key("Alphabet Inc.")
    assert fd.company_key("Volvo AB (publ)") == fd.company_key("Volvo")


def rss(*entries):
    return ("<rss><channel>" + "".join(
        f"<item><title>{title}</title><link>{link}</link><pubDate>{date}</pubDate></item>"
        for title, link, date in entries) + "</channel></rss>").encode()


def news(title, url="https://a.example/1", category="politik", hours=1, source="A"):
    return {"title": title, "url": url, "category": category, "source": source,
            "published": NOW - timedelta(hours=hours), "lang": "de", "region": None}


def test_rss_old_undated_and_unsafe_entries_are_dropped():
    items = fd.parse_feed(rss(
        ("DAX &amp;amp; Co.", "https://a.example/1", "Wed, 30 Dec 2026 15:00:00 +0100"),
        ("Alt", "https://a.example/3", "Tue, 01 Dec 2026 14:00:00 +0100"),
        ("Skript", "javascript:alert(1)", "Wed, 30 Dec 2026 14:00:00 +0100"),
        ("Ohne Datum", "https://a.example/4", "")), "maerkte", "Test", None)
    result = fd.select_news(items, NOW)
    assert [(i["title"], i["published"], i["region"]) for i in result] == [
        ("DAX & Co.", "2026-12-30T14:00:00Z", "dach")]


def test_atom_and_rss1_are_understood():
    atom = b"""<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>A</title>
      <link rel="alternate" href="https://a.example/1"/><updated>2026-12-30T10:00:00Z</updated></entry></feed>"""
    rdf = b"""<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/"
      xmlns:dc="http://purl.org/dc/elements/1.1/"><item><title>B</title><link>https://a.example/2</link>
      <dc:date>2026-12-30T11:00:00+01:00</dc:date></item></rdf:RDF>"""
    for xml, url in ((atom, "https://a.example/1"), (rdf, "https://a.example/2")):
        [item] = fd.parse_feed(xml, "politik", "T", None)
        assert item["url"] == url
        assert item["published"] == datetime(2026, 12, 30, 10, tzinfo=timezone.utc)


def test_duplicates_by_url_and_by_similar_title():
    items = [
        news("Bundestag beschließt den neuen Haushalt für 2027", "https://a.example/1?utm_source=x"),
        news("Anderer Titel, gleiche Adresse", "https://www.a.example/1#top", hours=2),
        news("Bundestag beschließt neuen Haushalt für 2027", "https://b.example/9", source="B", hours=3),
        news("Bundestag streitet über die Rente", "https://b.example/10", source="B", hours=3)]
    assert [i["url"] for i in fd.select_news(items, NOW)] == [
        "https://a.example/1?utm_source=x", "https://b.example/10"]


def test_article_in_two_feeds_keeps_more_specific_category():
    items = [news("Ein Artikel", category="maerkte", hours=2), news("Ein Artikel", category="wirtschaft")]
    [item] = fd.select_news(items, NOW)
    assert item["category"] == "maerkte"


def test_limits_apply_per_category():
    items = [news(f"Thema{n}", f"https://a.example/{c}{n}", c, source=f"{c}{n % 5}")
             for c in fd.NEWS_CATEGORIES for n in range(60)]
    for number, item in enumerate(items):
        item["title"] += f" {number}"
    counts = [sum(i["category"] == c for i in fd.select_news(items, NOW)) for c in fd.NEWS_CATEGORIES]
    assert counts == [fd.NEWS_MAX_PER_CATEGORY] * 3


@pytest.mark.parametrize("title, region", [
    ("Trump droht China mit Zöllen", "usa"), ("China reagiert auf Trump", "asien"),
    ("EZB senkt den Leitzins", "europa"), ("Bundesrat stimmt zu", "dach"),
    ("US-Notenbank wartet ab", "usa"), ("Nikkei schließt fester", "asien"),
    ("Bulgarien: Die Börse hängt die Wall Street ab", "europa"), ("Wer zahlt uns das?", None), ("Euro fällt leicht", None)])
def test_region(title, region):
    assert fd.detect_region(title) == region


def test_broken_slow_and_missing_feeds_do_not_stop_the_others(monkeypatch, tmp_path):
    monkeypatch.setattr(fd, "DATA_DIR", tmp_path)
    good = rss(("Gute Meldung", "https://a.example/1", "Wed, 30 Dec 2026 15:00:00 +0100"))

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(404 if self.path == "/404" else 200)
            self.end_headers()
            try:
                if self.path == "/gut":
                    self.wfile.write(good)
                elif self.path == "/kaputt":
                    self.wfile.write(b"<html><p>Wartung")
                elif self.path == "/tropf":
                    for _ in range(40):
                        self.wfile.write(b" ")
                        time.sleep(0.05)
                elif self.path == "/stumm":
                    time.sleep(1)
            except OSError:
                pass

        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    monkeypatch.setenv("no_proxy", "127.0.0.1")
    monkeypatch.setattr(fd, "FEED_TIMEOUT", 0.3)
    monkeypatch.setattr(fd, "FEED_DEADLINE", 0.4)
    monkeypatch.setattr(fd, "YAHOO_NEWS_SYMBOLS", [])
    monkeypatch.setattr(fd, "retry", lambda func, **_: func())
    monkeypatch.setattr(fd, "RSS_FEEDS", [
        ("politik", "T", None, base + path) for path in ("/404", "/kaputt", "/tropf", "/stumm", "/gut")])
    started = time.monotonic()
    assert [i["title"] for i in fd.build_news(NOW)["items"]] == ["Gute Meldung"]
    assert time.monotonic() - started < 1.5
    server.shutdown()


@pytest.fixture
def yahoo(monkeypatch, tmp_path):
    """Ersetzt alle Netzzugriffe und lenkt die Ausgabe in einen Testordner."""
    days = pd.bdate_range(end="2026-12-30", periods=22)
    quotes = [raw("AAA.DE"), raw("BBB.DE", 8.0), raw("APC.DE", 9.0)]
    countries = {"AAA.DE": "Germany", "BBB.DE": "Germany", "APC.DE": "United States"}

    def screen(query, offset, size, sortField, sortAsc):
        text = json.dumps(query.to_dict())
        return {"quotes": quotes if '"GER"' in text and offset == 0 else []}

    def download(symbols, **_):
        frames = {}
        for symbol in symbols:
            closes = [100.0] * 21 + [105.0]
            frames[symbol] = pd.DataFrame({"Close": closes}, index=days)
        return pd.concat(frames, axis=1)

    class Ticker:
        def __init__(self, symbol):
            self.info = {"country": countries.get(symbol)}

    class Response:
        def raise_for_status(self):
            pass

        def json(self):
            return {"news": [{"title": "News", "publisher": "dpa-AFX",
                              "link": "https://de.finance.yahoo.com/1",
                              "providerPublishTime": int(NOW.timestamp()) - 3600}]}

    class YfData:
        def get(self, url, params):
            return Response()

    def no_rss(*_):
        raise OSError("offline")

    old = news("Alte Politikmeldung")
    (tmp_path / "news.json").write_text(json.dumps(
        {"items": [{**old, "published": fd.iso(old["published"])}]}))

    monkeypatch.setattr(fd.yf, "screen", screen)
    monkeypatch.setattr(fd.yf, "download", download)
    monkeypatch.setattr(fd.yf, "Ticker", Ticker)
    monkeypatch.setattr(fd, "YfData", YfData)
    monkeypatch.setattr(fd, "download", no_rss)
    monkeypatch.setattr(fd, "utc_now", lambda: NOW)
    monkeypatch.setattr(fd.time, "sleep", lambda _: None)
    monkeypatch.setattr(fd, "DATA_DIR", tmp_path)
    monkeypatch.setattr(fd, "CountryLookup",
                        lambda original=fd.CountryLookup: original(tmp_path / "cache.json"))
    return monkeypatch, tmp_path


def test_full_run(yahoo):
    _, folder = yahoo
    (folder / "asien.json").write_text("alt")
    assert fd.main() == 0
    data = json.loads((folder / "deutschland.json").read_text())
    assert [s["symbol"] for s in data["stocks"]] == ["BBB.DE", "AAA.DE"]  # ohne Apple
    assert len(data["stocks"][0]["history"]) == 22
    items = json.loads((folder / "news.json").read_text())["items"]
    # Alle RSS-Feeds offline: Yahoo liefert Märkte, Politik bleibt vom letzten Lauf.
    assert {(i["source"], i["category"]) for i in items} == {("dpa-AFX", "maerkte"), ("A", "politik")}
    assert (folder / "asien.json").read_text() == "alt"  # leerer Screener überschreibt nichts


def test_failure_keeps_old_files_and_reports_error(yahoo):
    patch, folder = yahoo
    (folder / "usa.json").write_text("alt")

    def broken(*_, **__):
        raise RuntimeError("429")

    patch.setattr(fd.yf, "screen", broken)
    assert fd.main() == 1
    assert (folder / "usa.json").read_text() == "alt"
