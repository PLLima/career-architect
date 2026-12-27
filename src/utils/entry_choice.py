"""
What a model answers about a one-page resume: the entries to show, the most relevant first,
and the texts that no database holds.

Its answer is read in whatever form it comes, because a small local model rarely keeps to the
form it was given. What it says is another matter: the choice is kept within what one page
has room for, and a text that adds something to the facts is not used.
"""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from typing import Any

from src.prompts.strategy_rules import PageBudget
from src.utils.entry_refs import REF_PREFIXES, entries_by_ref
from src.utils.fact_checks import shortening_problem, unsourced_numbers
from src.utils.latex_formatting import extract_localized_list
from src.utils.resume_content import ResumeChoice, one_line
from src.utils.structured_llm import extract_json_object
from src.utils.summary_facts import FactSources

logger = logging.getLogger(__name__)

_WORK = ("experiences", "projects")
# A resume that is short of experience still shows this many of the ones there are.
_LEAST_EXPERIENCES = 3
_SECTION_OF = {prefix: section for section, prefix in REF_PREFIXES.items()}
_PREFIXES = "|".join(_SECTION_OF)
_REF_RE = re.compile(rf"\b(?P<prefix>{_PREFIXES})-(?P<number>\d+)\b", re.IGNORECASE)
# "project_2" and "Experience 1" where only a ref can be.
_LOOSE_REF_RE = re.compile(
    rf"\W*(?P<prefix>{_PREFIXES}|achievement)[a-z]*[-_ #]*(?P<number>\d+)\W*", re.IGNORECASE
)
# The keys of texts, in which a ref would only be talked about.
_REASON_KEYS = ("why", "reason", "rationale")
_TEXT_KEYS = frozenset({*_REASON_KEYS, "summary", "headline", "text", "bullets"})
_YES = frozenset({"true", "yes", "1", "target", "target match", "target_match"})
_INNER_OBJECT_RE = re.compile(r"\{[^{}]*\}")
_REF_KEY_RE = re.compile(r'"ref"\s*:\s*"([^"]+)"')
_BROKEN_TEXT = r'"{key}"\s*:\s*"((?:[^"\\]|\\.)*)"'

_LATEX_BOLD_RE = re.compile(r"\\(textbf|textit|emph)\{([^{}]*)\}")
_LATEX_ESCAPE_RE = re.compile(r"\\([&%#_$])")
_LIST_MARK_RE = re.compile(r"^(?:[-*•+>]|#{1,6}|\d+[.)])\s+")
# What only the plan's own marks and the notes to a model look like.
_MARKUP_RE = re.compile(r"\\|``|<!--|\[Why\?\]|\]\(|\[[A-Z][A-Z ]{3,}\]")
_PLACEHOLDER_RE = re.compile(r"[\[\]<>{}]")
_HEADLINE_BREAK_RE = re.compile(r"\s+(?:-{1,3}|–|—|\|)\s+")


class EntryChoiceError(ValueError):
    """No resume can be written from this; the text is for the user."""


UNREADABLE_ANSWER = (
    "The AI model did not say which entries to show. Generate the resume again, or switch to "
    "another model."
)
NOTHING_TO_SHOW = (
    "Your Career Database has nothing to show on a resume yet. Add your education, experiences "
    "or projects first."
)


@dataclass
class _Mention:
    """An entry the answer names, and what it says about it."""

    reason: str = ""
    is_target: bool = False
    bullets: list[Any] = field(default_factory=list)


def _ref_of(value: Any, pattern: re.Pattern[str] = _LOOSE_REF_RE) -> str:
    match = pattern.fullmatch(value) if isinstance(value, str) else None
    if match is None:
        return ""
    prefix = match["prefix"].lower()
    return f"{'award' if prefix == 'achievement' else prefix}-{int(match['number'])}"


def _section_of(ref: str) -> str:
    return _SECTION_OF[ref.partition("-")[0]]


def _mentions(value: Any) -> Iterator[tuple[str, Mapping[str, Any]]]:
    """Every entry an answer names, in its order, with what stands next to its ref."""
    if isinstance(value, str):
        yield from ((ref, {}) for part in re.split(r"[,;\s]+", value) if (ref := _ref_of(part)))
    elif isinstance(value, list):
        for item in value:
            ref = _ref_of(item)
            yield from [(ref, {})] if ref else _mentions(item)
    elif isinstance(value, Mapping):
        own = _ref_of(value.get("ref") or value.get("id"))
        if own:
            yield own, value
            return
        for key, item in value.items():
            if named := _ref_of(key):
                yield named, item if isinstance(item, Mapping) else {"why": item}
            elif key not in _TEXT_KEYS:
                yield from _mentions(item)


