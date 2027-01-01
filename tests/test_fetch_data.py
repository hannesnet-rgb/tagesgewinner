import json
import sys
from datetime import datetime, timedelta, timezone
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


def test_rss_and_news_selection():
    xml = """<rss><channel>
      <item><title>DAX &amp; Co.</title><link>https://a.example/1</link>
        <pubDate>Wed, 30 Dec 2026 15:00:00 +0100</pubDate></item>
      <item><title>DAX &amp; Co.</title><link>https://a.example/2</link>
        <pubDate>Wed, 30 Dec 2026 14:00:00 +0100</pubDate></item>
      <item><title>Alt</title><link>https://a.example/3</link>
        <pubDate>Tue, 01 Dec 2026 14:00:00 +0100</pubDate></item>
      <item><title>Skript</title><link>javascript:alert(1)</link>
        <pubDate>Wed, 30 Dec 2026 14:00:00 +0100</pubDate></item>
      <item><title>Ohne Datum</title><link>https://a.example/4</link></item>
    </channel></rss>""".encode()
    items = fd.select_news(fd.parse_rss(xml, "Test"), NOW)
    assert [(i["title"], i["published"]) for i in items] == [("DAX & Co.", "2026-12-30T14:00:00Z")]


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

    monkeypatch.setattr(fd.yf, "screen", screen)
    monkeypatch.setattr(fd.yf, "download", download)
    monkeypatch.setattr(fd.yf, "Ticker", Ticker)
    monkeypatch.setattr(fd, "YfData", YfData)
    monkeypatch.setattr(fd, "load_rss", no_rss)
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
    assert json.loads((folder / "news.json").read_text())["items"][0]["source"] == "dpa-AFX"
    assert (folder / "asien.json").read_text() == "alt"  # leerer Screener überschreibt nichts


def test_failure_keeps_old_files_and_reports_error(yahoo):
    patch, folder = yahoo
    (folder / "usa.json").write_text("alt")

    def broken(*_, **__):
        raise RuntimeError("429")

    patch.setattr(fd.yf, "screen", broken)
    assert fd.main() == 1
    assert (folder / "usa.json").read_text() == "alt"
