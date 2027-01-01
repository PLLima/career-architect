"""
The title of a job without what a list writes into it although it is shown next to it: the kind
of job, the place, the company, "H/F", the length and the level of study.

"Stage - Ingénieur /e Développement C# / React - Défense & Sécurité - Toulouse H/F" is
"Ingénieur/e Développement C# / React - Défense & Sécurité". What a list says stays stored, and
nothing is left out that a person could not read elsewhere: a year, or a place that the list does
not name, stays. This needs no model.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator, Sequence
from dataclasses import dataclass
from functools import lru_cache
from typing import Final

from src.utils.capitals import in_small_letters, is_shouted, words_of
from src.utils.company_names import company_key
from src.utils.job_levels import (
    EVERY_LEVEL,
    JobLevel,
    kind_named_at,
    levels_of,
    without_kinds,
)
from src.utils.job_places import is_remote, names_only_places, where_is
from src.utils.job_terms import starts_in, terms_in_lines, without_terms
from src.utils.latex_formatting import nfkd_key
from src.utils.places import place_key

# "H/F", "(m/w/d)", "F/H/X", "m|w|d", "(all genders)"
_GENDERS: Final = re.compile(
    r"\s*[(\[]\s*(?:all genders?|alle geschlechter|gn|mwd|wmd|mfd"
    r"|[mwfd](?:\s?[/|*,-]\s?[a-zžż*]){1,4}|[hf](?:\s?[/|*,-]\s?[a-z*]){1,3}"
    r"|[kv]\s?/\s?m(?:\s?/\s?[a-z]){0,2})\s*[)\]]"
    r"|(?<![\w&/])(?:(?:[hf]\s+)?(?:h\s?/\s?f|f\s?/\s?h|m\s?/\s?f|f\s?/\s?m|m\s?/\s?w|w\s?/\s?m"
    r"|m\s?/\s?v|v\s?/\s?m|k\s?/\s?m|m\s?/\s?k|m\s?/\s?ž|m\s?\|\s?w|w\s?\|\s?m|m\s?\*\s?w"
    r"|h-f(?=\s*$)|f-h(?=\s*$))(?:\s?[/|*]\s?(?:d|x|i|n|nb|div|gn|\*)\.?\+?){0,2})(?![\w/])",
    re.IGNORECASE,
)
# "Ingénieur /e", "Développeur /euse"
_LOOSE_ENDING: Final = re.compile(
    r"(?<=[a-zé]) ?/ ?(?=(?:e|se|ne|re|le|euse|rice|trice|ière|ère|ive|in|innen)(?!\w))"
)
# In English, "Stage Technician" is a job at a theater.
_FRENCH_STAGE: Final = re.compile(
    r"stage(?= \d+\s?(?:mois|semaines|m)\b| (?:test|technicien|syst[èe]me|structure|production"
    r"|produit|direct|design|manage|ing[ée]nieur|compagnon)\w*.*(?:[éèêàçù]|ion|eur|\bde\b))",
    re.IGNORECASE,
)
# "Stage 2027" is no part of a rocket either.
_STAGE_OF_YEAR: Final = re.compile(r"^\W*stage(?=\W*20\d\d\W*$)", re.IGNORECASE)
# "Conception d'Un Outil"
_LARGE_ARTICLE: Final = re.compile(r"(?<=\b[dlDL]['’])Une?(?!\w)")
_STUDIES: Final = re.compile(
    r"(?:niveau\s+)?bac\s?\+\s?\d(?:\s?(?:[/,àa-]|ou|et)\s?(?:bac)?\s?\+?\s?\d)*|(?:niveau )?"
    r"(?:master|licence|m|bachelor)\s?[12](?:\s?[/,-]\s?[12])*(?!\w)|\d ?(?:e|ème|eme|a|ère)\s"
    r"ann[ée]e|(?:niveau|level of study|dipl[ôo]me)(?!\w)",
    re.IGNORECASE,
)
_REFERENCE: Final = re.compile(
    r"(?:(?:ref|réf|req|id|job|n°|nr)[.:\s#-]*)?(?:[a-z]{0,4}[-_ ]?)?\d[\d_/-]{3,}[a-z]{0,2}"
    r"|(?:ref|réf|req)[.:\s#-]+[\w/-]+|(?:job |req )?id\s?[:#]\s?[\w/-]+",
    re.IGNORECASE,
)
_YEAR: Final = re.compile(r"(?<!\d)20[2-3]\d(?:\s?[-/]\s?(?:20)?[2-3]\d)?(?!\d)")
_LENGTH: Final = re.compile(
    r"(?:(?:d['’]une dur[ée]e )?(?:de|for|von|di|of)\s)?(?<![\w.,])\d{1,2}(?:\s?(?:-|à|to|bis)\s?"
    r"\d{1,2})?[\s-]?(?:m|mois|months?|monate?n?|meses|mesi|semaines|weeks)(?!\w)",
    re.IGNORECASE,
)
_BEFORE_COMMA: Final = re.compile(r"\s+,\s*")
# Brackets with what is in them, and the marks between the parts of a title.
_SPLIT: Final = re.compile(
    r"((?<!\S)[(\[][^()\[\]]*[)\]]|\s+[-–—|·•:]+\s+|\s*[|•]\s*"
    r"|(?<=\w)[-–—:]\s+(?!(?:und|and|et|or|oder|och|og|en|y|e|i|ja|és|&|/)\s)|\s+[-–—](?=\w))"
)
# "Ingénieur(e)" is one word: its brackets are other signs while a title is taken apart.
_IN_WORD: Final = re.compile(r"(?<=\w)\(([\w.·/-]{1,8})\)")
_HELD: Final = str.maketrans({"\ue000": "(", "\ue001": ")"})
_MARKS: Final = " \t-–—|·•:,;/&_*"
# Enclosing quotes around a whole title or part (straight, curly, French guillemets, CJK).
_QUOTE_PAIRS: Final = (
    ('"', '"'), ("'", "'"), ("«", "»"), ("«", "”"), ("«", '"'),
    ("“", "”"), ("‘", "’"), ("„", "“"), ("„", "”"), ("「", "」"), ("『", "』"),
)  # fmt: skip
# Generic role words that may appear both before and after a comma without being a duplicate team.
_GENERIC_ROLE: Final = words_of(
    "engineer developer manager director analyst specialist associate lead intern consultant"
    " technician coordinator officer architect scientist researcher assistant ingenieur developpeur"
    " responsable charge consultant technicien analyste"
)
# What a card says about the kind of a job; "unclear" is no such thing.
_SHOWN_KINDS: Final[tuple[JobLevel, ...]] = tuple(one for one in EVERY_LEVEL if one != "unclear")
_LENGTH_AT_END: Final = re.compile(rf"\s+(?:{_LENGTH.pattern})$", re.IGNORECASE)
_OR: Final = re.compile(r"(?:\s(?:oder|ou|or|o|and|und|et|of|e)\s|\s?/\s?)", re.IGNORECASE)
# With the name of a town or a region.
_NEAR: Final = words_of(
    "area arrondissement based bei city county de del di do du en gr greater hq im in la le"
    " les location metro metropolitan near of office province raum region région remote site"
    " standort state the und et and e y y"
)
# Between a kind of job and what it is about.
_ABOUT: Final = re.compile(
    r"\s*(?:[-–—:|]\s*|(?:de\s)?(?:en|pour|dans|as an?|als|im bereich|in der|im|in|for|em|para"
    r"|come)"
    r"\s+(?!charge|cours)(?:(?:le|la|les|une?|the|der|die|das|den)\s|l['’])?)?",
    re.IGNORECASE,
)
_JOINS: Final = re.compile(
    r"(?:de|du|des|d['’]|of|von|zur|zum|a|à|au|aux|and|et|or|ou|und|oder|&|/)"
)
_SAY_NOTHING: Final = words_of(
    "a da als an and au aux d das de del den der des di die do du e ein eine em en et f fin"
    " for h i im in joint l la le les m m1 m2 mit mois niveau o of or ou par pfe pour sur the"
    " und une un von w with x y zu zum zur etudes etude program programme position job jobs"
    " offre offer poste emploi stelle semestre semester long duree start starts starting debut"
    " opportunity opportunities profesionales professionnel professionnelle"
)
_LEAST_WORDS: Final = 2
# In front of these, a part of a title is not the beginning, and not one of several words.
_APART: Final = ("-", "–", "—", "|", "(")


@dataclass
class _Part:
    """A part of a title, with the mark before it: "-", "|", or "(" for one in brackets."""

    before: str
    text: str


def _words_in(text: str) -> list[str]:
    return [
        word for word in re.findall(r"[^\W_]+[+#]*", nfkd_key(text))
        if word not in _SAY_NOTHING and not word.isdigit()
    ]  # fmt: skip


def _phrase_words(text: str) -> tuple[str, ...]:
    return tuple(re.findall(r"[^\W_]+[+#]*", nfkd_key(text)))


def _contains_phrase(whole: tuple[str, ...], part: tuple[str, ...]) -> bool:
    """Whether `part` appears as a contiguous word sequence inside `whole`."""
    size = len(part)
    if size == 0 or size > len(whole):
        return False
    return any(whole[at:at + size] == part for at in range(len(whole) - size + 1))


def _is_redundant_phrase(candidate: str, others: Sequence[str], *, allow_single: bool) -> bool:
    """Whether `candidate` repeats a phrase already stated in one of `others`."""
    words = _phrase_words(candidate)
    if not words:
        return False
    for other in others:
        other_words = _phrase_words(other)
        if words == other_words:
            return True
        if len(words) >= 2 and _contains_phrase(other_words, words):
            return True
        if allow_single and len(words) == 1:
            word = words[0]
            if len(word) >= 5 and word not in _GENERIC_ROLE and word in other_words:
                return True
    return False


def _is_balanced_wrap(text: str, opener: str, closer: str) -> bool:
    """Whether `opener` at index 0 closes only at the very last character."""
    if not (len(text) >= 2 and text[0] == opener and text[-1] == closer):
        return False
    inner = text[1:-1]
    if opener == closer:
        return opener not in inner
    depth = 0
    for index, char in enumerate(text):
        if char == opener:
            depth += 1
        elif char == closer:
            depth -= 1
            if depth == 0 and index < len(text) - 1:
                return False
    return depth == 0


def _unquote(text: str) -> str:
    """Strip quote marks that enclose the whole text (or its subject after a leading kind)."""
    cleaned = text.strip()
    changed = True
    while changed and len(cleaned) >= 2:
        changed = False
        for opener, closer in _QUOTE_PAIRS:
            if _is_balanced_wrap(cleaned, opener, closer):
                cleaned = cleaned[1:-1].strip()
                changed = True
                break
    # Also unwrap a quoted subject right after a leading kind: 'Stage "Subject"' -> 'Stage Subject'.
    if count := _kind_before(cleaned):
        prefix, tail = cleaned[:count].rstrip(), cleaned[count:].lstrip()
        unwrapped = _unquote(tail) if tail != cleaned else tail
        if unwrapped != tail and unwrapped:
            return f"{prefix} {unwrapped}"
    return cleaned


def without_genders(title: str) -> str:
    """A title without "H/F", "(m/w/d)" and the like, which say nothing about the job."""
    return " ".join(_GENDERS.sub(" ", title).split())


def _parts_of(title: str) -> list[_Part]:
    parts: list[_Part] = []
    before = ""
    for at, piece in enumerate(_SPLIT.split(title)):
        said = piece.strip()
        if at % 2 and said[:1] in ("(", "["):
            parts.append(_Part(said[0], said[1:-1].strip()))
            before = ""
        elif at % 2:
            before = said or "-"
        elif said:
            parts.append(_Part(before, said))
    return parts


def _joined(parts: Iterable[_Part]) -> str:
    text = ""
    for part in parts:
        said, before = part.text, part.before
        if before in ("(", "["):
            said, before = f"({said})" if before == "(" else f"[{said}]", ""
        elif not text:
            said, before = said.lstrip(_MARKS), ""
        if before in ("–", "—"):
            before = "-"
        space = "" if not text or before == ":" or said[:1] in "!?.,;" and not before else " "
        text += space + (f"{before} " if before else "") + said
    return text.strip(_MARKS)


class _Title:
    """One title, and what is shown next to it."""

    def __init__(self, companies: tuple[str, ...], places: tuple[str, ...]) -> None:
        self._companies = [key for key in map(company_key, companies) if key]
        self._where = {(one.country, one.region) for one in where_is(places)}
        self._is_remote = is_remote(places)
        self._named = {place_key(re.sub(r"[-,].*| ", "", place)) for place in places}
        self._named |= {place_key(place.replace("-", " ")) for place in places}

    def _is_shown_place(self, text: str) -> bool:
        """Whether a text is a place in the same region as one that the card shows."""
        is_named = place_key(text.replace("-", " ")) in self._named
        if is_named or self._is_remote and is_remote([text]):
            return True
        pieces = [piece for piece in re.split(r"\s*[/;&]\s*|\s+\d{2,5}$", text) if piece.strip()]
        named = [place_key(piece.replace("-", " ")) in self._named for piece in pieces]
        if len(pieces) > 1 and any(named):
            # "Le Plessis-Robinson/Rungis"
            return True
        found = [where_is([piece]) for piece in pieces]
        if not found or not all(found):
            return False
        # "Austin, TX": two capitals are the short form of a part of the country.
        words = re.findall(r"[^\W_]+", nfkd_key(re.sub(r"\b[A-Z]{2,3}\b", " ", text)))
        return names_only_places([one for one in words if not one.isdigit()], _NEAR) and all(
            any(one.country == country and one.region in ("", region)
                for country, region in self._where)
            for ones in found for one in ones
        )  # fmt: skip

    def _is_company(self, text: str, *, with_branch: bool) -> bool:
        """Whether a text is the company, or one of its parts: "Theodo Data & AI"."""
        key = company_key(text)
        return any(
            "".join(key) == "".join(one)
            for one in self._companies
        ) or with_branch and any(
            one in (key[:len(one)], key[-len(one):]) for one in self._companies
        )

    def says_nothing_new(self, part: _Part, *, with_kind: bool) -> bool:
        """Whether everything in a part of a title is shown next to it."""
        text = part.text
        if re.fullmatch(r"[IVX]+", text):
            # "Analyst - II"
            return False
        if not text.strip(_MARKS) or self._is_shown_place(text):
            return True
        if self._is_company(text, with_branch=part.before in _APART):
            return True
        return self._is_told(text, with_kind=with_kind)

    def _is_told(self, text: str, *, with_kind: bool) -> bool:
        plain = _STUDIES.sub(" ", _LENGTH.sub(" ", text))
        if not with_kind:
            plain = _STAGE_OF_YEAR.sub(" ", plain)
        plain = nfkd_key(plain) if with_kind else without_terms(without_kinds(plain, _SHOWN_KINDS))
        plain = _REFERENCE.sub(" ", plain)
        return not _words_in(plain) or self._is_shown_place(plain.strip(_MARKS))

    def without_glued_tail(self, title: str) -> str:
        """Cut off a list's own place and department glued right after H/F or F/H."""
        for match in _GENDERS.finditer(title):
            before = title[:match.start()].strip(_MARKS)
            after = title[match.end():].strip()
            if not (before and after):
                continue
            lead = re.split(r"\s{2,}|\s[-–—|]\s", after, maxsplit=1)[0]
            first_chunk = lead.split(",", 1)[0].strip()
            is_known = place_key(first_chunk.replace("-", " ")) in self._named
            if first_chunk and (is_known or self._is_shown_place(first_chunk)):
                return title[:match.end()]
        return title

    def without_ends(self, text: str, *, with_kind: bool) -> str:
        """
        A part without what is shown behind its last commas, such as "Uganda", without a
        kind of job in front of its first one, and without trailing repeated phrases.
        """
        listed = re.split(r",\s+", text)
        while len(listed) > 1 and any((
            self._is_shown_place(listed[-1]),
            self._is_told(listed[-1], with_kind=with_kind),
            _is_redundant_phrase(listed[-1], listed[:-1], allow_single=True),
        )):
            listed.pop()
        while len(listed) > 1 and listed[0] and self._is_told(listed[0], with_kind=with_kind):
            listed.pop(0)
        return ", ".join(listed)


