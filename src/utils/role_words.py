"""What a job title says about the work, so that similar positions can be told from others."""

from __future__ import annotations

import re
from typing import Final

from src.utils.latex_formatting import nfkd_key

# Words of nearly every title in the three languages of the app: the kind of contract, the
# level and the words between the others. "Data Engineer" and "Civil Engineer" share no work.
_COMMON_WORDS: Final = """
    analyst analyste analista apprentice apprenticeship apprenti apprentie associate assistant
    assistante assistente alternance alternant alternante cesure cdd cdi clt consultant
    consultante consultor consultora coop cycle developer developpeur developpeuse
    desenvolvedor desenvolvedora engineer engineering engenharia engenheira engenheiro estagio
    estagiaria estagiario graduate head ingenierie ingenieur ingenieure intern internship job
    junior lead manager month moi off officer position poste principal program programme role
    scientist senior spring stage stagiaire staff specialist specialiste student etudiant
    etudiante summer autumn winter fall team trainee vie week year
    and at by for from in of on or the to with au aux de des du en et la le les ou pour sur un
    une com da do das dos em no na para por um uma hf fh mf fm mfd fhd hfx mwd
"""
_SAY_NOTHING: Final = frozenset(_COMMON_WORDS.split())
_WORD_RE = re.compile(r"[^\W\d_][\w+#]*")


def role_words(role: str) -> frozenset[str]:
    """The words of a job title that say what the work is about, without accents or plurals."""
    words = _WORD_RE.findall(nfkd_key(role))
    singular = (word.removesuffix("s") if len(word) > 3 else word for word in words)
    return frozenset(word for word in singular if len(word) > 1 and word not in _SAY_NOTHING)


def is_similar_role(first: str, second: str) -> bool:
    """Whether two job titles share a word about the work, or are the same."""
    same = " ".join(nfkd_key(first).split()) == " ".join(nfkd_key(second).split())
    return same or bool(role_words(first) & role_words(second))
