"""Erklärt in einem deutschen Satz, was in einem ETF steckt.

Yahoo liefert für die meisten Fonds keine Beschreibung. Grundlage sind deshalb der
Name und die Zusammensetzung. Passt keine Regel, entscheidet die größte Branche.
"""

import re


def _rules(*pairs):
    # Nur ab Wortanfang, sonst steckt in "Digital" plötzlich Italien.
    return [(re.compile(rf"(?<!\w)(?:{pattern})", re.IGNORECASE), text) for pattern, text in pairs]


# Rohstoffe, wenn der Fonds keine Aktien hält: "Folgt dem Preis von ..."
COMMODITIES = _rules(
    (r"brent", "Rohöl der Sorte Brent"), (r"natural gas", "Erdgas"), (r"gasoline", "Benzin"),
    (r"\b(oil|crude|wti)\b", "Rohöl"), (r"silver\b", "Silber"), (r"gold\b", "Gold"),
    (r"platinum", "Platin"), (r"palladium", "Palladium"), (r"copper", "Kupfer"),
    (r"uranium", "Uran"), (r"(?<!ex-)agricultur", "Agrarrohstoffen"),
    (r"bitcoin", "Bitcoin"), (r"ethereum|\bether\b", "Ethereum"), (r"solana", "Solana"),
    (r"commodit|gsci", "vielen Rohstoffen wie Öl, Gas und Metallen"))

# Aktienthemen: "Aktien von ..."
THEMES = _rules(
    (r"cyber ?security|digital security", "Firmen für IT-Sicherheit"),
    (r"cloud", "Firmen für Cloud-Software"),
    (r"semiconductor|\bchips?\b", "Chipherstellern"),
    (r"\bmemory\b", "Herstellern von Speicherchips und Datenspeichern"),
    (r"artificial intelligence|\bAI\b", "Firmen für künstliche Intelligenz"),
    (r"robot|automation", "Firmen für Robotik und Automatisierung"),
    (r"blockchain|crypto", "Firmen rund um Kryptowährungen"),
    (r"copper min", "Kupferförderern"), (r"gold min", "Goldförderern"),
    (r"silver min", "Silberförderern"), (r"uranium|nuclear", "Uran- und Atomkraftfirmen"),
    (r"rare earth|critical (metal|mineral)", "Förderern seltener Metalle"),
    (r"\bmining\b|miners|metals|basic resources|materials", "Bergbau- und Rohstofffirmen"),
    (r"electric vehicle|\bEV\b|batter", "Firmen für Elektroautos und Batterien"),
    (r"clean energy|renewable|solar|wind energy", "Firmen für erneuerbare Energien"),
    (r"oil|energy", "Öl-, Gas- und Energiefirmen"),
    (r"defen[cs]e|aerospace", "Rüstungs- und Luftfahrtfirmen"),
    (r"biotech", "Biotechnologiefirmen"), (r"health|pharma|medical", "Gesundheits- und Pharmafirmen"),
    (r"insurance", "Versicherern"), (r"bank", "Banken"), (r"financ", "Banken und Versicherern"),
    (r"real estate|reit\b|property", "Immobilienfirmen"), (r"utilit", "Strom-, Gas- und Wasserversorgern"),
    (r"wholesale", "Handelshäusern"), (r"retail", "Einzelhändlern"), (r"airline", "Fluggesellschaften"),
    (r"shipping", "Reedereien"), (r"auto(mobile|motive)?s?\b", "Autofirmen"),
    (r"telecom|communication", "Telekom- und Medienfirmen"),
    (r"(information )?technology|\btech\b|IT & services", "Technologiefirmen"),
    (r"small[- ]?cap", "kleinen Firmen"), (r"mid[- ]?cap", "mittelgroßen Firmen"))