def _from_broken_json(answer: str) -> dict[str, Any]:
    """What can be saved of an answer that is no JSON: its whole parts, and its refs."""
    parts: list[Any] = []
    for match in _INNER_OBJECT_RE.finditer(answer):
        try:
            parts.append(json.loads(match.group()))
        except ValueError:
            continue
    # An entry that was cut in the middle still says which one it is.
    parts += _REF_KEY_RE.findall(answer)
    found: dict[str, Any] = {"entries": parts}
    if not list(_mentions(parts)):
        found["entries"] = [match.group() for match in _REF_RE.finditer(answer)]
    for key in ("summary", "headline"):
        if text := re.search(_BROKEN_TEXT.format(key=key), answer):
            found[key] = text[1].replace('\\"', '"')
    return found


def _read(answer: str) -> tuple[dict[str, _Mention], dict[str, Any]]:
    """The entries of an answer by `ref`, and the whole of it."""
    try:
        data = extract_json_object(answer)
    except ValueError:
        data = _from_broken_json(answer)
    mentions: dict[str, _Mention] = {}
    for ref, said in _mentions(data):
        mention = mentions.setdefault(ref, _Mention())
        reason = next((said[key] for key in _REASON_KEYS if isinstance(said.get(key), str)), "")
        mention.reason = mention.reason or reason
        flags = (said.get("target"), said.get("target_match"), said.get("tag"))
        mention.is_target |= any(str(flag).strip("[] ").lower() in _YES for flag in flags)
        if isinstance(said.get("bullets"), list):
            mention.bullets = said["bullets"]
    for ref, _ in _mentions(data.get("target_matches")):
        mentions[ref].is_target = True
    return mentions, data


def _plain(value: Any) -> str:
    """A model's text as the plan writes it; empty when it holds code that a page cannot show."""
    text = one_line(value) if isinstance(value, str) else ""
    text = _LATEX_BOLD_RE.sub(
        lambda match: f"{'**' if match[1] == 'textbf' else '*'}{match[2]}"
        f"{'**' if match[1] == 'textbf' else '*'}",
        text,
    )
    text = _LATEX_ESCAPE_RE.sub(r"\1", text)
    text = re.sub(r"``(.*?)''", "“\\1”", re.sub(r"(?<=\S)~(?=\S)", "\u00a0", text))
    while (unmarked := _LIST_MARK_RE.sub("", text)) != text:
        text = unmarked
    if text.count("**") % 2:
        text = text.replace("**", "")
    return "" if _MARKUP_RE.search(text) else text