def _kind_before(text: str) -> int:
    found = _FRENCH_STAGE.match(text)
    return kind_named_at(text) or (found.end() if found else 0)


def _without_kind_around(text: str, *, at_end: bool) -> str:
    """A part of a title without a kind of job at its beginning or end: "Stage Data Engineer"."""
    left = text.strip()
    while count := _kind_before(left):
        # "Stagiair(e)", with its brackets as they are held
        rest = re.sub(r"^\ue000\w+\ue001", "", left[count:]).lstrip(" .)")
        if rest.startswith("("):
            break
        for told in (_STUDIES, _LENGTH):
            rest = told.sub("", rest, count=1).lstrip() if told.match(rest) else rest
        rest = rest[_ABOUT.match(rest).end():]  # type: ignore[union-attr]
        if rest.startswith("/"):
            rest = rest[1:].lstrip()
        if (again := re.match(r"(?:de|d['’])\s?(?=fin d|pfe|c[ée]sure)", rest, re.IGNORECASE)):
            rest = rest[again.end():]
        elif _JOINS.match(f"{rest} ") and re.match(rf"{_JOINS.pattern}(?:\s|(?<=['’]))", rest):
            return left
        # "Duales Studium Informatik oder Ausbildung Fachinformatiker"
        if any(_kind_before(rest[one.end():]) for one in _OR.finditer(rest)):
            break
        if not rest or not (_kind_before(rest) or _words_in(rest)):
            break
        left = rest
    while at_end and (count := kind_named_at(left, at_end=True)):
        rest = left[:-count].rstrip(_MARKS + "(")
        ends_open = re.search(r"(?:^|\s)(?:de|of|the|for|en|as|an?)$", rest)
        if ends_open or len(_words_in(rest)) < _LEAST_WORDS:
            break
        left = rest
    return left


