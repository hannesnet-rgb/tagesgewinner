import json
import sys
import threading
import time
from collections import Counter
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import fetch_data as fd  # noqa: E402
import shorten  # noqa: E402
import translate  # noqa: E402
from industries import INDUSTRIES  # noqa: E402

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
            "published": NOW - timedelta(hours=hours), "lang": "de", "region": None, "summary": ""}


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


def test_same_event_from_several_sources_becomes_one_story():
    items = [
        news("Angriffe im Gazastreifen: Mindestens 18 Tote durch israelische Angriffe", "https://z.example/1",
             source="ZEIT", hours=1),
        {**news("Gazastreifen: Offenbar mindestens 15 Tote bei israelischen Angriffen", "https://t.example/1",
                source="tagesschau", hours=2), "summary": "Kurztext."},
        news("Bundestag streitet über die Rente", "https://t.example/2", source="tagesschau", hours=1)]
    first, second = fd.select_news(items, NOW)
    assert (first["source"], first["others"]) == ("tagesschau", 1)  # mehr Quellen, also zuerst
    assert second["title"] == "Bundestag streitet über die Rente"


def test_summaries_reveal_the_same_event():
    a = {**news("Tabak-Kaufverbot für jüngere Jahrgänge in Großbritannien", "https://t.example/1", source="T"),
         "summary": "Ein Gesetz ist in Kraft getreten, mit dem eine rauchfreie Gesellschaft entstehen soll."}
    b = {**news('Für "rauchfreie Generation": Großbritannien führt neues Tabak-Verkaufsverbot ein',
                "https://n.example/1", "wirtschaft", source="N"),
         "summary": "Wer jünger als 18 ist, darf nie Zigaretten kaufen. Das Verbot tritt jetzt in Kraft."}
    c = {**news("Kiew meldet sechs Tote bei Angriffen", "https://t.example/2", source="T"),
         "summary": "Trotz Waffenruhe gab es neue Angriffe."}
    d = {**news("Gazastreifen: Mindestens 15 Tote", "https://z.example/2", source="Z"),
         "summary": "Trotz Waffenruhe gibt es dort immer wieder Angriffe."}
    assert len(fd.select_news([a, b, c, d], NOW)) == 3


def test_same_address_counts_once_with_more_specific_category():
    items = [news("Ein Artikel", "https://a.example/1?utm_source=x", "wirtschaft"),
             news("Anderer Titel", "https://www.a.example/1#top", "maerkte", hours=2)]
    [item] = fd.select_news(items, NOW)
    assert (item["category"], item["others"]) == ("maerkte", 0)


def test_market_reports_rank_above_consumer_advice():
    items = [news("Skipass kaufen lohnt sich früh", "https://a.example/1", "maerkte"),
             news("Dax startet fester in die Woche", "https://a.example/2", "maerkte", hours=20)]
    assert fd.select_news(items, NOW)[0]["title"].startswith("Dax")


def test_limits_apply_per_category():
    items = [news(f"{chr(97 + n)}{c[0]}wort {c[0]}{chr(97 + n)}thema", f"https://a.example/{c}{n}", c, source=f"{c}{n % 5}")
             for c in fd.NEWS_CATEGORIES for n in range(25)]
    counts = Counter(i["category"] for i in fd.select_news(items, NOW))
    assert counts == fd.NEWS_PER_CATEGORY


@pytest.mark.parametrize("text, expected", [
    ("<p>Erster Satz.</p> <img src='x'/>Zweiter &amp; letzter Satz.", "Erster Satz. Zweiter & letzter Satz."),
    ("Ab dem 1. Januar gilt z. B. ein Limit von 3 Mio. Euro. Von Max Muster.",
     "Ab dem 1. Januar gilt z. B. ein Limit von 3 Mio. Euro."),
    ("Der Titel", ""), ("", ""),
    ("Kurz. " + "Lang " * 60 + "Ende.", "Kurz.")])
def test_summary(text, expected):
    assert fd.shorten(text, "Der Titel") == expected


def test_endless_sentence_is_cut_at_a_word():
    result = fd.shorten("Wort " * 100, "Titel")
    assert len(result) <= fd.SUMMARY_MAX + 2 and result.endswith("Wort …")


