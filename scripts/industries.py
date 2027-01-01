"""Yahoo-Branchen und Länder in einfachem Deutsch. Ein Satz je Branche, für die Karten."""

import re

INDUSTRIES = {
    # Rohstoffe und Grundstoffe
    "Agricultural Inputs": "Stellt Dünger und Pflanzenschutz her",
    "Aluminum": "Produziert Aluminium",
    "Building Materials": "Stellt Baustoffe wie Zement her",
    "Chemicals": "Chemiekonzern",
    "Coking Coal": "Fördert Kohle für die Stahlproduktion",
    "Copper": "Fördert Kupfer",
    "Gold": "Fördert Gold",
    "Lumber & Wood Production": "Produziert Holz",
    "Other Industrial Metals & Mining": "Bergbau: fördert Industriemetalle",
    "Other Precious Metals & Mining": "Bergbau: fördert Edelmetalle",
    "Paper & Paper Products": "Stellt Papier her",
    "Silver": "Fördert Silber",
    "Specialty Chemicals": "Stellt Spezialchemikalien her",
    "Steel": "Produziert Stahl",
    # Medien und Kommunikation
    "Advertising Agencies": "Werbung und Marketing",
    "Broadcasting": "Betreibt Fernseh- und Radiosender",
    "Electronic Gaming & Multimedia": "Entwickelt Videospiele",
    "Entertainment": "Unterhaltung: Filme, Serien oder Musik",
    "Internet Content & Information": "Betreibt Internetplattformen",
    "Publishing": "Verlag",
    "Telecom Services": "Telefon- und Internetanbieter",
    # Konsum
    "Apparel Manufacturing": "Stellt Kleidung her",
    "Apparel Retail": "Verkauft Kleidung",
    "Auto & Truck Dealerships": "Verkauft Autos",
    "Auto Manufacturers": "Baut Autos",
    "Auto Parts": "Zulieferer für die Autoindustrie",
    "Department Stores": "Betreibt Kaufhäuser",
    "Footwear & Accessories": "Stellt Schuhe und Accessoires her",
    "Furnishings, Fixtures & Appliances": "Stellt Möbel und Haushaltsgeräte her",
    "Gambling": "Glücksspiel und Sportwetten",
    "Home Improvement Retail": "Betreibt Baumärkte",
    "Internet Retail": "Onlinehändler",
    "Leisure": "Freizeit- und Sportartikel",
    "Lodging": "Betreibt Hotels",
    "Luxury Goods": "Verkauft Luxusgüter",
    "Packaging & Containers": "Stellt Verpackungen her",
    "Personal Services": "Dienstleistungen für Privatkunden",
    "Recreational Vehicles": "Baut Wohnmobile, Boote oder Motorräder",
    "Residential Construction": "Baut Wohnhäuser",
    "Resorts & Casinos": "Betreibt Ferienanlagen und Casinos",
    "Restaurants": "Betreibt Restaurants",
    "Specialty Retail": "Fachhändler",
    "Textile Manufacturing": "Stellt Textilien her",
    "Travel Services": "Reiseanbieter",
    "Beverages—Brewers": "Braut Bier",
    "Beverages—Non-Alcoholic": "Stellt alkoholfreie Getränke her",
    "Beverages—Wineries & Distilleries": "Stellt Wein und Spirituosen her",
    "Confectioners": "Stellt Süßwaren her",
    "Discount Stores": "Betreibt Discountmärkte",
    "Education & Training Services": "Bildung und Weiterbildung",
    "Farm Products": "Erzeugt Agrarprodukte",
    "Food Distribution": "Großhändler für Lebensmittel",
    "Grocery Stores": "Betreibt Supermärkte",
    "Household & Personal Products": "Stellt Haushalts- und Pflegeprodukte her",
    "Packaged Foods": "Stellt Lebensmittel her",
    "Tobacco": "Stellt Tabakwaren her",
    # Energie
    "Oil & Gas Drilling": "Bohrt nach Öl und Gas",
    "Oil & Gas E&P": "Fördert Öl und Gas",
    "Oil & Gas Equipment & Services": "Technik und Dienste für die Öl- und Gasförderung",
    "Oil & Gas Integrated": "Ölkonzern: von der Förderung bis zur Tankstelle",
    "Oil & Gas Midstream": "Transportiert und lagert Öl und Gas",
    "Oil & Gas Refining & Marketing": "Verarbeitet Rohöl zu Benzin und Diesel",
    "Thermal Coal": "Fördert Kohle für Kraftwerke",
    "Uranium": "Fördert Uran",
    # Finanzen
    "Asset Management": "Verwaltet Vermögen und Fonds oder hält Beteiligungen",
    "Banks—Diversified": "Großbank",
    "Banks—Regional": "Bank",
    "Capital Markets": "Finanzgeschäft und Börsenhandel",
    "Credit Services": "Kredite und Zahlungsdienste",
    "Financial Conglomerates": "Finanzkonzern",
    "Financial Data & Stock Exchanges": "Finanzdaten und Börsenbetrieb",
    "Insurance Brokers": "Vermittelt Versicherungen",
    "Insurance—Diversified": "Versicherungskonzern",
    "Insurance—Life": "Lebensversicherer",
    "Insurance—Property & Casualty": "Sach- und Haftpflichtversicherer",
    "Insurance—Reinsurance": "Rückversicherer: versichert andere Versicherer",
    "Insurance—Specialty": "Spezialversicherer",
    "Mortgage Finance": "Finanziert Immobilien",
    "Shell Companies": "Börsenmantel ohne eigenes Geschäft",
    # Gesundheit
    "Biotechnology": "Biotechnologie: erforscht neue Medikamente",
    "Diagnostics & Research": "Diagnostik und Laborforschung",
    "Drug Manufacturers—General": "Pharmakonzern",
    "Drug Manufacturers—Specialty & Generic": "Stellt Medikamente her",
    "Health Information Services": "Software und Daten für das Gesundheitswesen",
    "Healthcare Plans": "Krankenversicherer",
    "Medical Care Facilities": "Betreibt Kliniken oder Pflegeheime",
    "Medical Devices": "Stellt Medizingeräte her",
    "Medical Distribution": "Großhändler für Medikamente",
    "Medical Instruments & Supplies": "Stellt medizinische Instrumente und Zubehör her",
    "Pharmaceutical Retailers": "Betreibt Apotheken",
    # Industrie
    "Aerospace & Defense": "Luftfahrt- und Rüstungstechnik",
    "Airlines": "Fluggesellschaft",
    "Airports & Air Services": "Betreibt Flughäfen",
    "Building Products & Equipment": "Stellt Bauteile und Gebäudetechnik her",
    "Business Equipment & Supplies": "Stellt Bürotechnik und Bürobedarf her",
    "Conglomerates": "Mischkonzern mit mehreren Geschäftsfeldern",
    "Consulting Services": "Beratung",
    "Electrical Equipment & Parts": "Elektrotechnik",
    "Engineering & Construction": "Plant und baut Großprojekte",
    "Farm & Heavy Construction Machinery": "Baut Land- und Baumaschinen oder Nutzfahrzeuge",
    "Industrial Distribution": "Großhändler für Industriebedarf",
    "Infrastructure Operations": "Betreibt Straßen und andere Infrastruktur",
    "Integrated Freight & Logistics": "Transport und Logistik",
    "Marine Shipping": "Reederei",
    "Metal Fabrication": "Verarbeitet Metall",
    "Pollution & Treatment Controls": "Umwelttechnik: reinigt Luft und Wasser",
    "Railroads": "Bahn: Betrieb oder Technik",
    "Rental & Leasing Services": "Vermietet Fahrzeuge und Maschinen",
    "Security & Protection Services": "Sicherheitstechnik und Sicherheitsdienste",
    "Specialty Business Services": "Dienstleistungen für Unternehmen",
    "Specialty Industrial Machinery": "Maschinen und Bauteile für die Industrie",
    "Staffing & Employment Services": "Vermittelt Arbeitskräfte",
    "Tools & Accessories": "Stellt Werkzeuge her",
    "Trucking": "Spedition",
    "Waste Management": "Entsorgt und verwertet Abfall",
    # Immobilien
    "REIT—Diversified": "Vermietet Immobilien",
    "REIT—Healthcare Facilities": "Vermietet Kliniken und Pflegeheime",
    "REIT—Hotel & Motel": "Besitzt Hotels",
    "REIT—Industrial": "Vermietet Lager- und Logistikhallen",
    "REIT—Mortgage": "Investiert in Immobilienkredite",
    "REIT—Office": "Vermietet Büros",
    "REIT—Residential": "Vermietet Wohnungen",
    "REIT—Retail": "Vermietet Läden und Einkaufszentren",
    "REIT—Specialty": "Vermietet Spezialimmobilien wie Rechenzentren oder Funkmasten",
    "Real Estate Services": "Immobiliendienste: Vermietung, Verwaltung, Vermittlung",
    "Real Estate—Development": "Entwickelt und verkauft Immobilien",
    "Real Estate—Diversified": "Immobilienkonzern",
    # Technologie
    "Communication Equipment": "Stellt Netzwerk- und Funktechnik her",
    "Computer Hardware": "Computertechnik",
    "Consumer Electronics": "Stellt Unterhaltungselektronik her",
    "Electronic Components": "Stellt elektronische Bauteile her",
    "Electronics & Computer Distribution": "Großhändler für Elektronik",
    "Information Technology Services": "IT-Dienstleister",
    "Scientific & Technical Instruments": "Stellt Mess- und Prüftechnik her",
    "Semiconductor Equipment & Materials": "Baut Maschinen und Material für die Chipherstellung",
    "Semiconductors": "Stellt Computerchips her",
    "Software—Application": "Entwickelt Software",
    "Software—Infrastructure": "Software und IT-Systeme",
    "Solar": "Solartechnik",
    # Versorger
    "Utilities—Diversified": "Versorger für Strom, Gas und Wasser",
    "Utilities—Independent Power Producers": "Erzeugt Strom",
    "Utilities—Regulated Electric": "Stromversorger",
    "Utilities—Regulated Gas": "Gasversorger",
    "Utilities—Regulated Water": "Wasserversorger",
    "Utilities—Renewable": "Erzeugt Strom aus erneuerbaren Energien",
}

