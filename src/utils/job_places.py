"""
In which countries a job is, from places as sites write them: "London", "Austin, TX | Remote",
"Amsterdam, Netherlands; Remote - Europe". A place that is not known gives no country, and such
a job is never left out because of it.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from typing import Final

from src.utils.countries import country_name, find_country
from src.utils.latex_formatting import nfkd_key

_CITIES: Final[Mapping[str, str]] = {
    "FR": (
        "paris|lyon|marseille|toulouse|nantes|lille|bordeaux|nice|rennes|strasbourg|grenoble|"
        "montpellier|sophia antipolis|la defense|ile-de-france|idf|courbevoie|puteaux|saclay|"
        "palaiseau|massy|velizy|velizy-villacoublay|boulogne-billancourt|issy-les-moulineaux|"
        "levallois-perret|neuilly-sur-seine|nanterre|montreuil|saint-denis|versailles|orleans|"
        "amiens|annecy|chambery|aix-en-provence|brest|tours|angers|clermont-ferrand|dijon|reims|"
        "rouen|caen|metz|nancy|pau|niort|guyancourt|montrouge|clichy|suresnes|elancourt|region "
        "parisienne|paris area|greater paris"
    ),
    "GB": (
        "london|greater london|manchester|edinburgh|glasgow|bristol|cambridge|oxford|birmingham|"
        "leeds|belfast|cardiff|liverpool|reading|sheffield|nottingham|southampton|newcastle|"
        "england|scotland|wales|harlow"
    ),
    "DE": (
        "berlin|munich|munchen|hamburg|frankfurt|frankfurt am main|cologne|koln|stuttgart|"
        "dusseldorf|leipzig|dresden|karlsruhe|nuremberg|nurnberg|hannover|bonn|aachen|mannheim|"
        "heidelberg|leonberg|walldorf|wuppertal|bremen|darmstadt"
    ),
    "NL": "amsterdam|rotterdam|the hague|den haag|utrecht|eindhoven|delft|groningen|veldhoven",
    "BE": "brussels|bruxelles|brussel|antwerp|antwerpen|ghent|gent|leuven|liege|namur",
    "CH": "zurich|geneva|geneve|genf|lausanne|zug|basel|bern|lugano|winterthur",
    "LU": "luxembourg|luxembourg city",
    "IE": "dublin|cork|galway|limerick",
    "ES": "madrid|barcelona|valencia|sevilla|seville|bilbao|malaga",
    "PT": "lisbon|lisboa|porto|braga|coimbra|aveiro",
    "IT": "milan|milano|rome|roma|turin|torino|bologna|florence|firenze|naples|napoli"
    "|reggio emilia",
    "AT": "vienna|wien|graz|linz|salzburg|innsbruck",
    "DK": "copenhagen|kobenhavn|aarhus|odense|aalborg",
    "SE": "stockholm|gothenburg|goteborg|malmo|linkoping|lund|uppsala|vasteras",
    "NO": "oslo|bergen|trondheim|stavanger",
    "FI": "helsinki|espoo|tampere|oulu|turku",
    "PL": "warsaw|warszawa|krakow|cracow|wroclaw|gdansk|poznan|lodz|katowice",
    "CZ": "prague|praha|brno|ostrava",
    "HU": "budapest",
    "RO": "bucharest|bucuresti|cluj|cluj-napoca|iasi|timisoara",
    "BG": "sofia|plovdiv|varna",
    "RS": "belgrade|beograd|novi sad",
    "GR": "athens|thessaloniki",
    "EE": "tallinn|tartu",
    "LT": "vilnius|kaunas",
    "LV": "riga",
    "UA": "kyiv|kiev|lviv",
    "TR": "istanbul|ankara|izmir",
    "MC": "monaco|monte carlo",
    "AM": "yerevan",
    "IL": "tel aviv|tel aviv-yafo|herzliya|haifa|jerusalem|ramat gan",
    "AE": "dubai|abu dhabi",
    "SA": "riyadh|jeddah",
    "QA": "doha",
    "EG": "cairo",
    "MA": "casablanca|rabat|tanger|tangier",
    "TN": "tunis",
    "ZA": "johannesburg|cape town",
    "NG": "lagos",
    "KE": "nairobi",
    "US": (
        "new york|new york city|nyc|ny|manhattan|brooklyn|san francisco|sf|south san francisco|"
        "bay area|chicago|boston|seattle|austin|houston|dallas|los angeles|san diego|san jose|"
        "palo alto|mountain view|menlo park|sunnyvale|cupertino|redmond|bellevue|denver|boulder|"
        "atlanta|miami|philadelphia|pittsburgh|washington|washington dc|detroit|greenwich|"
        "old greenwich|stamford|irvine|santa clara|santa monica|long beach|hawthorne|starbase|"
        "bastrop|cape canaveral|mclean|arlington|raleigh|charlotte|minneapolis|phoenix|portland|"
        "salt lake city|las vegas|nashville|new jersey|jersey city|princeton|west palm beach|"
        "california|texas|massachusetts|virginia|maryland|illinois|colorado|florida|oklahoma|"
        "washington state|west coast|minnesota|michigan|pennsylvania|ohio|north carolina"
    ),
    "CA": (
        "toronto|montreal|vancouver|ottawa|calgary|quebec|quebec city|waterloo|edmonton|ontario|"
        "british columbia|alberta"
    ),
    "MX": "mexico city|ciudad de mexico|cdmx|guadalajara|monterrey",
    "BR": (
        "sao paulo|rio de janeiro|porto alegre|belo horizonte|curitiba|florianopolis|brasilia|"
        "campinas|recife|salvador|fortaleza|sao jose dos campos|rio grande do sul"
    ),
    "AR": "buenos aires|cordoba",
    "CL": "santiago",
    "CO": "bogota|medellin",
    "UY": "montevideo",
    "SG": "singapore",
    "HK": "hong kong",
    "CN": "shanghai|beijing|shenzhen|guangzhou|hangzhou",
    "TW": "taipei|hsinchu|hsinchu city|taipei city",
    "JP": "tokyo|osaka|kyoto|fukuoka",
    "KR": "seoul|busan",
    "IN": (
        "bangalore|bengaluru|mumbai|new delhi|delhi|gurgaon|gurugram|hyderabad|pune|chennai|"
        "kolkata|noida|ahmedabad|gift city"
    ),
    "VN": "hanoi|ho chi minh city",
    "TH": "bangkok",
    "MY": "kuala lumpur|penang",
    "ID": "jakarta",
    "PH": "manila",
    "AU": "sydney|melbourne|brisbane|perth|canberra|adelaide|queensland",
    "NZ": "auckland|wellington",
}
_CODE_OF_CITY = {city: code for code, names in _CITIES.items() for city in names.split("|")}
# The states of the USA, which two letters after a city mean. "Berlin, DE" is no Delaware,
# because its city is known.
_US_STATES: Final = frozenset(
    re.findall(
        r"\w+",
        "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ "
        "NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC",
    )
)
# Without New York and Washington, which are cities in a list such as "London, New York, Paris".
_STATE_NAMES: Final = frozenset(
    re.findall(
        r"[^|]+",
        "alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|"
        "hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|"
        "michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|"
        "new mexico|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|"
        "rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|"
        "west virginia|wisconsin|wyoming|district of columbia",
    )
)
_APART = re.compile(
    r"\s*(?:[;|/&•·\n]|\s(?:or|and|ou|et|e|und)\s|\s[-–]\s|(?<=\bUS)[-–])\s*",
    re.IGNORECASE,
)
# "Paris 15e Arrondissement", "75008 Paris", "Lyon (69)"
_NUMBERS = re.compile(
    r"\b(?:cedex )?\d+(?:e|er|[èe]me)?(?: arr(?:ondissement)?\.?)?\b", re.IGNORECASE
)
_NO_PLACE = re.compile(
    r"\b(?:remote(?:[ -]friendly)?|hybrid|on-?site|in-office|office|t[ée]l[ée]travail|remoto|"
    r"h[íi]brido|distributed|virtual|greater|area|metropolitan|region)\b|\([^)]*\)",
    re.IGNORECASE,
)
_REMOTE = re.compile(r"\bremote\b|t[ée]l[ée]travail (?:complet|total)|\bremoto\b", re.IGNORECASE)


def _code_of(name: str) -> str | None:
    """The country that one name means: a city or state that is known, or else a country."""
    key = nfkd_key(name).strip(" .")
    is_state = key in _STATE_NAMES and key != "georgia"
    return _CODE_OF_CITY.get(key) or ("US" if is_state else find_country(name))


def _codes_in(place: str, is_far: bool) -> Iterable[str]:
    """The countries of one place, or of several places with commas between them."""
    plain = _NUMBERS.sub(" ", _NO_PLACE.sub(" ", place))
    parts = [" ".join(raw.split()).strip(" .") for raw in plain.split(",")]
    first, *others = [part for part in parts if part] or [""]
    if not others:
        # "Seattle WA", or "TX" for a job that is done from there.
        name, _, last = first.rpartition(" ")
        is_state = (name or is_far) and last in _US_STATES
        return filter(None, [_code_of(first) or ("US" if is_state else None)])
    if any(nfkd_key(part) in _STATE_NAMES for part in others):
        # "Cambridge, Massachusetts" is not the Cambridge that is known.
        return ["US"]
    if any(part.replace(".", "") in _US_STATES for part in others):
        return [_CODE_OF_CITY.get(nfkd_key(first)) or "US"]
    if nfkd_key(others[-1]) not in _CODE_OF_CITY and (country := find_country(others[-1])):
        return [country]
    return filter(None, map(_code_of, [first, *others]))


def countries_of(places: Iterable[str]) -> tuple[str, ...]:
    """The countries of some places, by their English names; none when no place is known."""
    codes = [
        code
        for place in places
        for part in _APART.split(place)
        for code in _codes_in(part, _REMOTE.search(place) is not None)
    ]
    return tuple(dict.fromkeys(country_name(code) for code in codes))


def is_remote(places: Iterable[str], workplace: str = "") -> bool:
    """Whether a job can be done from anywhere, or from a whole country."""
    return any(_REMOTE.search(text) for text in (*places, workplace))
