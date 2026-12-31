"""
Job sites with the open jobs of many employers, such as the public employment service of a
country, that the Job Digest reads without a model.

Each site is a few lines of data (`src/data/job_sites.toml`): its address, the countries, the
fields and the language of its jobs, and how its list is written (`site_forms.py`). Nobody needs
a whole list of 50,000 jobs, so a site is asked for the newest ones, with a few words for each
field that somebody looks for when it can be searched (`search_words.py`). What it answers is
sorted by the app itself afterwards, so a word only has to bring the right jobs to the top.

A site is in the file only when its terms do not forbid programs, its rules for programs allow
the address, and the app has read it once. Its own number of jobs is never read to the end.
"""

from __future__ import annotations

import json
import math
import tomllib
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from itertools import product
from pathlib import Path
from typing import Any, Final

from src.utils.country_names import COUNTRY_NAMES
from src.utils.eures import eures_ask
from src.utils.job_boards import Ask, Asked
from src.utils.job_fields import fields_in
from src.utils.narrowed_lists import MOST_JOBS, Sought, english_name
from src.utils.open_jobs import OpenJob
from src.utils.search_address import filled, leaves_open
from src.utils.search_words import FALLBACK_LANGUAGE, LEVELS_WITH_WORDS, search_words
from src.utils.site_answers import Answer
from src.utils.site_forms import WANTED, Form, Listed, form_with, jobs_in

SITES_FILE: Final = Path(__file__).resolve().parent.parent / "data" / "job_sites.toml"
# Stands for the whole world in the file.
EVERYWHERE: Final = "*"
# The first list of the file, which is asked in its own way.
EURES: Final = "eures"
# From one site in one look: a person would not click through more, either.
_MOST_SEARCHES: Final = 12
_MOST_PARTS: Final = 12
_MOST_WORDS: Final = 3
# With both of them wanted, the newest jobs of a list hide the few for beginners.
_KINDS_BESIDE: Final = 2


@dataclass(frozen=True)
class JobSite:  # pylint: disable=too-many-instance-attributes
    """A site with the jobs of many employers."""

    key: str
    name: str
    # Its page for people.
    url: str
    # The name under which `job_site` knows it.
    system: str
    # The two letters of the countries where its jobs are; `EVERYWHERE` for all.
    countries: tuple[str, ...]
    # Keys of `FIELDS`; empty is every field.
    fields: tuple[str, ...] = ()
    is_default: bool = True
    # What the site asks to be said next to its jobs, for people to read.
    credit: str = ""


@dataclass(frozen=True)
class _Spec:  # pylint: disable=too-many-instance-attributes
    """How a site is asked, and how its answer is read."""

    form: Form
    # The newest jobs of all, and those that a search finds; one of the two can be empty.
    newest: str
    search: str = ""
    # What is sent there, as the text of JSON.
    sends: str = ""
    language: str = FALLBACK_LANGUAGE
    # The number of the first part, and how many jobs one has; 0 when there is only one.
    first: int = 1
    per: int = 0
    # What the address has for a kind of job: more of its query, or another address.
    levels: Mapping[str, str] = field(default_factory=dict)
    # How the site calls a country in an address: by its name unless it is here.
    codes: Mapping[str, str] = field(default_factory=dict)
    # Whether a search for two words finds only jobs with both.
    needs_all_words: bool = False
    # Whether one answer has every job, so that one that is missing is closed.
    is_whole: bool = False


@dataclass(frozen=True)
class _Search:
    """One question to a site, with all its parts."""

    address: str
    words: str = ""
    country: str = ""


# -- The file -------------------------------------------------------------------------------------


def _tuple(value: Any) -> tuple[str, ...]:
    """Names in one text, or paths in a list."""
    return tuple(value.split()) if isinstance(value, str) else tuple(value or ())


def _paths(value: str | Sequence[str]) -> tuple[str, ...]:
    return (value,) if isinstance(value, str) else tuple(value)


def _with_family(held: Mapping[str, Any], families: Mapping[str, Any]) -> Mapping[str, Any]:
    """A site with what its family has in common, such as all sites of one maker."""
    family = families[held["like"]] if "like" in held else {}
    job = {**family.get("job", {}), **held.get("job", {})}
    return {**family, **held, "job": job}


def _site_of(key: str, held: Mapping[str, Any]) -> JobSite:
    return JobSite(
        key=key,
        name=held["name"],
        url=held["url"],
        system=key,
        countries=_tuple(held["countries"]),
        fields=_tuple(held.get("fields")),
        is_default=held.get("is_default", True),
        credit=held.get("credit", ""),
    )


