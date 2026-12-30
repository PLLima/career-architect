"""
Where the Job Digest looks: employers with an open list of their jobs, sites with the jobs of
many employers that let programs read them, and prepared searches for the sites that do not.

Every list here was read once by the app itself (`scripts/check_job_sources.py` does it again),
and each belongs to the employer that it is named after: names of boards are short, and two
companies can have the same one. A new source is one line. A site goes to `searches_for` instead
when its rules for programs say no, or when it shows its list only in a browser.
"""

from __future__ import annotations

from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass
from typing import Final, Literal
from urllib.parse import quote, urlencode

from src.utils.job_levels import JobLevel

SourceGroup = Literal["quant", "technology", "industry", "job_sites", "own"]


@dataclass(frozen=True)
class Source:
    """A list of jobs, or several of them at the same site."""

    key: str
    name: str
    # What a person opens to see the same list.
    url: str
    group: SourceGroup
    # Whether its jobs are those of the employer that it is named after.
    is_employer: bool = True
    # The lists that are read for some fields and levels, when these are not all at `url`.
    lists: Callable[[Collection[str], Collection[JobLevel]], Sequence[str]] | None = None

    def lists_for(self, fields: Collection[str], levels: Collection[JobLevel]) -> Sequence[str]:
        """The addresses of the lists that hold the jobs of these fields and levels."""
        return self.lists(fields, levels) if self.lists else (self.url,)


_GREENHOUSE: Final = "https://job-boards.greenhouse.io/{}"
_LEVER: Final = "https://jobs.lever.co/{}"
_ASHBY: Final = "https://jobs.ashbyhq.com/{}"


def _employers(group: SourceGroup, form: str, names: str) -> list[Source]:
    """Sources written as `board: Name of the employer; ...`."""
    pairs = (pair.split(": ") for pair in " ".join(names.split()).split("; "))
    return [Source(board, name, form.format(board), group) for board, name in pairs]


# -- Sites with the jobs of many employers --------------------------------------------------------

# Their searches find words anywhere in a job, so a few words of each field find all of it. What
# they find too much is left out by the title.
_FRENCH_WORDS: Final = {
    "quant": ("quantitatif", "finance de marché"),
    "machine_learning": ("machine learning", "intelligence artificielle"),
    "data": ("data",),
    "software": ("logiciel", "développeur"),
    "architecture": ("cloud", "devops"),
    "low_level": ("embarqué",),
    "security": ("cybersécurité",),
}
_ENGLISH_WORDS: Final = {
    "quant": ("quantitative",),
    "machine_learning": ("machine learning",),
    "data": ("data",),
    "software": ("software engineer",),
    "architecture": ("cloud engineer",),
    "low_level": ("embedded",),
    "security": ("cybersecurity",),
}


def _stage_fr(fields: Collection[str], levels: Collection[JobLevel]) -> Sequence[str]:
    kinds = (("internship", "stage"), ("apprenticeship", "alternance"))
    return [
        f"https://www.stage.fr/jobs/?{urlencode({'type': kind, 'q': word})}"
        for level, kind in kinds
        if level in levels
        for field, words in _FRENCH_WORDS.items()
        if field in fields
        for word in words
    ]


JOB_SITES: Final = (
    Source("stage.fr", "stage.fr", "https://www.stage.fr/jobs/", "job_sites", False, _stage_fr),
)

# -- Employers ------------------------------------------------------------------------------------

EMPLOYERS: Final = (
    *_employers(
        "quant",
        _GREENHOUSE,
        """akunacapital: Akuna Capital; aqr: AQR Capital Management; aquaticcapitalmanagement:
        Aquatic Capital Management; bridgewater89: Bridgewater Associates; chicagotrading: CTC
        (Chicago Trading Company); ctccampusboard: CTC Campus (Chicago Trading Company);
        davinciderivatives: Da Vinci; drweng: DRW; flowtraders: Flow Traders; genevatrading: Geneva
        Trading; gsacapital: GSA Capital; headlandstechnologiesllc: Headlands Technologies;
        wehrtyou: Hudson River Trading; imc: IMC Trading; janestreet: Jane Street; jumptrading:
        Jump Trading; mangroup: Man Group; mavensecuritiesholdingltd: Maven Securities; optiverus:
        Optiver; pdtpartners: PDT Partners; point72: Point72; quberesearchandtechnologies: Qube
        Research & Technologies; radixuniversity: Radix Trading; schonfeld: Schonfeld;
        squarepointcapital: Squarepoint Capital; towerresearchcapital: Tower Research Capital;
        virtu: Virtu Financial; worldquant: WorldQuant; xtxmarketstechnologies: XTX Markets""",
    ),
    *_employers("quant", _ASHBY, "keyrock: Keyrock"),
    *_employers(
        "technology",
        _GREENHOUSE,
        """adyen: Adyen; algolia: Algolia; anthropic: Anthropic; canonical: Canonical; cloudflare:
        Cloudflare; databricks: Databricks; datadog: Datadog; dataiku: Dataiku; elastic: Elastic;
        epicgames: Epic Games; figureai: Figure; graphcore: Graphcore; mongodb: MongoDB; nebius:
        Nebius; riotgames: Riot Games; roblox: Roblox; scaleai: Scale AI; stripe: Stripe; waymo:
        Waymo""",
    ),
    *_employers(
        "technology",
        _LEVER,
        "contentsquare: Contentsquare; palantir: Palantir; pigment: Pigment; theodo: Theodo",
    ),
    *_employers(
        "technology",
        _ASHBY,
        """alan: Alan; black-forest-labs: Black Forest Labs; cohere: Cohere; deepl: DeepL;
        doctolib: Doctolib; dust: Dust; elevenlabs: ElevenLabs; hcompany: H Company; nabla: Nabla;
        notion: Notion; perplexity: Perplexity; photoroom: Photoroom; poolside: Poolside; qonto:
        Qonto; wayve: Wayve""",
    ),
    *_employers(
        "industry",
        _GREENHOUSE,
        """helsing: Helsing; isaraerospace: Isar Aerospace; planetlabs: Planet; rocketlab: Rocket
        Lab; spacex: SpaceX""",
    ),
    *_employers("industry", _ASHBY, "harmattan-ai: Harmattan AI"),
)

