"""
For whom a job is: an internship, an apprenticeship, a job for graduates, or any other one.

Its title says so, or the kind of contract next to it, in the languages in which jobs are
offered in Europe and the Americas. The words are tricky: "Internal Audit", "Stage 0 Welder" and
"Campus Recruiter" are no internships. A title that only hints at students or beginners is
`unclear`, and never left out without a look at the text.
"""

from __future__ import annotations

import re
from typing import Final, Literal, get_args

JobLevel = Literal["internship", "apprenticeship", "graduate", "regular", "unclear"]
# What a person can look for. `unclear` always passes, and says so.
ChosenLevel = Literal["internship", "apprenticeship", "graduate", "regular"]
CHOSEN_LEVELS: Final[tuple[ChosenLevel, ...]] = get_args(ChosenLevel)


def _any_of(*forms: str) -> re.Pattern[str]:
    return re.compile(rf"(?<!\w)(?:{'|'.join(forms)})(?!\w)", re.IGNORECASE)


# People who look after interns and students, and buildings that are called a campus.
_ABOUT_THEM = _any_of(
    r"(?:interns?|internships?) program(?:me)?s? (?:manager|lead|coordinator|specialist)",
    (
        r"(?:campus|university|universities|early[ -](?:careers?|talents?)|graduates?|ph\.?d|"
        r"students?|interns?|internships?)\b.{0,40}?\b(?:recruit\w*|sourc\w+|talent acquisition|"
        r"partnerships?|relations|ambassadors? manager)"
    ),
    r"campus (?:planning|infrastructure|facilit\w+|operations|security|construction|services)",
    (
        r"(?:recruit\w*|recrut\w*)\b.{0,30}\b(?:campus|university|universit[ée]s?|[ée]coles|"
        r"ph\.?ds?|graduates?|students?|interns?)"
    ),
    r"academy recruit\w*",
)
# "Stage" is an internship in French, Dutch and Italian, and a part of a rocket, a theater or the
# life of a company in English.
_STAGE = (
    r"(?<!early )(?<!early-)(?<!late )(?<!late-)(?<!growth )(?<!growth-)(?<!seed )(?<!multi-)"
    r"(?<!second )(?<!first )(?<!upper )(?<!on )(?<!on-)(?<!any )(?<!all )(?<!mid-)"
    r"stages?(?![ -]?(?:\d|[ivx]+\b|manag|hand|system|structur|light|produc|technic|direct|test"
    r"|engineer\b|separat|company|compani|startup|design|set))"
)
_LEVEL_WORDS: Final[tuple[tuple[JobLevel, re.Pattern[str]], ...]] = (
    (
        "internship",
        _any_of(
            r"interns?", r"internships?", _STAGE, r"stagiaires?", r"stagiair", r"c[ée]sures?",
            r"off[ -]?cycle", r"gap[ -]year", r"summer (?:analyst|associate)s?",
            r"(?:industrial|student|summer|year(?:[ -]long)?|\d+[ -]months?) placements?",
            r"placements? (?:students?|year)", r"co-?ops?", r"praktik(?:um|a|ant\w*)",
            r"praktikant(?:in|:in|\*in|/in)?", r"pflichtpraktikum", r"est[áa]gios?",
            r"estagi[áa]ri[oa]s?", r"tirocini[oa]", r"tirocinante", r"pr[áa]cticas",
            r"becari[oa]s?",
            r"pasant[ií]as?", r"pasantes?", r"fin d['’][ée]tudes", r"pfe", r"praktyk(?:i|ant\w*)",
        ),
    ),
    (
        "apprenticeship",
        _any_of(
            r"apprentices?(?:hips?)?", r"apprenti(?:e|s|es|\(e\)|\.e|·e)?", r"apprentissages?",
            r"altern(?:ances?|ant(?:e|s|es|\(e\)|\.e|·e)?)", r"contrat pro(?:fessionnalisation)?",
            r"ausbildung\w*", r"azubis?", r"duales? studi\w+", r"jovem aprendiz", r"werkend leren",
        ),
    ),
    (
        "graduate",
        _any_of(
            r"(?:new|recent|young|university|college)[ -]grad(?:uate)?s?", r"graduates?", r"grads?",
            r"trainees?(?:ship)?", r"early[ -]careers?", r"entry[ -]level", r"juniors?", r"jr\.?",
            r"jeunes? dipl[ôo]m[ée](?:s|e|es)?", r"nouvellement dipl[ôo]m[ée]s?",
            r"premier emploi", r"rotational program(?:me)?", r"ph\.?ds?", r"docto(?:ral|rat)\w*",
            r"postdocs?", r"rec[ée]m[ -]formad[oa]s?", r"berufseinsteiger\w*", r"absolvent\w*",
        ),
    ),
    (
        "unclear",
        _any_of(
            r"students?", r"[ée]tudiant(?:e|s|es)?", r"estudantes?", r"werkstudent\w*",
            r"studentische\w*", r"campus", r"early[ -]talents?", r"fellows?(?:hips?)?",
            r"talent (?:pool|community)", r"academy", r"(?:master'?s?|bachelor'?s?)[ -]thesis",
            r"masterarbeit", r"spring weeks?", r"(?:insight|discovery|open|sneak peek)"
            r" (?:day|week|program(?:me)?)s?", r"stud\.", r"candidature spontan[ée]e",
            r"spontaneous application", r"open application", r"interest form",
            # A job that begins in a certain year is mostly one for students or graduates.
            r"20(?:2[6-9]|3\d)", r"['’]2[6-9](?:/['’]?2[7-9])?",
        ),
    ),
)  # fmt: skip
# A French contract for graduates abroad. In small letters it is a word like any other.
_VIE = re.compile(r"(?<!\w)V\.?I\.?E\.?(?!\w)")
# Nobody begins with these, whatever year the title names.
_EXPERIENCED = _any_of(
    r"senior", r"sr\.?", r"staff\+?", r"principal", r"lead", r"head", r"director", r"vp",
    r"vice president", r"chief", r"experienced", r"confirm[ée]e?s?", r"exp[ée]riment[ée]e?s?",
    r"s[êe]nior", r"pleno", r"manager", r"responsable", r"directeur", r"directrice",
)  # fmt: skip
_PERMANENT = _any_of(r"cdi", r"permanent", r"unbefristet\w*")
_FULL_TIME = _any_of(r"full[ -]?time", r"cdi", r"permanent")
# What the text of a job says about it when its title does not.
_IN_TEXT = _any_of(
    r"(?:this|our|the|summer|\d+[ -](?:week|month)s?) internships?(?: program(?:me)?)?",
    r"as an intern", r"our interns", r"interns (?:will|work|join|are)",
    r"(?:ce|notre|un|votre) stage", r"en stage", r"stage de \d+", r"stage conventionn[ée]",
    r"this (?:off-cycle|co-?op|placement)", r"(?:este|nosso|o) est[áa]gio", r"das praktikum",
)  # fmt: skip
_TEXT_CHARS = 6_000