def _address(held: Mapping[str, Any], name: str) -> str:
    """An address, which may leave the start of the site away."""
    address = str(held.get(name, ""))
    return f"{held['url'].rstrip('/')}{address}" if address.startswith("/") else address


def _spec_of(held: Mapping[str, Any]) -> _Spec:
    countries = _tuple(held["countries"])
    only = countries[0] if len(countries) == 1 and countries != (EVERYWHERE,) else ""
    form = Form(
        way=held["way"],
        entries=held.get("entries", ""),
        job={name: _paths(path) for name, path in held["job"].items()},
        total=held.get("total", ""),
        days=held.get("days", "dmy"),
        only=held.get("only", ""),
        without=held.get("without", ""),
        country=english_name(only),
    )
    return _Spec(
        form=form_with(form),
        newest=_address(held, "newest"),
        search=_address(held, "search"),
        sends=held.get("sends", ""),
        language=held.get("language", FALLBACK_LANGUAGE),
        first=held.get("first", 1),
        per=held.get("per", 0),
        levels=held.get("levels", {}),
        codes=held.get("codes", {}),
        needs_all_words=held.get("needs_all_words", False),
        is_whole=held.get("is_whole", False),
    )


def read_sites(text: str) -> tuple[tuple[JobSite, ...], Mapping[str, _Spec]]:
    """The sites that a file in the form of `SITES_FILE` describes, and how each is asked."""
    written = tomllib.loads(text)
    families = written.pop("families", {})
    held = {key: _with_family(site, families) for key, site in written.items()}
    sites = tuple(_site_of(key, site) for key, site in held.items())
    return sites, {key: _spec_of(site) for key, site in held.items() if key != EURES}


JOB_SITES, _SPECS = read_sites(SITES_FILE.read_text(encoding="utf-8"))


# -- What to ask ----------------------------------------------------------------------------------


