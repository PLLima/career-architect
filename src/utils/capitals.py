"""
Names and titles that a site writes in capitals only, as people write them: "AGENCE FRANCAISE DE
DEVELOPPEMENT" is "Agence Française de Développement". Short forms such as "SNCF" stay.
"""

from __future__ import annotations

import re
from collections.abc import Collection
from typing import Final

from src.utils.latex_formatting import nfkd_key


def words_of(text: str) -> frozenset[str]:
    """The words of a list that is written as one text."""
    return frozenset(text.split())


_SMALL: Final = words_of(
    "a à al and ao at au aux by com con d da das de dei del della den der des di die do dos"
    " du e el em en et for für het im in la le las les los l mit na no o of on or os ou par"
    " por pour sin sur the to u um und van vom von with y zu zum zur"
)
# Three letters that are a word, and no short form.
_WORDS: Final = words_of(
    "age aid air all ans any art ass aux bar bas bay bec big bio bon box bus can car day des"
    " dev duo eau eco end fin gas gaz ici est gym how jet jeu job key kid lab law les low max"
    " men mer met mid net neu new non nos not now off oil old one our out own pan par pay per"
    " pet pre pro pub red roc roi rue run sea set sky sol spa sud sun sur tax tea ten the top"
    " toy tri two uni use val van via vie vin way web who you zoo"
)
_BEGINNINGS: Final = (
    "bl|br|ch|chr|cl|cr|dr|dw|fl|fr|gh|gl|gn|gr|kl|kn|kr|ph|phr|pl|pr|ps|qu|rh|sc|sch|schl|schm"
    "|schn|schw|scr|sh|sk|sl|sm|sn|sp|spr|squ|st|str|sw|th|thr|tr|tw|vr|wh|wr|zw|[a-z]"
)
_ENDINGS: Final = (
    "_ENDINGS:Final=ch|chs|cht|ck|ct|ds|dt|ff|ft|gh|gn|gs|ks|ld|lf|ll|lls|lm|ls|lt|lz|mdt|mm"
    "|mp|mps|ms|mt|nc|nch|nd|nds|ng|ngs|nk|nn|ns|nt|nts|nz|ph|pt|rc|rch|rd|rds|rg|rk|rks|rl"
    "|rm|rn|rs|rst|rt|rts|rz|sch|sh|sk|sm|sp|ss|st|th|ths|ts|tt|tz|wn|x|[a-z]"
)
# What can be said as a word: "RATP" and "FPGA" cannot.
_CAN_BE_SAID: Final = re.compile(
    rf"(?:{_BEGINNINGS})?[aeiouy]+(?:[a-z]*[aeiouy])?(?:{_ENDINGS})?", re.IGNORECASE
)
_BEGINS_WELL: Final = re.compile(rf"(?:{_BEGINNINGS})?[aeiouy]", re.IGNORECASE)
_NO_VOWEL: Final = re.compile(r"[^aeiouy]{5}", re.IGNORECASE)
# French words that people write without their accents in capitals. No other language has them.
_ACCENTS: Final = {
    nfkd_key(word): word
    for word in words_of(
        "Société Sociétés Français Française Françaises Développement Santé Électronique"
        " Électroniques Électricité Autorité Marchés Ingénierie Réseaux Études Établissement"
        " Établissements Hôpital Hôpitaux Université École Écoles Département Métropole"
        " Sécurité Propreté Matériaux Bâtiment Bâtiments Énergétique Énergétiques Ingénieur"
        " Ingénieure Chargé Chargée Mécanique Mécaniques Qualité Contrôle Méthodes Numérique"
        " Numériques Création Stratégie Modélisation Alimentaire Océan Régional Régionale"
    )
}
# The same words without accents are English, so they only count next to one of the others.
_ACCENTS_IN_FRENCH: Final = {
    nfkd_key(word): word
    for word in words_of(
        "Détection Crédit Énergie Énergies Général Générale Région Éducation Équipement"
        " Équipements Édition Éditions Père Privé Sélection"
    )
}
# Two letters that are a word at the beginning, too: "LA POSTE", but "IM PROJET".
_FIRST_WORDS: Final = frozenset(["au", "da", "de", "du", "el", "il", "la", "le", "os", "un"])
_PIECES: Final = re.compile(r"([\s\-/'’.&+,()\[\]:|]+)")
_BEFORE_VOWELS: Final = ("D", "J", "L", "N", "S")
# "MECANICO(A)"
_ENDING: Final = re.compile(r"(?<=[a-zß-ÿ])[(/](?:[A-Z]|IN|NE|RA|SE)(?=\)|\s|$)")
_LETTERS: Final = re.compile(r"[^\W\d_]+")
# "caisse des dÉpÔts": letters that a site forgot to make small.
_FORGOTTEN: Final = re.compile(r"(?<=[a-zß-öø-ÿ])[À-ÖØ-Þ]+")


