"""
The type and the origin of a company, from its name and from texts about it, without a model.
"""

import re

from src.utils.company_profile import CompanyProfile, CompanyType

_QUANT_IB_COMPANIES: tuple[str, ...] = (
    "jane street",
    "citadel",
    "qube research",
    "squarepoint",
    "millennium",
    "two sigma",
    "hudson river trading",
    "optiver",
    "imc trading",
    "jump trading",
    "d. e. shaw",
    "de shaw",
    "point72",
    "balyasny",
    "renaissance technologies",
    "virtu",
    "drw",
    "goldman sachs",
    "morgan stanley",
    "jp morgan",
    "j.p. morgan",
    "jpmorgan",
    "bank of america",
    "citigroup",
    "citi",
    "barclays",
    "blackrock",
    "bloomberg",
)

_MBB_STRATEGY_CONSULTANCIES: tuple[str, ...] = (
    "mckinsey",
    "bain",
    "bcg",
    "boston consulting",
    "oliver wyman",
    "kearney",
    "l.e.k.",
)

_EU_CONSULTANCIES: tuple[str, ...] = (
    "capgemini",
    "wavestone",
    "sia partners",
    "sopra steria",
    "alten",
    "altran",
    "roland berger",
    "accenture",
    "deloitte",
    "pwc",
    "ey",
    "kpmg",
)

_US_UK_MULTINATIONALS: tuple[str, ...] = (
    "google",
    "alphabet",
    "amazon",
    "aws",
    "apple",
    "meta",
    "facebook",
    "microsoft",
    "netflix",
    "stripe",
    "nvidia",
    "openai",
    "anthropic",
    "deepmind",
    "palantir",
    "databricks",
    "snowflake",
    "airbnb",
    "uber",
    "datadog",
    "cloudflare",
)

_SCALEUP_COMPANIES: tuple[str, ...] = (
    "mistral",
    "doctolib",
    "qonto",
    "alan",
    "back market",
    "dataiku",
    "contentsquare",
    "pigment",
    "exotec",
    "n26",
    "revolut",
    "monzo",
    "klarna",
    "celonis",
    "hugging face",
    "huggingface",
    "deepl",
    "mirakl",
    "spendesk",
    "swile",
)

_RESEARCH_LAB_COMPANIES: tuple[str, ...] = (
    "inria",
    "cnrs",
    "cea",
    "cern",
    "fraunhofer",
    "max planck",
    "eth zurich",
    "epfl",
    "inserm",
    "onera",
    "pasteur",
    "mit ",
    "stanford",
)

_PUBLIC_INSTITUTIONS: tuple[str, ...] = (
    "european space agency",
    "esa",
    "european commission",
    "banque de france",
    "european central bank",
    "oecd",
    "ocde",
    "united nations",
    "unesco",
    "cnes",
    "amf",
)

_QUANT_IB_RE = re.compile(
    r"\b(quantitative (?:hedge fund|trading|investment|research)|"
    r"proprietary trading|market maker|hedge fund|investment bank|wall street)\b",
    re.IGNORECASE,
)
_RESEARCH_LAB_RE = re.compile(
    r"\b(research institute|national (?:laboratory|research)|academic lab|"
    r"university (?:laboratory|research)|phd|doctoral|r&d institute|"
    r"institut national de recherche|laboratoire de recherche)\b",
    re.IGNORECASE,
)
_PUBLIC_INSTITUTION_RE = re.compile(
    r"\b(intergovernmental|government agency|public institution|central bank|"
    r"european union agency|regulatory authority|ministry of|public sector)\b",
    re.IGNORECASE,
)
_CONSULTING_RE = re.compile(
    r"\b(management consulting|strategy consulting|consulting firm|"
    r"advisory services|it consulting|cabinet de conseil|esn)\b",
    re.IGNORECASE,
)
_SCALEUP_RE = re.compile(
    r"\b(scale-up|scaleup|unicorn|series [b-f]\b|next40|french tech 120|"
    r"hyper-growth|hypergrowth)\b",
    re.IGNORECASE,
)
_STARTUP_RE = re.compile(
    r"\b(startup|start-up|series a\b|seed[- ]stage|"
    r"venture[- ]backed|y combinator|station f|saas startup|early-stage)\b",
    re.IGNORECASE,
)
_MULTINATIONAL_RE = re.compile(
    r"\b(multinational|fortune 500|cac 40|dax|ftse 100|s&p 500|"
    r"global (?:leader|technology|software|bank|enterprise)|worldwide)\b",
    re.IGNORECASE,
)
_MIDSIZE_RE = re.compile(
    r"\b(mid-sized|midsized|medium-sized|sme|pme|eti|"
    r"boutique (?:consultancy|firm)|independent (?:engineering|software|consulting))\b",
    re.IGNORECASE,
)