def _named_in(text: str) -> tuple[JobLevel, ...]:
    """The levels that a title or a kind of contract names, without `regular`."""
    plain = _ABOUT_THEM.sub(" ", text)
    named: list[JobLevel] = [level for level, words in _LEVEL_WORDS if words.search(plain)]
    if _VIE.search(plain):
        named.append("graduate")
    if "internship" in named:
        # "Graduate Engineer Internship", "Campus Researcher (Intern)", "PhD Intern"
        return tuple(level for level in named if level in {"internship", "apprenticeship"})
    if "graduate" in named or "apprenticeship" in named:
        return tuple(level for level in named if level != "unclear")
    return tuple(named)


def levels_of(title: str, contract: str = "", department: str = "") -> tuple[JobLevel, ...]:
    """
    For whom a job is, as its title says, then its kind of contract, and then its department.
    It can be for several: "Stage ou alternance".
    """
    named = _named_in(title)
    if "internship" in named or "apprenticeship" in named:
        return named
    if by_contract := _named_in(contract):
        if by_contract != ("unclear",):
            return by_contract
        named = named or by_contract
    if "graduate" in named:
        return ("graduate",)
    # "Candidature spontanée" with a permanent contract
    if _EXPERIENCED.search(title) or _PERMANENT.search(contract):
        return ("regular",)
    if named and _FULL_TIME.search(title):
        # "Campus Quantitative Trader (Full-Time)"
        return ("graduate",)
    named = named or _named_in(department)
    # "Students & Graduates" is the name of a part of a company, and not of one level.
    return ("unclear",) if named and not _named_in(title) else named or ("regular",)


def level_in_text(levels: tuple[JobLevel, ...], text: str) -> tuple[JobLevel, ...]:
    """The levels of a job once its text is known, which settles many of the unclear ones."""
    if levels == ("unclear",) and _IN_TEXT.search(text[:_TEXT_CHARS]):
        return ("internship",)
    return levels