def is_shouted(text: str, *, least: int = 5) -> bool:
    """Whether a text has only capitals, and at least one word that is no short form."""
    words = _LETTERS.findall(text)
    # Letters that are neither small nor large, such as those of 株式会社, say nothing.
    has_capitals = all(word.isupper() for word in words)
    has_word = any(len(word) >= least and not _is_short_form(word) for word in words)
    return has_word and has_capitals and text == text.upper()


def _is_short_form(word: str) -> bool:
    """Whether capitals belong to a word."""
    plain = nfkd_key(word)
    if len(plain) < 3:
        return True
    if len(plain) == 3:
        return plain not in _WORDS
    if not plain.isascii():
        return False
    is_long = len(plain) > 5 and _BEGINS_WELL.match(plain) and not _NO_VOWEL.search(plain)
    return not (is_long or _CAN_BE_SAID.fullmatch(plain))


def _written(
    word: str, *, is_first: bool, is_in_word: bool, is_between: bool, known: Collection[str]
) -> str:
    plain = nfkd_key(word)
    if plain in ("sr", "jr", "dr"):
        return word.capitalize()
    if plain in "aeoy" and len(word) == 1 and is_between:
        return word.lower()
    if plain in _SMALL and len(word) != 1:
        is_word = not is_first or len(word) > 2 or plain in _FIRST_WORDS
        return (word.capitalize() if is_first else word.lower()) if is_word else word
    if word in known or not word.isalpha():
        return word
    # "RAZEL-BEC" has no short form in it, and "SUD-OUEST" neither.
    if _is_short_form(word) and not (is_in_word and len(plain) > 2):
        return word
    accented = _ACCENTS.get(plain) if word.isascii() else None
    return accented or word.capitalize()


def _with_french_accents(text: str) -> str:
    words = _LETTERS.findall(text)
    if not any(word in _ACCENTS.values() for word in words):
        return text
    return _LETTERS.sub(lambda one: _ACCENTS_IN_FRENCH.get(one[0].casefold(), one[0]), text)


def in_small_letters(text: str, known: Collection[str] = ()) -> str:
    """
    A text in capitals as people write it. `known` has short forms that could be said as a word.
    """
    pieces = _PIECES.split(text)
    done: list[str] = []
    is_first = True
    for place, piece in enumerate(pieces):
        if place % 2:
            done.append(piece)
            continue
        # What stands before and behind it, each with the marks in between.
        around = [
            (pieces[(at + place) // 2], pieces[at])
            for at in (place - 2, place + 2) if 0 <= at < len(pieces)
        ]  # fmt: skip
        # "D'INVESTISSEMENT", "L'OREAL"
        if piece in _BEFORE_VOWELS and "".join(pieces[place + 1:][:1]) in ("'", "’"):
            done.append(piece if is_first else piece.lower())
        else:
            tied = [one for mark, one in around if mark == "-"]
            is_in_word = any(len(one) > 3 and not _is_short_form(one) for one in tied)
            # "INFIRMIER A DOMICILE", not "TEAM A"
            is_between = len(around) == 2 and all(
                mark == " " and (len(one) > 2 or nfkd_key(one) in _SMALL) for mark, one in around
            )
            done.append(
                _written(
                    piece, is_first=is_first, is_in_word=is_in_word, is_between=is_between,
                    known=known,
                )
            )  # fmt: skip
        is_first = is_first and not piece
    written = _ENDING.sub(lambda one: one[0].lower(), "".join(done))
    return _with_french_accents(written)


def without_forgotten(text: str) -> str:
    """A text without single capitals that a program forgot: "dÉpÔts" is "dépôts"."""
    return _FORGOTTEN.sub(lambda found: found[0].lower(), text)