REGIONS = _rules(
    (r"\bMDAX\b", "aus Deutschland (MDAX, mittelgroße Firmen)"), (r"\bSDAX\b", "aus Deutschland (SDAX, kleinere Firmen)"),
    (r"\bDAX\b", "aus Deutschland (DAX, die 40 größten Firmen)"), (r"german", "aus Deutschland"),
    (r"pacific ex[- ]?japan", "aus dem Pazifikraum ohne Japan"), (r"pacific", "aus dem Pazifikraum"),
    (r"asia ex[- ]?japan", "aus Asien ohne Japan"), (r"\basia", "aus Asien"),
    (r"emerging", "aus Schwellenländern"), (r"hang seng|hong ?kong", "aus Hongkong und China"),
    (r"china|\bCSI\b|\bSSE", "aus China"), (r"taiwan|taiex", "aus Taiwan"), (r"korea|kospi", "aus Südkorea"),
    (r"india|nifty", "aus Indien"), (r"japan|topix|nikkei|jpx", "aus Japan"),
    (r"euro stoxx 50", "aus dem Euroraum (die 50 größten Firmen)"), (r"europe|stoxx|\bEMU\b|euro ?zone", "aus Europa"),
    (r"switzerland|\bSMI\b", "aus der Schweiz"), (r"france|\bCAC", "aus Frankreich"),
    (r"ital|\bMIB\b", "aus Italien"), (r"spain|\bIBEX", "aus Spanien"), (r"\bUK\b|FTSE 1\d0|united kingdom", "aus Großbritannien"),
    (r"turk", "aus der Türkei"), (r"brazil", "aus Brasilien"), (r"latin america", "aus Lateinamerika"),
    (r"nasdaq[- ]?100", "aus den USA (Nasdaq 100)"), (r"S&P 500", "aus den USA (S&P 500, die 500 größten Firmen)"),
    (r"\bUSA?\b(?! ?dollar)|america", "aus den USA"),
    (r"\bworld\b|all[- ]?country|ACWI|global(?! x\b)", "aus aller Welt"))

SECTORS = {
    "technology": "Technologie", "financial_services": "Banken und Versicherungen",
    "healthcare": "Gesundheit", "industrials": "Industrie", "energy": "Energie",
    "consumer_cyclical": "Konsum", "consumer_defensive": "Alltagsgüter", "utilities": "Versorger",
    "basic_materials": "Rohstoffe", "realestate": "Immobilien", "communication_services": "Medien und Telekom",
}


def _find(rules, name: str) -> str | None:
    return next((text for pattern, text in rules if pattern.search(name)), None)


def describe_etf(name: str, stocks: float | None = None, bonds: float | None = None,
                 sectors: dict[str, float] | None = None) -> str | None:
    """`stocks` und `bonds` sind Anteile von 0 bis 1, None heißt unbekannt."""
    region = _find(REGIONS, name)
    if (bonds or 0) > 0.5 or re.search(r"\b(bonds?|treasur\w+|gilts?)\b", name, re.IGNORECASE):
        return f"Anleihen {region}" if region else "Anleihen: Kredite an Staaten oder Firmen"
    if re.search(r"money market|overnight", name, re.IGNORECASE):
        return "Geldmarkt: sehr kurzfristige, zinstragende Anlagen"

    companies = re.search(r"miner|mining|producer|equit|explor", name, re.IGNORECASE)
    if not companies and (stocks is not None and stocks < 0.5):
        commodity = _find(COMMODITIES, name)
        return f"Folgt dem Preis von {commodity}" if commodity else None

    theme = _find(THEMES, name)
    if not theme and not region:
        top = max((sectors or {"": 0}).items(), key=lambda item: item[1])
        if top[1] >= 0.6 and top[0] in SECTORS:
            return f"Aktien, vor allem aus dem Bereich {SECTORS[top[0]]}"
        return "Aktien aus vielen Branchen" if (stocks or 0) >= 0.5 else None
    text = " ".join(part for part in ("Aktien", f"von {theme}" if theme else None, region) if part)
    return text + (" mit hoher Dividende" if re.search(r"dividend", name, re.IGNORECASE) else "")
