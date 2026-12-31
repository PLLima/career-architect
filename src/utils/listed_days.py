"""
The day that a list of jobs says a job is from, in the many ways in which sites write it: as a
moment, in numbers, with the name of a month, or by its age ("3 days ago", "hace 2 días").
"""

from __future__ import annotations

import datetime
import re
from typing import Any, Final

from src.utils.latex_formatting import nfkd_key
from src.utils.local_time import local_now
from src.utils.open_jobs import day_of, said

# The beginnings of the months in the languages of the sites, without accents. Where two months
# begin alike, one letter more tells them apart.
_MONTHS: Final = (
    "jan|ene|gen|sty|led|oca|tam|sau|ιαν|янв|січ",
    "feb|fev|lut|uno|sub|hel|vas|vee|φεβ|фев|лют",
    "mar|mrz|maa|mrt|bre|kov|mae|μαρ|мар|бер",
    "apr|avr|abr|kwi|dub|nis|huh|απρ|апр|кві",
    "may|mai|maj|mag|mei|kve|tou|μαι|маи|мая|тра",
    "jun|jui|giu|cze|cer|haz|kes|bir|ιουν|июн|чер",
    "jul|lug|lip|tem|hei|lie|juil|ιουλ|июл|лип",
    "aug|aou|ago|sie|srp|agu|elo|rgp|αυγ|авг|сер",
    "sep|set|wrz|zar|eyl|syy|rgs|σεπ|сен|вер",
    "oct|okt|ott|out|paz|rij|eki|lok|spa|οκτ|окт|жов",
    "nov|lis|lap|kas|νοε|ноя|лис",
    "dec|dic|dez|des|gru|pro|ara|jou|δεκ|дек|гру",
)
_MONTH_OF: Final = {
    name: number for number, names in enumerate(_MONTHS, 1) for name in names.split("|")
}
# "30 Dec 2026", "30. Dezember 2026", "30 de diciembre de 2026".
_DAY_FIRST = re.compile(r"(?<!\d)(\d{1,2})(?:st|nd|rd|th|er)?[. -]*(?:de |of )?([^\W\d_]{3,})")
# "Dec 30, 2026", "December 30th 2026".
_MONTH_FIRST = re.compile(r"(?<![^\W\d_])([^\W\d_]{3,})\.? (\d{1,2})(?:st|nd|rd|th)?(?!\d)")
_YEAR = re.compile(r"(?<!\d)20\d\d(?!\d)")
_IN_NUMBERS = re.compile(r"(?<!\d)(\d{1,4})[./-](\d{1,2})[./-](\d{4}|\d{1,2})(?!\d)")
_EAST_ASIAN = re.compile(r"(20\d\d)\s*[年년]\s*(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日일]")