@dataclass(frozen=True)
class EntryOffer:
    """What a model chooses from, and what its texts may be taken from."""

    # The data the model saw, its entries labelled, and the full data behind it.
    candidate: Mapping[str, Any]
    stored: Mapping[str, Any]
    budget: PageBudget
    sources: FactSources
    # The profile's own summary, for a summary that cannot be used.
    about: str = ""
    # Only a networking handout opens with what the person looks for.
    has_headline: bool = False

    def _offered(self, section: str) -> list[str]:
        return list(entries_by_ref(self.candidate, section))

    def _shown_work(self, named: list[str]) -> list[str]:
        """
        The projects and experiences to show, the most relevant first: those the model named,
        as many as fit, then the newest of the others, so that no page is left half empty.
        """
        most = {"projects": self.budget.projects, "experiences": self.budget.experiences}
        section_of = {ref: section for section in _WORK for ref in self._offered(section)}
        shown: list[str] = []

        def add(refs: Iterable[str], limits: Mapping[str, int]) -> None:
            for ref in refs:
                section = section_of[ref]
                count = sum(section_of[other] == section for other in shown)
                if ref not in shown and count < limits[section] and len(shown) < self.budget.work:
                    shown.append(ref)

        add((ref for ref in named if ref in section_of), most)
        add(self._offered("experiences"), {"experiences": _LEAST_EXPERIENCES})
        for section in ("projects", "experiences"):
            add(self._offered(section), most)
        return shown

    def _shown_studies(self, named: list[str]) -> list[str]:
        """Every degree under way, then those the model named, or else the latest."""
        stored = entries_by_ref(self.stored, "education")
        offered = self._offered("education")
        states = {ref: stored.get(ref, {}).get("metadata") for ref in offered}
        ongoing = [
            ref for ref, state in states.items() if isinstance(state, dict) and state.get("ongoing")
        ]
        chosen = [*ongoing, *(ref for ref in named if ref in offered)] or offered[:1]
        return list(dict.fromkeys(chosen))[: self.budget.education]

    def _shown_bullets(self, ref: str, asked: list[Any]) -> tuple[str, ...]:
        """
        The details of an entry that the model asked for by number, in their own order. One it
        shortened is used when it says the same, and shorter.
        """
        section = _section_of(ref)
        offered = entries_by_ref(self.candidate, section)[ref]
        entry = entries_by_ref(self.stored, section)[ref]
        details = extract_localized_list(entry.get("detailedDescription"), self.sources.language)
        if not offered.get("detailedDescription"):
            return ()
        texts: dict[int, str] = {}
        for item in asked:
            number = item.get("n", item.get("number")) if isinstance(item, Mapping) else item
            if not str(number).isdigit() or not 0 < int(str(number)) <= len(details):
                continue
            position = int(str(number))
            stored = one_line(details[position - 1])
            shorter = _plain(item.get("text")) if isinstance(item, Mapping) else ""
            problem = shortening_problem(stored, shorter) if shorter else "is empty"
            texts.setdefault(position, stored if problem else shorter)
        return tuple(texts[position] for position in sorted(texts))

    def _summary(self, value: Any) -> str:
        """
        The model's summary, or the stored one when a claim in it has no source; without a
        stored one, the sentences that have theirs.
        """
        text = _plain(value)
        claim = self.sources.unsupported(text) if text else "nothing"
        if not claim:
            return text
        logger.info("The summary of the answer is not used: it has no source for %s.", claim)
        return self.about or self.sources.supported_part(text)

    def _headline(self, value: Any) -> str:
        """ "SEEKING ... -- 6 MONTHS -- START: JULY 2027", without a part that nobody stated."""
        known = f"{self.sources.own}\n{self.sources.asked}"
        parts = _HEADLINE_BREAK_RE.split(_plain(value).replace("*", "").rstrip(". "))
        return " -- ".join(
            part.upper()
            for part in parts
            if part and not _PLACEHOLDER_RE.search(part) and not unsourced_numbers(part, known)
        )

    def read(self, answer: str) -> ResumeChoice | None:
        """The choice an answer makes; None when it names none of the projects and experiences."""
        mentions, data = _read(answer)
        named = list(mentions)
        work = {ref for section in _WORK for ref in self._offered(section)}
        if work and not work.intersection(named):
            return None
        shown = self._shown_work(named)
        refs = [*shown, *self._shown_studies(named)]
        for section, most in (
            ("achievements", self.budget.achievements),
            ("interests", self.budget.interests),
        ):
            offered = self._offered(section)
            refs += [*filter(offered.__contains__, named)][:most] or offered[:most]
        return self._choice(refs, shown, mentions, data)

    def read_kept(self, answer: str, kept: Sequence[str]) -> ResumeChoice:
        """
        The choice when the entries are `kept` ones, all of them: their projects and
        experiences in the order of the answer, and those it does not name at the end.
        """
        mentions, data = _read(answer)
        work = [ref for ref in kept if _section_of(ref) in _WORK]
        shown = list(dict.fromkeys([*filter(work.__contains__, mentions), *work]))
        refs = [*shown, *(ref for ref in kept if ref not in work)]
        if not any(_section_of(ref) == "interests" for ref in refs):
            # The earlier resume had no place for them, and this one may.
            refs += self._offered("interests")[: self.budget.interests]
        return self._choice(refs, shown, mentions, data)

    def _choice(
        self,
        refs: list[str],
        work: list[str],
        mentions: Mapping[str, _Mention],
        data: Mapping[str, Any],
    ) -> ResumeChoice:
        """What the answer says about `refs`; `work` are its projects and experiences."""
        targets = [ref for ref in work if mentions.get(ref, _Mention()).is_target] or work[:1]
        targets = targets[: self.budget.target_matches]
        known = f"{self.sources.own}\n{self.sources.asked}"
        reasons = {ref: _plain(mentions[ref].reason) for ref in refs if ref in mentions}
        bullets = {
            ref: self._shown_bullets(ref, mentions[ref].bullets)
            for ref in targets
            if ref in mentions
        }
        return ResumeChoice(
            refs=tuple(refs),
            target_matches=frozenset(targets),
            reasons={
                ref: reason
                for ref, reason in reasons.items()
                if reason and not unsourced_numbers(reason, known)
            },
            bullets={ref: texts for ref, texts in bullets.items() if texts},
            headline=self._headline(data.get("headline")) if self.has_headline else "",
            summary=self._summary(data.get("summary")),
        )