@pytest.mark.parametrize("name, ordinary", [
    ("iShares Digital Security UCITS ETF USD Acc", True), ("Vanguard Short-Term Bond ETF", True),
    ("Global X Copper Miners UCITS ETF", True), ("ProShares Ultra Silver", False),
    ("ProShares UltraShort QQQ", False), ("WisdomTree WTI Crude Oil 3x Daily Short ETN", False),
    ("Fubon NASDAQ-100 -1X Inverse Index ETF", False), ("WisdomTree Physical Bitcoin", False)])
def test_leveraged_and_special_products_are_no_ordinary_etfs(name, ordinary):
    q = fd.parse_quote({**raw(), "longName": name, "netAssets": 5e9}, FX, etf=True)
    assert fd.passes_filter(q, fd.ETF_MARKETS["deutschland"]) is ordinary


def test_every_yahoo_industry_has_a_german_sentence():
    from yfinance import const
    known = {industry for group in const.SECTOR_INDUSTY_MAPPING.values() for industry in group}
    assert {fd.describe_industry(i) for i in known} <= set(INDUSTRIES.values())
    assert fd.describe_industry("Software - Application") == INDUSTRIES["Software—Application"]


@pytest.mark.parametrize("industry, english, expected", [
    ("Computer Hardware", "Agility Robotics, Inc. manufactures humanoid robots.", "Baut Roboter"),
    ("Software - Infrastructure", "X Co., Ltd. offers network security.", "IT-Sicherheit: schützt Netze und Daten"),
    ("Computer Hardware", "X makes servers. It also sells robots.", "Computertechnik"),  # nur erster Satz
    ("Banks - Regional", "The bank offers payments.", "Bank")])
def test_keywords_sharpen_broad_industries(industry, english, expected):
    assert fd.describe_industry(industry, english) == expected


@pytest.mark.parametrize("name, pages, expected", [
    # Die Stadt steht in der Suche vorn, gemeint ist die Firma.
    ("Antofagasta plc", [("Antofagasta", "Antofagasta ist eine Hafenstadt in Chile."),
                         ("Antofagasta plc", "Antofagasta plc (LSE: ANTO) ist ein Bergbauunternehmen.")],
     "Antofagasta plc ist ein Bergbauunternehmen."),
    ("SAP SE", [("SAP", "SAP SE ist ein Softwarekonzern. Sitz ist Walldorf.")],
     "SAP SE ist ein Softwarekonzern. Sitz ist Walldorf."),
    ("Bullish", [("Bulle", "Ein Bulle ist ein Rind.")], None),
    ("Hengbo Holdings Co.,Ltd.", [("Heng", "Heng ist ein Unternehmen.")], None)])
def test_wikipedia_only_for_the_right_company(monkeypatch, name, pages, expected):
    answer = {"query": {"pages": {str(n): {"index": n, "title": title, "extract": text,
                                           "fullurl": "https://de.wikipedia.org/wiki/X"}
                                  for n, (title, text) in enumerate(pages)}}}
    monkeypatch.setattr(fd, "download", lambda url: json.dumps(answer).encode())
    result = fd.wikipedia_about(name)
    assert (result["about"] if result else None) == expected


def test_wikipedia_stops_after_the_first_refusal(monkeypatch, tmp_path):
    calls = []

    def refused(name):
        calls.append(name)
        raise OSError("429")

    monkeypatch.setattr(fd, "wikipedia_about", refused)
    monkeypatch.setattr(fd.time, "sleep", lambda _: None)
    companies = fd.CompanyLookup(tmp_path / "cache.json")
    companies.cache = {s: {"country": "Germany", "industry": "Gold", "english": "Text."} for s in "AB"}
    assert [companies.profile(s, s)["about"] for s in "AB"] == ["Text.", "Text."]
    assert calls == ["A"]
    assert "wikipedia" not in companies.cache["A"]  # nächster Lauf versucht es wieder