def _leading_time(text: str) -> str:
    """A part without the time it begins with: "Summer 2027 Software Engineering"."""
    found = re.match(r"(?:[^\W\d]+\s)?20[2-3]\d[\s:–-]+(?=\w)", text)
    return text[found.end():] if found and starts_in(found[0]) else text


def _tidied(text: str) -> str:
    plain = _LOOSE_ENDING.sub("/", _LARGE_ARTICLE.sub(lambda one: one[0].lower(), text))
    if is_shouted(plain) and len(_words_in(plain)) > 1:
        plain = in_small_letters(plain)
    return _unquote(" ".join(plain.split()))


def _dedup_parts(parts: list[_Part]) -> list[_Part]:
    """Drop parts whose whole phrase is already contained in another kept part."""
    kept: list[_Part] = []
    for index, part in enumerate(parts):
        if part.before in ("(", "["):
            kept.append(part)
            continue
        others = [
            other.text
            for pos, other in enumerate(parts)
            if pos != index and other.before not in ("(", "[")
        ]
        if others and _is_redundant_phrase(
            part.text, others, allow_single=index in (0, len(parts) - 1)
        ):
            # When two parts are identical, keep the first one.
            earlier = [other.text for other in kept if other.before not in ("(", "[")]
            if _phrase_words(part.text) in {_phrase_words(one) for one in earlier}:
                continue
            if not any(_phrase_words(part.text) == _phrase_words(one) for one in others):
                continue
        kept.append(part)
    return kept