_TODAY = re.compile(
    r"\b(?:today|just now|hoje|hoy|aujourd.?hui|heute|oggi|vandaag|idag|i dag|dzis\w*|dnes"
    r"|bugun|danas|hari ini|astazi|σημερα|сегодня|сьогодні)\b|今日|本日"
)
# Thai is not itself without the marks above its letters.
_TODAY_IN_THAI: Final = "วันนี้"
_YESTERDAY = re.compile(
    r"\b(?:yesterday|ontem|ayer|hier|gestern|ieri|gisteren|igar|i gar|wczoraj|vcera|dun|juce"
    r"|kemarin|χθες|вчера|вчора)\b"
)
# How many days each unit has, by how the languages of the sites begin its name.
_UNITS: Final = (
    (0, (
        r"sec\w*|seg\w*|min\w*|h|hrs?|hours?|heures?|horas?|std\w*|stunden?|uur|godzin\w*|jam"
        r"|ωρ\w+|λεπτ\w+|час\w*|минут\w*|хвилин\w*|годин\w*"
    )),
    (1, (
        r"d|days?|j|jours?|dias?|tage?n?|giorn[oi]|dag(?:en|ar|e)?|dni|dana?|gun|hari|zile"
        r"|η?μερ\w+|день|дн\w+"
    )),
    (7, (
        r"w|weeks?|wks?|semaines?|semanas?|wochen?|settiman[ae]|we(?:ek|ken)|vecka|veckor|uger?"
        r"|εβδομαδ\w+|недел\w+|тиж\w+"
    )),
    (30, (
        r"mo|months?|mois|meses|mes|monat(?:e|en)?|mesi|maand\w*|manader|maneder"
        r"|μην\w*|месяц\w*|місяц\w*"
    )),
)
_AGE = re.compile(r"(?<!\w)(\d{1,3}|an?|une?|uma?|ein(?:e[mnr]?)?)\+? ?([^\W\d_]+)")
# What tells a number of days from any other: "3 days ago" and not "3 days a week".
_AGO = re.compile(
    r"\b(?:ago|il y a|ha|hace|vor|fa|geleden|sedan|siden|temu|pred|once|posted|publi\w+|prije"
    r"|yang lalu|acum|πριν|назад|тому)\b"
)
# A larger number counts thousandths of a second.
_LATEST_SECOND: Final = 100_000_000_000
# A list that has to name a last day writes one in the year 9999 for a job without one.
_NEVER: Final = "2100"


def _made(year: int, month: int, day: int) -> str:
    try:
        return datetime.date(year if year > 99 else 2_000 + year, month, day).isoformat()
    except ValueError:
        return ""


def _month_named(name: str) -> int | None:
    return _MONTH_OF.get(name[:4]) or _MONTH_OF.get(name[:3])


def _days_old(text: str) -> int | None:
    """How many days ago something was, as a text says it."""
    if _TODAY.search(text):
        return 0
    if _YESTERDAY.search(text):
        return 1
    if not _AGO.search(text):
        return None
    for number, unit in _AGE.findall(text):
        for days, names in _UNITS:
            if re.fullmatch(names, unit):
                return days * (int(number) if number.isdigit() else 1)
    return None


def _in_numbers(text: str, order: str) -> str:
    """A day such as 30/12/2026, whose parts stand in the `order` of the site: "dmy"."""
    if not (found := _IN_NUMBERS.search(text)):
        return ""
    if len(found[1]) == 4:
        order = "ymd"
    parts = dict(zip(order, map(int, found.groups()), strict=True))
    return _made(parts["y"], parts["m"], parts["d"])


def _with_month(text: str, today: datetime.date) -> str:
    """A day with the name of its month; without a year, it is the last such day."""
    named = [(month, day) for day, month in _DAY_FIRST.findall(text)]
    for name, day in (*named, *_MONTH_FIRST.findall(text)):
        if not (month := _month_named(name)):
            continue
        if year := _YEAR.search(text):
            return _made(int(year[0]), month, int(day))
        there = _made(today.year, month, int(day))
        # A list of the first days of January still has the jobs of December.
        return there if there <= today.isoformat() else _made(today.year - 1, month, int(day))
    return ""


def day_listed(value: Any, order: str = "dmy", today: datetime.date | None = None) -> str:
    """A day as a list says it, as `YYYY-MM-DD`; empty when it names none."""
    if isinstance(value, float):
        value = int(value)
    if isinstance(value, str) and re.fullmatch(r"\d{10}|\d{13}", value.strip()):
        value = int(value)
    if isinstance(value, int) and 0 < value < _LATEST_SECOND:
        value *= 1_000
    if day := day_of(value):
        return day if day < _NEVER else ""
    text = said(value)
    if found := _EAST_ASIAN.search(text):
        return _made(*map(int, found.groups()))
    plain, now = nfkd_key(text), today or local_now().date()
    age = 0 if _TODAY_IN_THAI in text else _days_old(plain)
    if age is not None:
        return (now - datetime.timedelta(days=age)).isoformat()
    return _in_numbers(plain, order) or _with_month(plain, now)
