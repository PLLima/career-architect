"""
Whether the text of a page looks like the posting of a job. What a posting says differs from one
to the next, but its headings and facts are alike: the tasks, the profile, the contract, the
reference, and how to apply. A page about working at a company has few of them.

It was set on 25 real postings and 21 real pages of the other kind, and was right about 53 of 55
others (December 28, 2026). It is no more than a hint: the person decides what a page is for.
"""

from __future__ import annotations

import re
from urllib.parse import urlsplit

from src.utils.job_lists import names_a_job
from src.utils.job_sites import is_job_page

# A heading or a fact is a line of its own, and no sentence.
_MAX_LINE = 90
_AROUND = re.compile(r"^[\s*•#–-]+|[\s:*•–.!?-]+$")
_OF_THE_JOB = r"(?:the|this|your) (?:role|job|position|opportunity|mission)"
_TASKS = re.compile(
    r"(?:(?:key|main|your|core) )*(?:job )?(?:responsibilities|duties|tasks|missions?)"
    r"|what you(?:['’]ll| will)(?: be)? (?:do(?:ing)?|work(?:ing)? on|own)"
    rf"|(?:about )?{_OF_THE_JOB}"
    r"|(?:(?:job|role|position) )?description|(?:job|role|position) (?:summary|overview|purpose)"
    r"|(?:(?:vos|tes|les|nos) )?(?:principales )?(?:missions?|responsabilit[ée]s|t[âa]ches)"
    r"(?: principales)?|(?:description|descriptif) (?:du|de l['’]) ?(?:poste|offre|mission|stage)"
    r"|(?:(?:deine|ihre) )?aufgaben|das (?:machst|erwartet) .*"
    r"|(?:responsabilidades|atribui[çc][õo]es|funciones|tareas)|descri[çc][ãa]o da vaga"
    r"|sobre a vaga",
    re.IGNORECASE,
)
_WANTED = r"(?:qualifications?|requirements?|skills?|experience|criteria)"
_PROFILE = re.compile(
    rf"(?:(?:minimum|basic|preferred|required|key|desired|essential|job) )*{_WANTED}"
    rf"(?: (?:and|&) {_WANTED})?|who you are|about you|your (?:profile|skills|background)"
    r"|what (?:we['’]re|we are) looking for|what you(?:['’]ll| will)? (?:need|bring|have)"
    r"|you (?:have|are|bring|might|may) .*|nice to have|must have|ideal candidate"
    r"|(?:(?:votre|ton|le) )?(?:profil|comp[ée]tences|qualifications)"
    r"(?: (?:recherch|requis|attendu|souhait|du candidat).*)?|(?:dein|ihr) profil"
    r"|das bringst .*|anforderungen|qualifikation(?:en)?|requisitos|perfil|qualifica[çc][õo]es",
    re.IGNORECASE,
)
_APPLY = re.compile(
    r"apply(?: now| online| (?:to|for) .*)?|(?:how to|easy) apply|submit (?:your )?application"
    r"|postuler.*|je postule|candidater.*|(?:jetzt |hier )?bewerben.*|candidat(?:ar|e)-se.*"
    r"|aplicar.*",
    re.IGNORECASE,
)
_OFFER = re.compile(
    r"(?:benefits?|perks|compensation|salary|avantages|benef[íi]cios)\b.*|(?:what )?we offer"
    r"|pay (?:range|transparency).*|why join .*|(?:ce que )?nous (?:vous )?(?:offrons|proposons)"
    r"|(?:das|was) (?:bieten )?wir (?:dir |ihnen )?(?:bieten)?|o que oferecemos",
    re.IGNORECASE,
)
# What only a posting says about itself.
_FACTS = re.compile(
    r"(?:job|requisition|req|reference|posting|position)[ -]?(?:id|number|no|ref(?:erence)?)\b.*"
    r"|r[ée]f(?:[ée]rence)?\b.*\d.*|(?:employment|contract|job|position) type\b.*"
    r"|type (?:de contrat|d['’]emploi)\b.*|(?:date )?(?:posted|published)(?: on| date)?\b.*"
    r"|publi[ée]e? le .*|(?:application |closing )(?:deadline|date)\b.*|vertragsart\b.*"
    r"|cdi|cdd|full[- ]time|part[- ]time|temps (?:plein|partiel)|vollzeit|teilzeit"
    r"|tempo integral|contract: .*|contrat\b.{0,40}",
    re.IGNORECASE,
)


def looks_like_posting(text: str, url: str) -> bool:
    """Whether `text`, from the page at `url`, has the signs of the posting of one job."""
    if is_job_page(urlsplit(url)):
        return True
    lines = {_AROUND.sub("", line) for line in text.splitlines() if len(line) < _MAX_LINE}

    def has(form: re.Pattern[str]) -> bool:
        return any(form.fullmatch(line) for line in lines)

    if has(_FACTS) or (has(_TASKS) and has(_PROFILE)):
        return True
    return names_a_job(url) and any(map(has, (_TASKS, _PROFILE, _APPLY, _OFFER)))