@pytest.mark.parametrize("name, stocks, expected", [
    ("WisdomTree Cybersecurity UCITS ETF USD Acc", 0.99, "Aktien von Firmen für IT-Sicherheit"),
    ("Global X Copper Miners UCITS ETF", 1, "Aktien von Kupferförderern"),
    ("Global X Copper Miners ETF", None, "Aktien von Kupferförderern"),
    ("iShares Silver Trust", 0, "Folgt dem Preis von Silber"),
    ("iShares MSCI China UCITS ETF USD Acc", 1, "Aktien aus China"),
    ("iShares MSCI Japan High Dividend ETF", 0.98, "Aktien aus Japan mit hoher Dividende"),
    ("Amundi Bloomberg Equal-weight Commodity ex-Agriculture UCITS ETF", 0,
     "Folgt dem Preis von vielen Rohstoffen wie Öl, Gas und Metallen"),
    ("NEXT FUNDS Japan Bond NOMURA-BPI", 0, "Anleihen aus Japan"),
    ("Invesco MDAX UCITS ETF Acc", 1, "Aktien aus Deutschland (MDAX, mittelgroße Firmen)"),
    ("iShares Digital Security UCITS ETF USD Acc", 1, "Aktien von Firmen für IT-Sicherheit"),
    ("Goldman Sachs Commodity Strategy ETF", 0, "Folgt dem Preis von vielen Rohstoffen wie Öl, Gas und Metallen"),
    ("Rätselhafter Fonds", None, None)])
def test_etf_description(name, stocks, expected):
    assert fd.describe_etf(name, stocks) == expected


@pytest.mark.parametrize("text, good", [
    ("Stellt Stecker für Handys her.", True), ("Herstellt Stecker für Handys.", False),
    ("The company makes connectors.", False), ("", False), (None, False), ("x" * 300, False)])
def test_acceptable_short_text(text, good):
    assert shorten.acceptable(text) is good


def test_missing_exchange_rate_is_loaded_again(monkeypatch):
    calls = []

    def histories(symbols, period):
        calls.append(symbols)
        return {s: [["2027-01-01", 8.0]] for s in symbols if len(calls) > 1 or s != "EURCNY=X"}
    monkeypatch.setattr(fd, "load_histories", histories)
    monkeypatch.setattr(fd.time, "sleep", lambda seconds: None)
    assert fd.load_fx()["CNY"] == 8.0
    assert calls[1:] == [["EURCNY=X"]]


def test_fix_german():
    assert (shorten.fix_german("Herstellt Grundstoffe für Batterien. Diese stecken in Autos.")
            == "Stellt Grundstoffe für Batterien her. Diese stecken in Autos.")
    assert shorten.fix_german("Baut Roboter.") == "Baut Roboter."


def test_shortening_keeps_source_and_rejects_bad_answers(monkeypatch, tmp_path):
    stocks = [{"symbol": s, "name": s, "about": "lang"} for s in "ABC"]
    (tmp_path / "usa.json").write_text(json.dumps({"stocks": stocks}))
    wiki = {"about": "Lang.", "aboutSource": "Wikipedia", "aboutUrl": "https://de.wikipedia.org/wiki/A", "aboutLang": "de"}
    base = {"industry": "Gold", "country": "China"}
    (tmp_path / "cache.json").write_text(json.dumps({
        "A": {**base, "wikipedia": wiki}, "B": {**base, "wikipedia": None, "english": "Makes things."}, "C": base}))
    for module in (shorten, translate):
        monkeypatch.setattr(module, "DATA_DIR", tmp_path)
    monkeypatch.setattr(shorten, "COMPANY_CACHE", tmp_path / "cache.json")
    monkeypatch.setattr(shorten, "ask", lambda text: "Baut Roboter für Lagerhallen." if text == "Lang." else "x" * 500)
    monkeypatch.setattr(sys, "argv", ["shorten.py"])
    assert shorten.main() == 0
    a, b, c = json.loads((tmp_path / "usa.json").read_text())["stocks"]
    assert a["about"] == "Baut Roboter für Lagerhallen." and a["aboutUrl"] == wiki["aboutUrl"]
    assert a["aboutSource"] == "Wikipedia, mit KI gekürzt"
    assert b["about"] == c["about"] == "lang"
    assert fd.CompanyLookup(tmp_path / "cache.json").profile("A", "A")["about"] == a["about"]