def _field_words(site: JobSite, spec: _Spec, sought: Sought, share: int) -> list[str]:
    """
    The words for the fields that are looked for, at most a `share` of all searches; none when
    the newest jobs of the site are the better question.
    """
    fields = [key for key in sought.fields if not site.fields or key in site.fields]
    is_every = not fields or set(site.fields) == set(fields) or len(fields) > share
    if is_every or not spec.search:
        return []
    each = min(share // len(fields), _MOST_WORDS)
    return list(dict.fromkeys(w for key in fields for w in search_words(key, spec.language)[:each]))


def _with(address: str, more: str) -> str:
    """An address with what a site has for a kind of job."""
    if more.startswith("https://") or not more:
        return more or address
    return f"{address}{'&' if '?' in address else '?'}{more}"


def _for_kind(spec: _Spec, kind: str, words: Sequence[str]) -> list[_Search]:
    """Jobs of one kind, by the filter of the site for it or else by its name."""
    if filtered := spec.levels.get(kind):
        plain = _Search(_with(spec.newest or spec.search, filtered))
        return [_Search(_with(spec.search, filtered), one) for one in words] or [plain]
    if not spec.search:
        return []
    name = search_words(kind, spec.language)[0]
    if not spec.needs_all_words or not words:
        return [_Search(spec.search, name)]
    return [_Search(spec.search, f"{name} {one}") for one in words]


def _searches(site: JobSite, spec: _Spec, sought: Sought) -> list[_Search]:
    """The questions to a site for what somebody looks for."""
    address = spec.newest or spec.search
    asks_country = "country" in leaves_open(address + spec.search + spec.sends)
    there = sought.countries if EVERYWHERE in site.countries else site.countries
    known = [
        code for code in sought.countries if code in there and code in (spec.codes or COUNTRY_NAMES)
    ]
    countries = known if asks_country and len(known) <= _MOST_SEARCHES else []
    kinds = [level for level in LEVELS_WITH_WORDS if level in sought.levels]
    is_mixed = len(kinds) < len(sought.levels) or not kinds
    share = _MOST_SEARCHES // max(len(countries), 1) // (1 if is_mixed else len(kinds))
    words = _field_words(site, spec, sought, share)
    if is_mixed:
        searches = [_Search(spec.search, one) for one in words] or [_Search(address)]
        for kind in kinds[:_KINDS_BESIDE]:
            searches += _for_kind(spec, kind, ())
    else:
        searches = [one for kind in kinds for one in _for_kind(spec, kind, words)]
        searches = searches or [_Search(address)]
    each = product(countries or [""], dict.fromkeys(searches))
    return [replace(one, country=country) for country, one in each][:_MOST_SEARCHES]


# -- Asking ---------------------------------------------------------------------------------------


def _newest(jobs: Sequence[OpenJob], fields: Sequence[str]) -> Sequence[OpenJob]:
    """
    As many jobs of a site as one look keeps: those of the fields that are looked for first, and
    of these the newest. A few sites give every job that they have at once.
    """
    if len(jobs) <= MOST_JOBS:
        return jobs
    wanted = set(fields)

    def order(job: OpenJob) -> tuple[bool, str]:
        return not wanted.isdisjoint(fields_in(job.title).fields), job.posted_at

    return sorted(jobs, key=order, reverse=True)[:MOST_JOBS]


@dataclass(frozen=True)
class _Reading:  # pylint: disable=too-many-instance-attributes
    """How far a site is read."""

    spec: _Spec
    searches: Sequence[_Search]
    # The fields that are looked for.
    fields: tuple[str, ...]
    # Which of the searches it is at, and which part of it, from 0.
    at: int = 0
    part: int = 0
    # What the searches before had, as far as the site says it, and how many entries all had.
    before: int = 0
    found: int = 0
    # The first job of the part before: a site that has no more shows the same part again.
    last: str = ""

    @property
    def _parts(self) -> int:
        """How many parts of each search are read."""
        if not self.spec.per:
            return 1
        each = math.ceil(MOST_JOBS / len(self.searches) / self.spec.per)
        return max(1, min(each, _MOST_PARTS // len(self.searches)))

    def ask(self) -> Ask:
        """What to ask next."""
        spec, search = self.spec, self.searches[self.at]
        code = spec.codes.get(search.country, "")
        values = {
            "words": search.words,
            "country": code or (COUNTRY_NAMES[search.country][0] if search.country else ""),
            "code": search.country.lower(),
            "page": str(spec.first + self.part),
            "offset": str(spec.first - 1 + self.part * spec.per),
        }
        return Ask(
            filled(search.address, values), self._read, WANTED[spec.form.way],
            sends=_sent(spec.sends, values),
        )  # fmt: skip

    def _next(self, listed: Listed, first: str) -> _Reading | None:
        """Where to go on after a part with these jobs; None after the last one."""
        found = self.found + listed.count
        is_full = listed.count >= self.spec.per and first != self.last
        if is_full and self.part + 1 < self._parts:
            return replace(self, part=self.part + 1, found=found, last=first)
        if self.at + 1 < len(self.searches):
            before = self.before + listed.total
            return replace(self, at=self.at + 1, part=0, before=before, found=found, last="")
        if found or not self.searches[self.at].words or not self.spec.newest:
            return None
        # No word was right, or the site has changed: its newest jobs tell which of the two.
        return _Reading(self.spec, (_Search(self.spec.newest),), self.fields)

    def _read(self, answer: Answer) -> Asked | None:
        listed = jobs_in(self.spec.form, answer)
        if listed is None or not listed.count:
            if not self.part and not self.searches[self.at].words:
                return None
            listed = Listed([], 0)
        first = listed.jobs[0].url if listed.jobs else ""
        then = self._next(listed, first)
        jobs = _newest(listed.jobs if first != self.last else [], self.fields)
        is_cut = not self.spec.is_whole or len(jobs) < len(listed.jobs)
        total = self.before + (listed.total or (len(listed.jobs) if self.spec.is_whole else 0))
        return Asked(jobs, total, then.ask() if then else None, is_cut=is_cut)


def _sent(form: str, values: Mapping[str, str]) -> str:
    """What is sent to a site, with each value as a text of JSON."""
    for name, value in values.items():
        form = form.replace(f"{{{name}}}", json.dumps(value)[1:-1])
    return form


def job_site(system: str, _url: str, sought: Sought) -> Ask | None:
    """
    What to ask a site of `JOB_SITES` for the newest jobs of what is `sought`; None when
    `system` is none of them. The address is the page for people, and asked for nothing.
    """
    site = next((one for one in JOB_SITES if system == one.system), None)
    if site is None:
        return None
    if site.system == EURES:
        return eures_ask(sought)
    spec = _SPECS[site.system]
    return _Reading(spec, _searches(site, spec, sought), sought.fields).ask()
