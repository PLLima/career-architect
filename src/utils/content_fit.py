"""
Shortens a one-page resume that is still too long in its tightest layout, without a model.

Nothing is reworded: a detail or an entry is on the page, or it is not. The least relevant
goes first, one at a time, so that the page loses no more than it must.
"""

from __future__ import annotations

from collections.abc import Iterator
from dataclasses import replace
from itertools import zip_longest

from src.utils.resume_content import ResumeChoice, ResumeContent

# What a target match with more details is cut to, before only its brief text is left.
_FEWER_DETAILS = 2
# How many entries of a kind stay whatever happens; fewer when the resume had fewer.
_LEAST_LISTED = 1
_LEAST_WORK = 2
_LISTED = ("int", "award")
_WORK = ("proj", "exp")


def _kind(ref: str) -> str:
    return ref.partition("-")[0]


def _bullets(content: ResumeContent) -> dict[str, tuple[str, ...]]:
    return {entry.ref: entry.bullets for section in content.sections for entry in section.entries}


def _spare(choice: ResumeChoice, kind: str, least: int) -> list[str]:
    """The entries of a kind that may go, the least relevant first, down to `least` of them."""
    refs = [ref for ref in choice.refs if _kind(ref) == kind]
    may_go = [ref for ref in reversed(refs) if ref not in choice.target_matches]
    return may_go[: max(0, len(refs) - least)]


def shorter_choices(
    choice: ResumeChoice, content: ResumeContent, brief: ResumeContent
) -> Iterator[ResumeChoice]:
    """
    The choice with less and less on the page. `content` is what it shows now, and `brief`
    the same resume with the brief text of every entry.
    """
    shown, briefly = _bullets(content), _bullets(brief)
    targets = [ref for ref in reversed(choice.refs) if ref in choice.target_matches & shown.keys()]
    steps = [(ref, shown[ref][:_FEWER_DETAILS]) for ref in targets]
    steps += [(ref, briefly[ref]) for ref in targets]
    for ref, bullets in steps:
        if len("".join(bullets)) < len("".join(shown[ref])):
            shown = {**shown, ref: bullets}
            choice = replace(choice, bullets={**choice.bullets, ref: bullets})
            yield choice

    # Interests say least about the work, so they go before the achievements.
    listed = [ref for kind in _LISTED for ref in _spare(choice, kind, _LEAST_LISTED)]
    work = {ref for kind in _WORK for ref in _spare(choice, kind, _LEAST_WORK)}
    least_relevant = [ref for ref in reversed(choice.refs) if ref in work]
    for pair in zip_longest(listed, least_relevant):
        for gone in filter(None, pair):
            choice = replace(choice, refs=tuple(ref for ref in choice.refs if ref != gone))
            yield choice


def _titles(content: ResumeContent) -> dict[str, str]:
    """What people call each entry of a resume, by its `ref`."""
    return {
        **{line.ref: line.label for section in content.sections for line in section.lines},
        **{entry.ref: entry.title for section in content.sections for entry in section.entries},
    }


def _listed(names: list[str]) -> str:
    return " and ".join(filter(None, [", ".join(names[:-1]), names[-1]]))


def what_changed(before: ResumeContent, after: ResumeContent) -> str:
    """What a shorter resume does without, as in "leaves out Chess and says less about X"."""
    titles, bullets = _titles(before), _bullets(after)
    gone = [title for ref, title in titles.items() if ref and ref not in _titles(after)]
    cut = [titles[ref] for ref, was in _bullets(before).items() if bullets.get(ref, was) != was]
    parts = [
        f"leaves out {_listed(gone)}" if gone else "",
        f"says less about {_listed(cut)}" if cut else "",
    ]
    return " and ".join(filter(None, parts))
