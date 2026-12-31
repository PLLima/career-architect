"""
The names of companies as people know them, and which of them belong together.

Lists of jobs write one company in many ways: in capitals, with a hyphen, with its legal form,
with the kinds of contract it offers, or with the name of a branch, a region or a line of
business. What a list says stays stored. How it is shown, and the group it is filtered by, are
worked out here, without a model and without asking anybody.

`src/data/company_groups.txt` has large companies whose name is the beginning of many others.
Every other group follows from the names themselves: from a part that is called a group, from an
employer of the catalog, or from another job whose company is only the beginning.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Final

from src.utils.capitals import in_small_letters, is_shouted, without_forgotten, words_of
from src.utils.company_profile import names_a_company
from src.utils.job_levels import EVERY_LEVEL, without_kinds
from src.utils.job_places import names_only_places
from src.utils.job_sources import EMPLOYERS
from src.utils.job_terms import without_terms
from src.utils.latex_formatting import nfkd_key

GROUPS_FILE: Final = Path(__file__).resolve().parent.parent / "data" / "company_groups.txt"

# "121 offres", "12 open positions", "See all jobs": what stands next to a job, and is no name.
_JOBS: Final = (
    r"(?:offres?(?: d['’]emploi)?|offers?|ofertas?(?: de empleo)?|vagas?|empleos?|empregos?"
    r"|stellen(?:angebote?|anzeigen?)?|jobs?|openings?|positions?|vacanc(?:y|ies)|vacatures?"
    r"|annunci(?:o)?|offerte|postes?|emplois?|annonces?|roles?|results?|r[ée]sultats?|jobbannonser"
    r"|ledige stillinger|oferty|ilan)"
)
_NO_COMPANY: Final = re.compile(
    rf"\+?\d[\d .,\u202f]*\+?\s*(?:\w+\s)?{_JOBS}(?:\s\w+)?|\d[\d\s]*件?|\d+\s*个职位"
    rf"|(?:see|view|show|voir|ver|alle|all|toutes les|todas las)\b.{{0,20}}\b{_JOBS}\b.{{0,20}}"
    rf"|{_JOBS}|(?:entreprise|soci[ée]t[ée]|company|employer|unternehmen|firma|empresa)"
    r" (?:confidentielle?|anonyme|confidential|an[óo]nim[ao]|confidencial)",
    re.IGNORECASE,
)
_CAREERS: Final = re.compile(
    r"(?<!\w)(?:careers?(?: sites?| pages?| portal)?|jobs?(?: ?boards?)?|recrutements?|recruitment"
    r"|recruiting|carri[èe]res?|karriere|carreiras?|empleo|lavora con noi|jobportal|job portal"
    r"|early careers?|external|externe?)(?!\w)",
    re.IGNORECASE,
)
# Between the parts of a name.
# "Schiffs- und Yachtwerft" is one part.
_PARTS: Final = re.compile(
    r"(\s+[-–—|·•]+\s+|\s*_+\s*|\s+[-–—]+(?=\w)"
    r"|(?<=\w)[-–—]+\s+(?!(?:und|and|et|en|och|og|e|y|i|oder|or|ou|of)\s))"
)
_AROUND: Final = " \t'’‘`´\"“”«»,;:-–—_|·•*#"
_LEGAL: Final = re.compile(
    r"[\s,]+\(?(?:s\.?a\.?s\.?u?|s\.?a\.?r\.?l\.?|s\.?a\.?|s\.?e\.?|gmbh(?: ?& ?co\.? ?kg(?:aa)?)?"
    r"|ggmbh|mbh|ag|kgaa|kg|ohg|e\.? ?v\.?|inc\.?|incorporated|llc|l\.l\.c\.|llp|ltd\.?|limited"
    r"|plc|corp\.?|co\.?,? ltd\.?|pty\.?(?: ltd\.?)?|pvt\.?(?: ltd\.?)?|private limited|b\.?v\.?"
    r"|n\.?v\.?|s\.?p\.?a\.?|s\.?r\.?l\.?|s\.?l\.?u?\.?|s\.?a\.? de c\.?v\.?|ltda\.?|a/s|aps|asa"
    r"|ab|oyj?|sp\. ?z ?o\. ?o\.|s\.r\.o\.|a\.s\.|k\.k\.)\)?\.?$",
    re.IGNORECASE,
)
_LEGAL_ABROAD: Final = re.compile(
    r"株式会社|合同会社|有限会社|股份有限公司|有限责任公司|有限公司|주식회사|\(주\)|㈜"
)
_GROUP_WORDS: Final = frozenset(["group", "groupe", "gruppe", "grupo", "gruppo", "groep", "grupa"])
# What the parts of a company are called, behind its name.
_PART_WORDS: Final = frozenset(
    nfkd_key(
        "délégation direction division agence branch office unit business services service"
        " solutions technology technologies engineering ingénierie énergies énergie energy eau"
        " environnement assainissement maintenance logistique logistics logistik construction"
        " industrie industries industry industriel immobilier assurances assurance insurance"
        " finance financial consulting conseil digital systems systèmes software research"
        " recherche retail travaux concessions route routes réseaux infras infrastructure"
        " infrastructures tertiaire nucléaire activité siège site sites usine filiale région"
        " régions régional international global holding worldwide careers jobs recrutement rh hr"
        " dev lab labs studio studios sud nord est ouest centre north south east west central"
        " grand grande bank banking pharma healthcare health mobility aviation defence defense"
        " space foundation fondation academy it"
    ).split()
)
# Larger than a country.
_WIDE: Final = words_of(
    "africa america americas apac asia benelux emea europe latam mena north south central"
    " east west oceania pacific"
)
_CONNECTING: Final = words_of(
    "a da and au aux d das de del der des di do dos du e en et for für in l la le les of the"
    " und y"
)
# Many who have nothing to do with each other begin with these.
_ORDINARY: Final = frozenset(
    nfkd_key(
        "academy agence aeroport aéroports air association bank banque bio cabinet caisse camping"
        " capital center centre chambre city clinic clinique collège college commune compagnie"
        " conseil council county digital école energy european federal fondation foundation"
        " général general global grand great groupe group hôpital hospital hospitalier hotel hôtel"
        " industrie institut institute international laboratoire laboratoires lycée mairie maison"
        " ministère ministry municipality mutuelle national new nouvelle office pharma"
        " professionnel public red region région royal saint school smart société solutions stadt"
        " state studio syndicat tech technologies the time union universal università"
        " universität universidad universidade université university ville world first"
    ).split()
)
_LEAST_TOGETHER: Final = 9


def _words(name: str) -> tuple[str, ...]:
    plain = _LEGAL_ABROAD.sub(" ", _legal_removed(name))
    return tuple(re.findall(r"[^\W_]+", nfkd_key(plain)))


def _legal_removed(name: str) -> str:
    while (shorter := _LEGAL.sub("", name).strip(_AROUND)) and shorter != name:
        name = shorter
    return name


def _without_group(words: tuple[str, ...]) -> tuple[str, ...]:
    return tuple(word for word in words if word not in _GROUP_WORDS) or words


def company_key(name: str) -> tuple[str, ...]:
    """
    A name as it is compared: without capitals, accents, hyphens, its legal form and the word
    for a group. Two employers of the catalog can differ in that word only: "A24", "A24 Group".
    """
    words = _words(name)
    return words if words in _known().written else _without_group(words)


def is_count(text: str) -> bool:
    """Whether a text only counts jobs, or leads to them: "121 offres", "See all jobs"."""
    return bool(_NO_COMPANY.fullmatch(text.strip(_AROUND)))


def is_company(name: str) -> bool:
    """Whether a text next to a job can be the name of a company: "121 offres" is not."""
    plain = name.strip(_AROUND)
    return names_a_company(plain) and not is_count(plain) and bool(_words(plain))


def _is_about_jobs(part: str) -> bool:
    """Whether a part only says what the jobs are: "CDD/Stage/Alternance", "Careers"."""
    left = without_terms(without_kinds(_CAREERS.sub(" ", part), EVERY_LEVEL))
    return not set(re.findall(r"[^\W\d_]+", nfkd_key(left))) - _CONNECTING


@lru_cache(maxsize=20_000)
def _cleaned(name: str) -> str:
    """A name without what is no part of it."""
    if not is_company(name):
        return ""
    pieces = _PARTS.split(" ".join(name.split()))
    parts = [
        (before, part)
        for before, part in zip(["", *pieces[1::2]], pieces[::2], strict=True)
        if part.strip(_AROUND) and not _is_about_jobs(part)
    ]
    if not parts:
        return name.strip(_AROUND)
    joined = "".join(
        (" - " if at else "") + part if before.strip() in {"", "_"} else f" {before.strip()} {part}"
        for at, (before, part) in enumerate(parts)
    )
    joined = joined.strip(_AROUND)
    if joined.count("(") != joined.count(")"):
        joined = joined.replace("(", " ").replace(")", " ")
    return " ".join(without_forgotten(_legal_removed(joined)).split())


@dataclass(frozen=True)
class _Known:
    """Well-written names, by their words."""

    # Any name that begins like one of these belongs to it.
    beginnings: Mapping[tuple[str, ...], str]
    # These are only meant when nothing follows.
    whole: Mapping[tuple[str, ...], str]
    # The names of the groups and of the employers of the catalog.
    written: Mapping[tuple[str, ...], str]
    groups: Mapping[tuple[str, ...], str]
    short_forms: frozenset[str]


@lru_cache(maxsize=1)
def _known() -> _Known:
    beginnings: dict[tuple[str, ...], str] = {}
    whole: dict[tuple[str, ...], str] = {}
    written: dict[tuple[str, ...], str] = {}
    for line in GROUPS_FILE.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        name, *others = (part.strip() for part in line.split(" | "))
        written[_words(name)] = name
        for other in (name, *others):
            into = whole if other.startswith("=") else beginnings
            into[_without_group(_words(other))] = name
    groups = dict(written)
    capitals = {word for name in groups.values() for word in re.findall(r"\b[A-Z]{3,5}\b", name)}
    for source in EMPLOYERS:
        # "Toshiba · 東芝"
        if source.employer:
            written.setdefault(_words(source.employer), _legal_removed(source.employer))
    return _Known(beginnings, whole, written, groups, frozenset(capitals))


def _with_known_beginning(name: str) -> str:
    """A name whose beginning is written as the company does: "VINCI ENERGIES" is "Vinci ..."."""
    known = _known().groups
    pieces = re.split(r"([^\W_]+)", name)
    for count in range(len(pieces) // 2, 0, -1):
        beginning = "".join(pieces[: 2 * count]).strip()
        written = known.get(tuple(re.findall(r"[^\W_]+", nfkd_key(beginning))))
        if written:
            return written + "".join(pieces[2 * count:])
    return name


@lru_cache(maxsize=20_000)
def tidy_company(name: str) -> str:
    """
    The name of a company as people write it, or "" for what is no name. "SOCIETE GENERALE" is
    "Société Générale", and "Safran - CDD/Stage/Alternance" is "Safran".
    """
    cleaned = _cleaned(name)
    if not cleaned:
        return ""
    known = _known()
    if written := known.written.get(_words(cleaned)):
        return _with_known_beginning(written)
    # One word alone can be a short form that nobody here knows.
    least = 5 if len(re.findall(r"[^\W\d_]{2,}", cleaned)) > 1 else 7
    if cleaned == cleaned.lower() and "." not in cleaned:
        cleaned = in_small_letters(cleaned.upper(), known.short_forms)
    pieces = _PARTS.split(cleaned)
    for at in range(0, len(pieces), 2):
        if is_shouted(pieces[at], least=least):
            pieces[at] = in_small_letters(pieces[at], known.short_forms)
    return _with_known_beginning("".join(pieces))


def _is_place(name: str) -> bool:
    return names_only_places(_words(name), _CONNECTING | _WIDE)


def _is_part(words: tuple[str, ...]) -> bool:
    """Whether words behind the name of a company only name a part of it, such as a region."""
    return names_only_places(words, _PART_WORDS | _WIDE | _CONNECTING | _GROUP_WORDS)


def _is_telling(words: tuple[str, ...]) -> bool:
    """Whether a beginning of several words means one company: "Centre Hospitalier" does not."""
    own = [word for word in words if word not in _ORDINARY | _CONNECTING and len(word) > 1]
    return len(words) > 1 and bool(own) and not names_only_places(words, _CONNECTING | _ORDINARY)


def _best_of(ways: Counter[str]) -> str:
    """The spelling that most lists have, and rather one with small letters and accents."""
    return max(ways, key=lambda way: (way != way.upper(), ways[way], not way.isascii(), way))


class CompanyNames:
    """
    How the companies of some jobs are shown, and to which group each of them belongs. One name
    alone says less than all of them: "Cerfrance Brocéliande" belongs to a "Cerfrance" that is
    there, too.
    """

    def __init__(self, names: Iterable[str]) -> None:
        self._tidied = {name: tidy_company(name) for name in dict.fromkeys(names)}
        spellings: defaultdict[tuple[str, ...], Counter[str]] = defaultdict(Counter)
        for tidied in filter(None, self._tidied.values()):
            spellings[company_key(tidied)][tidied] += 1
        self._shown = {key: _best_of(ways) for key, ways in spellings.items()}
        self._together = {
            "".join(key): key
            for key in sorted({*_known().written, *self._shown}, key=len)
            if len("".join(key)) >= _LEAST_TOGETHER
        }
        self._groups: dict[str, str] = {}

    def shown(self, name: str) -> str:
        """The name of a company as a card shows it; "" for what is no name."""
        tidied = self._tidied.get(name) or tidy_company(name)
        key = company_key(tidied) if tidied else ()
        # "Spiebatignolles"
        key = self._together.get("".join(key), key)
        return (self._shown.get(key) or _known().written.get(key) or tidied) if tidied else ""

    def group(self, name: str) -> str:
        """The company that a name belongs to, which is often the name itself."""
        if name not in self._groups:
            shown = self.shown(name)
            self._groups[name] = self._group_of(shown) if shown else ""
        return self._groups[name]

    def _group_of(self, shown: str) -> str:
        known = _known()
        parts = [part.strip(_AROUND) for part in _PARTS.split(shown)[::2]]
        parts = [part for part in re.split(r"\s*[()]\s*", " - ".join(parts)) if part]
        parts = [one for part in parts for one in part.split(" - ") if one]
        if len(parts) > 1:
            # "SOM - Ortec Group"
            called = [part for part in parts if set(_words(part)) & _GROUP_WORDS]
            first = company_key(parts[0])
            is_named = self._by_beginning(first) or _words(parts[0]) in known.written
            named = [part for part in parts if company_key(part) in known.beginnings]
            others = [part for part in parts if not _is_place(part)]
            parts = called or parts[: int(bool(is_named))] or named or others or parts
        parts = [_legal_removed(parts[0])]
        key = company_key(parts[0])
        if found := known.whole.get(key) or self._by_beginning(key):
            return found
        return known.written.get(_words(parts[0])) or self._shown.get(key) or parts[0]

    def _by_beginning(self, key: tuple[str, ...]) -> str:
        known = _known()
        for count in range(len(key), 0, -1):
            if name := known.beginnings.get(key[:count]):
                return name
        if key in known.written and _GROUP_WORDS & set(key):
            return ""
        # The shortest beginning that is a company of its own.
        for count in range(1, len(key)):
            beginning, rest = key[:count], key[count:]
            name = self._shown.get(beginning) or known.written.get(beginning)
            if not name or beginning[0] in _ORDINARY and count == 1:
                continue
            is_there = beginning in self._shown
            is_part = _is_part(rest) if is_there else names_only_places(rest, _CONNECTING | _WIDE)
            if is_part or _is_telling(beginning):
                return name
        return ""