_ORIGIN_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "US",
        re.compile(
            r"\b(american|u\.s\.|united states|new york|california|san francisco|"
            r"seattle|mountain view|cupertino|menlo park|redmond|chicago|boston)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "UK",
        re.compile(
            r"\b(british|united kingdom|headquartered in london|uk-based)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "France",
        re.compile(
            r"\b(french|france|paris|la défense|véli[zs]y|toulouse|lyon|grenoble)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Germany",
        re.compile(
            r"\b(german|germany|munich|berlin|frankfurt|stuttgart|hamburg)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Switzerland",
        re.compile(r"\b(swiss|switzerland|zurich|geneva|basel)\b", re.IGNORECASE),
    ),
    (
        "Brazil",
        re.compile(
            r"\b(brazilian|brazil|brasil|são paulo|porto alegre|rio de janeiro)\b",
            re.IGNORECASE,
        ),
    ),
    (
        "Netherlands",
        re.compile(r"\b(dutch|netherlands|amsterdam|rotterdam)\b", re.IGNORECASE),
    ),
    (
        "Belgium",
        re.compile(r"\b(belgian|belgium|brussels|antwerp)\b", re.IGNORECASE),
    ),
    (
        "Italy",
        re.compile(r"\b(italian|italy|milan|rome|turin)\b", re.IGNORECASE),
    ),
    (
        "Spain",
        re.compile(r"\b(spanish|spain|madrid|barcelona)\b", re.IGNORECASE),
    ),
    (
        "Sweden",
        re.compile(r"\b(swedish|sweden|stockholm|gothenburg)\b", re.IGNORECASE),
    ),
    (
        "Ireland",
        re.compile(r"\b(irish|ireland|dublin)\b", re.IGNORECASE),
    ),
    (
        "Canada",
        re.compile(r"\b(canadian|canada|toronto|montreal|vancouver)\b", re.IGNORECASE),
    ),
    (
        "Australia",
        re.compile(r"\b(australian|australia|sydney|melbourne)\b", re.IGNORECASE),
    ),
)

_HQ_CLAUSE_RE = re.compile(
    r"\b(?:headquartered|based)\s+in\s+([^.;]+)",
    re.IGNORECASE,
)


def _matches_any(text: str, patterns: tuple[str, ...]) -> bool:
    return any(item in text for item in patterns)


def is_strategy_consultancy(company_lower: str) -> bool:
    """Whether a name in lowercase is one of the global strategy consultancies."""
    return _matches_any(company_lower, _MBB_STRATEGY_CONSULTANCIES)


def _earliest_origin_match(text: str) -> str:
    best_pos: int | None = None
    best_origin = ""
    for candidate_origin, pattern in _ORIGIN_PATTERNS:
        match = pattern.search(text)
        if match is not None and (best_pos is None or match.start() < best_pos):
            best_pos = match.start()
            best_origin = candidate_origin
    return best_origin


def _detect_origin_country(company_lower: str, summary: str) -> str:
    if _matches_any(company_lower, _US_UK_MULTINATIONALS) or is_strategy_consultancy(
        company_lower
    ):
        return "US"
    if not summary:
        return ""

    first_sentence = re.split(r"(?<=[.!?])\s+", summary.strip(), maxsplit=1)[0]
    for hq_match in _HQ_CLAUSE_RE.finditer(first_sentence):
        origin = _earliest_origin_match(hq_match.group(1))
        if origin:
            return origin

    first_origin = _earliest_origin_match(first_sentence)
    if first_origin:
        return first_origin

    for hq_match in _HQ_CLAUSE_RE.finditer(summary):
        origin = _earliest_origin_match(hq_match.group(1))
        if origin:
            return origin

    return _earliest_origin_match(summary)


def _detect_company_type(
    company_lower: str, combined: str, summary: str, origin_country: str
) -> CompanyType:
    # From the most particular type to the most general one, and the first that fits is taken.
    # pylint: disable=too-many-return-statements
    if _matches_any(company_lower, _QUANT_IB_COMPANIES) or bool(
        _QUANT_IB_RE.search(combined)
    ):
        return "quant_ib"
    if _matches_any(company_lower, _RESEARCH_LAB_COMPANIES) or bool(
        _RESEARCH_LAB_RE.search(combined)
    ):
        return "research_lab"
    if _matches_any(company_lower, _PUBLIC_INSTITUTIONS) or bool(
        _PUBLIC_INSTITUTION_RE.search(combined)
    ):
        return "public_institution"
    if any(
        (
            is_strategy_consultancy(company_lower),
            _matches_any(company_lower, _EU_CONSULTANCIES),
            bool(_CONSULTING_RE.search(combined)),
        )
    ):
        return "consulting"
    if _matches_any(company_lower, _US_UK_MULTINATIONALS):
        return "multinational"
    if _matches_any(company_lower, _SCALEUP_COMPANIES) or bool(
        _SCALEUP_RE.search(combined)
    ):
        return "scaleup"
    if _STARTUP_RE.search(combined):
        return "startup"
    if _MULTINATIONAL_RE.search(summary):
        return "multinational"
    if _MIDSIZE_RE.search(combined):
        return "midsize"
    if origin_country:
        return "local_corporate"
    return "unknown"


def classify_company_profile(
    *,
    company: str,
    job_description: str,
    summary: str,
    engineering_focus: str,
    sources: list[str],
) -> CompanyProfile:
    """What is known about a company, with the type and the origin its name and the texts tell."""
    company_lower = company.strip().lower()
    combined = f"{summary} {engineering_focus} {job_description}"
    origin_country = _detect_origin_country(company_lower, summary)
    company_type = _detect_company_type(
        company_lower, combined, summary, origin_country
    )
    if company_type == "quant_ib" and not origin_country:
        origin_country = "US"

    return CompanyProfile(
        company_type=company_type,
        origin_country=origin_country,
        summary=summary,
        engineering_focus=engineering_focus,
        sources=tuple(sources),
    )