def _kept(parts: Sequence[_Part], about: _Title, *, with_kind: bool) -> Iterator[_Part]:
    cleaned: list[_Part] = []
    for part, following in zip(parts, [*parts[1:], None], strict=True):
        if about.says_nothing_new(part, with_kind=with_kind):
            continue
        text = part.text
        if part.before not in ("(", "["):
            text = about.without_ends(text, with_kind=with_kind)
            if not with_kind:
                is_end = following is None or following.before not in ("(", "[", "")
                text = _leading_time(_without_kind_around(text, at_end=is_end))
            text = _LENGTH_AT_END.sub("", text)
        tidied = _tidied(text)
        if tidied:
            cleaned.append(_Part(part.before, tidied))
    yield from _dedup_parts(cleaned)


@lru_cache(maxsize=20_000)
def short_title(
    title: str,
    companies: tuple[str, ...] = (),
    places: tuple[str, ...] = (),
    *,
    with_kind: bool = False,
) -> str:
    """
    A title without what is shown next to it, which are the names of the company and its group,
    the places and, unless it is asked for, the kind of job. A title that would lose its meaning
    stays as it is.
    """
    about = _Title(companies, places)
    plain = without_genders(about.without_glued_tail(title)).removesuffix(" .")
    plain = _unquote(plain.strip(_MARKS).rstrip(_MARKS + "("))
    plain = _BEFORE_COMMA.sub(", ", plain)
    if not _words_in(plain):
        return title
    if is_shouted(plain, least=5 if len(_words_in(plain)) > 1 else 7):
        plain = in_small_letters(plain)
    parts = _parts_of(_IN_WORD.sub("\ue000\\1\ue001", plain))
    # Two kinds, such as "Stage ou alternance", are more than a card shows.
    ways = (True,) if with_kind or len(levels_of(title)) > 1 else (False, True)
    tried = (_unquote(_joined(_kept(parts, about, with_kind=way))) for way in ways)
    # One word is little without the kind of job: "Marketing Intern", but "Koch".
    names_kind = without_kinds(plain, _SHOWN_KINDS) != plain
    least = _LEAST_WORDS if names_kind else 1
    short = next((one for one in tried if len(_words_in(one)) >= least), _unquote(_joined(parts)))
    short = _unquote(short.translate(_HELD))
    years = [one for one in _YEAR.findall(title) if one not in short]
    if years and not terms_in_lines(title, ()).starts:
        short = f"{short} ({years[0]})"
    return short[:1].upper() + short[1:] if short[:2].islower() else short