SOURCES: Final = (*EMPLOYERS, *JOB_SITES)

# -- Prepared searches ----------------------------------------------------------------------------

# Words, and not the filters of a site: employers often leave out for whom a job is, and a filter
# would hide it then.
_LEVEL_WORDS: Final[dict[JobLevel, tuple[str, ...]]] = {
    "internship": ("intern", "internship", "stage", "stagiaire"),
    "apprenticeship": ("apprentice", "alternance", "apprenti"),
    "student_job": ("working student", "student job", "Werkstudent"),
    "graduate": ("graduate", "junior", "VIE"),
    "regular": (),
    "senior": ("senior",),
    "lead": ("head", "director", "lead"),
    "doctoral": ("PhD", "doctoral", "postdoc"),
    "volunteering": ("volunteer", "bénévole"),
}
_SEARCH_WORDS: Final = {
    "quant": ("quantitative", "quant", "trading"),
    "machine_learning": ("machine learning", "deep learning", "intelligence artificielle"),
    "data": ("data scientist", "data engineer", "data analyst"),
    "software": ("software engineer", "software developer", "développeur"),
    "architecture": ("cloud engineer", "devops", "software architect"),
    "low_level": ("embedded", "C++", "systèmes embarqués"),
    "security": ("cybersecurity", "cybersécurité"),
}
_INDEED: Final = {
    "Belgium": "be", "Brazil": "br", "Canada": "ca", "France": "fr", "Germany": "de",
    "Ireland": "ie", "Italy": "it", "Netherlands": "nl", "Portugal": "pt", "Singapore": "sg",
    "Spain": "es", "Switzerland": "ch", "United Kingdom": "uk",
}  # fmt: skip
_MOST_COUNTRIES: Final = 3


@dataclass(frozen=True)
class PreparedSearch:
    """A search that a person opens at a site which lets no program read its list."""

    site: str
    # A key of `FIELDS`.
    field: str
    # The English name of a country, or empty for a search without one.
    country: str
    url: str


def _any_of(words: Sequence[str]) -> str:
    return f"({' OR '.join(f'"{word}"' if ' ' in word else word for word in words)})"


def _linkedin(words: Sequence[str], levels: Sequence[str], country: str) -> str:
    asked = " AND ".join(_any_of(part) for part in (words, levels) if part)
    # Those of the last week, the newest first.
    query = {"keywords": asked, "f_TPR": "r604800", "sortBy": "DD"}
    place = {"location": country} if country else {}
    return f"https://www.linkedin.com/jobs/search/?{urlencode({**query, **place})}"


def _indeed(words: Sequence[str], levels: Sequence[str], country: str) -> str:
    asked = " ".join(_any_of(part) for part in (words, levels) if part)
    query = urlencode({"q": asked, "sort": "date", "fromage": "7"})
    return f"https://{_INDEED.get(country, 'www')}.indeed.com/jobs?{query}"


def _welcome_to_the_jungle(words: Sequence[str], levels: Sequence[str], _country: str) -> str:
    query = quote(" ".join((*levels[2:3], words[0])))
    return f"https://www.welcometothejungle.com/fr/jobs?query={query}&sortBy=mostRecent"


def _workable(words: Sequence[str], levels: Sequence[str], country: str) -> str:
    query = {"query": " ".join((words[0], *levels[1:2])), "location": country}
    asked = urlencode({key: value for key, value in query.items() if value})
    return f"https://jobs.workable.com/search?{asked}"


# With the countries whose jobs a site has; none is every country.
_SEARCHES: Final = (
    ("LinkedIn", _linkedin, frozenset[str]()),
    ("Indeed", _indeed, frozenset(_INDEED)),
    ("Welcome to the Jungle", _welcome_to_the_jungle, frozenset({"France"})),
    ("Workable", _workable, frozenset[str]()),
)

# How these sites are called wherever somebody chooses one of them.
SEARCH_SITES: Final = tuple(site for site, _, _ in _SEARCHES)


def searches_for(
    fields: Collection[str], levels: Collection[JobLevel], countries: Sequence[str]
) -> list[PreparedSearch]:
    """The searches to open for what somebody looks for, site by site."""
    named = [word for level, words in _LEVEL_WORDS.items() if level in levels for word in words]
    # Whoever looks for jobs with experience, too, is not helped by words that leave them out.
    level_words = [] if "regular" in levels else named
    return [
        PreparedSearch(site, field, country, address(words, level_words, country))
        for site, address, known in _SEARCHES
        for country in (tuple(countries[:_MOST_COUNTRIES]) or ("",))
        if not (known and country) or country in known
        for field, words in _SEARCH_WORDS.items()
        if field in fields
    ]
