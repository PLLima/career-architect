"""
The language of a document: the one a person chose, or the one a posting is written in.
"""

import re
from typing import Literal

ResolvedLanguage = Literal["en", "fr", "pt-br"]

_EN_MARKERS_RE = re.compile(
    r"\b(we are|you will|responsibilities|requirements|qualifications|"
    r"experience with|looking for|internship|engineering|skills|team|working|must have)\b",
    re.IGNORECASE,
)
_FR_MARKERS_RE = re.compile(
    r"\b(nous recherchons|vous aurez|missions|profil recherché|compétences|"
    r"stage|ingénieur|développement|équipe|expérience|maîtrise|au sein de|poste|"
    r"alternance|césure|connaissance|candidat)\b",
    re.IGNORECASE,
)
_PT_MARKERS_RE = re.compile(
    r"\b(estamos buscando|responsabilidades|requisitos|experiência|estágio|"
    r"engenheiro|desenvolvimento|equipe|conhecimento|habilidades|vaga|"
    r"diferenciais|atuar|formação|cursando)\b",
    re.IGNORECASE,
)


def normalize_explicit_language(language: str) -> ResolvedLanguage | None:
    """Normalize an explicit user language code or return None for 'auto'."""
    cleaned = language.strip().lower().replace("_", "-")
    if not cleaned or cleaned == "auto":
        return None
    if cleaned.startswith("fr"):
        return "fr"
    if cleaned.startswith("pt"):
        return "pt-br"
    return "en"


def detect_text_language(text: str) -> ResolvedLanguage | None:
    """
    Detect whether a job description is predominantly written in EN, FR, or PT-BR.
    Returns None when the snippet is too short or ambiguous.
    """
    cleaned = text.strip()
    if len(cleaned) < 24:
        return None

    scores: dict[ResolvedLanguage, int] = {
        "en": len(_EN_MARKERS_RE.findall(cleaned)),
        "fr": len(_FR_MARKERS_RE.findall(cleaned)),
        "pt-br": len(_PT_MARKERS_RE.findall(cleaned)),
    }
    ranked = sorted(scores.items(), key=lambda pair: pair[1], reverse=True)
    top_lang, top_score = ranked[0]
    runner_up_score = ranked[1][1]

    if top_score < 2:
        return None
    if runner_up_score > 0 and top_score < runner_up_score * 1.5:
        return None
    return top_lang