COUNTRIES = {
    "Argentina": "Argentinien", "Australia": "Australien", "Austria": "Österreich",
    "Belgium": "Belgien", "Bermuda": "Bermuda", "Brazil": "Brasilien", "Canada": "Kanada",
    "Cayman Islands": "Kaimaninseln", "Chile": "Chile", "China": "China", "Colombia": "Kolumbien",
    "Cyprus": "Zypern", "Czech Republic": "Tschechien", "Denmark": "Dänemark",
    "Faroe Islands": "Färöer", "Finland": "Finnland", "France": "Frankreich",
    "Germany": "Deutschland", "Greece": "Griechenland", "Guernsey": "Guernsey",
    "Hong Kong": "Hongkong", "Iceland": "Island", "India": "Indien", "Indonesia": "Indonesien",
    "Ireland": "Irland", "Isle of Man": "Isle of Man", "Israel": "Israel", "Italy": "Italien",
    "Japan": "Japan", "Jersey": "Jersey", "Liechtenstein": "Liechtenstein",
    "Luxembourg": "Luxemburg", "Macau": "Macau", "Malaysia": "Malaysia", "Malta": "Malta",
    "Mexico": "Mexiko", "Monaco": "Monaco", "Netherlands": "Niederlande", "Norway": "Norwegen",
    "Peru": "Peru", "Poland": "Polen", "Portugal": "Portugal", "Singapore": "Singapur",
    "South Africa": "Südafrika", "South Korea": "Südkorea", "Spain": "Spanien",
    "Sweden": "Schweden", "Switzerland": "Schweiz", "Taiwan": "Taiwan", "Thailand": "Thailand",
    "Turkey": "Türkei", "United Arab Emirates": "Vereinigte Arabische Emirate",
    "United Kingdom": "Großbritannien", "United States": "USA", "Uruguay": "Uruguay",
}