def test_translation_updates_app_and_cache(monkeypatch, tmp_path):
    stock = {"symbol": "A", "name": "A Inc.", "about": "A Inc., together with its subsidiaries, makes robots. It sells them.",
             "aboutLang": "en", "aboutSource": "Yahoo Finance"}
    (tmp_path / "usa.json").write_text(json.dumps({"stocks": [stock, {**stock, "symbol": "B", "about": "Loop here."},
                                                              {"symbol": "C", "about": "x", "aboutLang": "de"}]}))
    (tmp_path / "cache.json").write_text('{"A": {"industry": "Gold", "country": "China", "wikipedia": null}}')
    monkeypatch.setattr(translate, "DATA_DIR", tmp_path)
    monkeypatch.setattr(translate, "COMPANY_CACHE", tmp_path / "cache.json")
    monkeypatch.setattr(sys, "argv", ["translate.py"])
    words = {"The company makes robots.": "Das Unternehmen baut Roboter.", "The company sells them.": "Das Unternehmen verkauft sie.",
             "Loop here.": "ja ja ja ja ja ja"}
    monkeypatch.setattr(translate, "load_model", lambda: lambda sentences: [words[s] for s in sentences])
    assert translate.main() == 0
    a, b, _ = json.loads((tmp_path / "usa.json").read_text())["stocks"]
    assert (a["about"], a["aboutLang"]) == ("Das Unternehmen baut Roboter. Das Unternehmen verkauft sie.", "de")
    assert b["aboutLang"] == "en"  # Endlosschleife erkannt
    companies = fd.CompanyLookup(tmp_path / "cache.json")
    assert companies.profile("A", "A")["about"] == a["about"]  # nächster Lauf nutzt den Speicher


def test_etf_wrapper_name_and_us_duplicates_in_london():
    assert fd.etf_name("Multi Units Luxembourg - Amundi STOXX Europe 600") == "Amundi STOXX Europe 600"
    assert fd.etf_name("WisdomTree Cloud UCITS ETF - USD Acc") == "WisdomTree Cloud UCITS ETF - USD Acc"
    us_fund = raw("0JKC.L", exchange="LSE", netAssets=5e9)
    assert fd.parse_quote(us_fund, FX, etf=True) is None


def test_etf_share_classes_are_merged():
    assert fd.etf_key("iShares Digital Security UCITS ETF USD Acc") == \
        fd.etf_key("iShares Digital Security UCITS ETF USD Dist")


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
        if "fundnetassets" in text:
            etf = {**raw("ETF.DE", 4.0), "longName": "Welt UCITS ETF", "netAssets": 2e9, "marketCap": None}
            return {"quotes": [etf] if '"GER"' in text else []}
        return {"quotes": quotes if '"GER"' in text and offset == 0 else []}

    def download(symbols, **_):
        frames = {}
        for symbol in symbols:
            closes = [100.0] * 21 + [105.0]
            frames[symbol] = pd.DataFrame({"Close": closes}, index=days)
        return pd.concat(frames, axis=1)

    class Ticker:
        def __init__(self, symbol):
            self.info = {"country": countries.get(symbol), "industry": "Medical Devices",
                         "longBusinessSummary": "It makes devices."}

    class Response:
        def raise_for_status(self):
            pass

        def json(self):
            return {"quoteSummary": {"result": [{"topHoldings": {
                        "stockPosition": 0.99, "bondPosition": 0, "sectorWeightings": [{"technology": 0.3}],
                        "holdings": [{"holdingName": "Okta Inc Class A", "holdingPercent": 0.037}]}}]},
                    "news": [{"title": "News", "publisher": "dpa-AFX",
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
    monkeypatch.setattr(fd, "CompanyLookup",
                        lambda original=fd.CompanyLookup: original(tmp_path / "cache.json"))
    return monkeypatch, tmp_path


def test_full_run(yahoo):
    _, folder = yahoo
    (folder / "asien.json").write_text("alt")
    assert fd.main() == 0
    data = json.loads((folder / "deutschland.json").read_text())
    assert [s["symbol"] for s in data["stocks"]] == ["BBB.DE", "AAA.DE"]  # ohne Apple
    assert len(data["stocks"][0]["history"]) == 22
    assert [s["symbol"] for s in data["etfs"]] == ["ETF.DE"]
    stock = data["stocks"][0]  # Wikipedia ist offline, also englischer Text
    assert (stock["business"], stock["country"]) == ("Stellt Medizingeräte her", "Deutschland")
    assert (stock["about"], stock["aboutLang"]) == ("It makes devices.", "en")
    assert data["etfs"][0]["business"] == "Aktien aus vielen Branchen"
    assert data["etfs"][0]["holdings"] == [["Okta Inc", 3.7]]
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