def slug(industry: str) -> str:
    """Yahoo schreibt mal "Software - Application", mal "Software—Application"."""
    return re.sub(r"[^a-z]+", "-", industry.lower()).strip("-")


_BY_SLUG = {slug(name): text for name, text in INDUSTRIES.items()}


# Diese Branchen sind bei Yahoo Sammelbecken. Hier entscheidet zuerst ein klares
# Stichwort im ersten Satz der englischen Beschreibung. Der erste Treffer zählt.
BROAD_INDUSTRIES = {slug(name) for name in (
    "Software—Application", "Software—Infrastructure", "Computer Hardware", "Capital Markets",
    "Electrical Equipment & Parts", "Electronic Components", "Specialty Industrial Machinery",
    "Information Technology Services", "Conglomerates", "Specialty Business Services")}
KEYWORDS = [(re.compile(pattern, re.IGNORECASE), text) for pattern, text in (
    (r"\brobots\b", "Baut Roboter"),
    (r"(bitcoin|crypto\w*) min(ing|er)", "Schürft Kryptowährungen und betreibt Rechenzentren"),
    (r"(crypto|digital asset)\w*.*(exchange|trading|platform)", "Handelsplatz für Kryptowährungen"),
    (r"(cathode|anode|precursor|battery) material|secondary batteries", "Stellt Material für Batterien her"),
    (r"\b(batteries|battery cells)\b", "Stellt Batterien her"),
    (r"cyber ?security|(information|network|application) security", "IT-Sicherheit: schützt Netze und Daten"),
    (r"e-?commerce", "Technik und Logistik für den Onlinehandel"),
    (r"\bdatabase", "Entwickelt Datenbanken"),
    (r"industrial automation", "Automatisierungstechnik für die Industrie"),
    (r"remote connectivity", "Software für Fernzugriff und Fernwartung"),
    (r"workforce management", "Software für die Personalplanung"),
    (r"wind turbine", "Baut Windkraftanlagen"),
    (r"\b(elevators|escalators)\b", "Baut Aufzüge und Rolltreppen"),
    (r"connectors", "Stellt elektronische Steckverbinder und Bauteile her"),
    (r"\b(payment|payments)\b", "Zahlungsdienste"))]


def describe_industry(industry: str | None, english: str = "") -> str | None:
    if not industry:
        return None
    key = slug(industry)
    if key in BROAD_INDUSTRIES:
        sentence = re.split(r"(?<!Inc)(?<!Ltd)(?<!Co)\.\s", english, maxsplit=1)[0]
        for pattern, text in KEYWORDS:
            if pattern.search(sentence):
                return text
    return _BY_SLUG.get(key, industry)


def german_country(country: str | None) -> str | None:
    return COUNTRIES.get(country, country)
