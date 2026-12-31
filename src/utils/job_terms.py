"""
The terms of a job, as its text says them: where the work is done, the kind of contract, the
hours, the pay, when it starts, how long it lasts, and how much experience it asks for.

Only what is said clearly counts, in the languages in which most jobs are offered. What a text
does not say stays open, which is never the same as "no": most postings say nothing about pay.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator, Mapping, Sequence
from typing import Final, Literal, get_args

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from src.utils.latex_formatting import nfkd_key

Workplace = Literal["on_site", "hybrid", "remote"]
ContractKind = Literal["permanent", "fixed_term", "temporary", "freelance"]
Hours = Literal["full_time", "part_time"]
PayPeriod = Literal["hour", "day", "week", "month", "year"]

WORKPLACES: Final[tuple[Workplace, ...]] = get_args(Workplace)
CONTRACT_KINDS: Final[tuple[ContractKind, ...]] = get_args(ContractKind)
HOURS: Final[tuple[Hours, ...]] = get_args(Hours)
PAY_PERIODS: Final[tuple[PayPeriod, ...]] = get_args(PayPeriod)

# A job that begins at once, in place of a month.
AT_ONCE: Final = "now"


class _Terms(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel, populate_by_name=True, frozen=True, extra="ignore"
    )


class Pay(_Terms):
    """What a job pays before taxes. Both amounts are the same when it names only one."""

    least: float
    most: float
    # Three letters, such as EUR.
    currency: str
    per: PayPeriod


class Months(_Terms):
    """How long a job lasts."""

    least: int
    most: int


class JobTerms(_Terms):
    """What a text says about the terms of a job. Everything else is open."""

    workplace: Workplace | None = None
    contracts: tuple[ContractKind, ...] = ()
    hours: tuple[Hours, ...] = ()
    pay: Pay | None = None
    # A month such as `2027-03`, or `AT_ONCE`.
    starts: str = ""
    lasts: Months | None = None
    # The years of experience that it asks for at least; 0 when it says that none is needed.
    experience: int | None = None

    def filled_from(self, others: JobTerms) -> JobTerms:
        """These terms, and where they are open, what the others say."""
        missing = {name for name, value in self if value in (None, "", ())}
        return self.model_copy(update={name: value for name, value in others if name in missing})


NO_TERMS: Final = JobTerms()


def _before(text: str, place: int, most: int) -> str:
    """What stands before a place in a text."""
    first = max(0, place - most)
    return text[first:place]


def _after(text: str, place: int, most: int) -> str:
    """What stands behind a place in a text."""
    last = place + most
    return text[place:last]


def _any_of(*forms: str) -> re.Pattern[str]:
    return re.compile(rf"(?<!\w)(?:{'|'.join(forms)})(?!\w)")


def _named[T: str](forms: Mapping[T, re.Pattern[str]], text: str) -> Iterator[T]:
    return (name for name, form in forms.items() if form.search(text))


# -- Where the work is done -----------------------------------------------------------------------

_DAYS = r"(?:\d|one|two|three|four|un|deux|trois|quatre|ein|zwei|drei|vier|uno|dos|tres)"
_NOT_ALL = r"(?<!100 % )(?<!100% )"
# "Remote" in the languages that have a word of their own for it, as `nfkd_key` writes them.
_REMOTE_ABROAD: Final = re.compile(
    r"\b(?:tele(?:trabajo|trabalho|lavoro)|da remoto|op afstand|vanuit huis|zdaln(?:a|ie|y|ej)"
    r"|na dialku|na dalku|prace z domova|praca z domu|distansarbet\w*|distans|fjernarbe[ij]\w*"
    r"|hjemmekontor|hjemmearbejde|thuiswerk\w*|etatyo\w*|tavmunka\w*|otthoni munkavegzes"
    r"|munca de acasa|de la distanta|lucru de acasa|rad od kuce|rad na daljinu|uzaktan(?! egitim)"
    r"|evden cal[ıi]sma|kerja jarak jauh|kerja dari rumah|(?:lam viec )?tu xa|lam viec tai nha"
    r"|удаленн(?:о|ая работа)|дистанционн(?:о|а|ая) работа|от разстояние|работа от вкъщи"
    r"|віддален(?:о|а робота)|дистанціина робота|απο αποσταση|εξ αποστασεωσ|τηλεργασια"
    r"|מרחוק|עבודה מהבית|عن بعد|العمل من المنزل)\b"
    rf"|{nfkd_key('リモート|在宅勤務|テレワーク|远程|遠端|遠距|在家办公|居家办公|재택|원격근무')}"
    rf"|{nfkd_key('ทำงานจากที่บ้าน|ทำงานทางไกล')}"
)
# Said of a place, and something else in a longer text: "Worldwide Sales Manager".
_ANYWHERE: Final = re.compile(
    r"\W*(?:anywhere(?: in the world)?|worldwide|work from (?:home|anywhere)|wfh|home[ -]?office"
    r"|home[ -]based|virtual)\W*"
)


def is_remote_word(text: str) -> bool:
    """Whether a place or a label says that the work is done from anywhere, in any language."""
    plain = nfkd_key(text)
    return bool(_REMOTE_ABROAD.search(plain) or _ANYWHERE.fullmatch(plain))


# Remote sensing and remote teams are something else, so a word alone counts only in a title.
_WORKPLACE_IN_TEXT: Final[Mapping[Workplace, re.Pattern[str]]] = {
    "remote": _any_of(
        r"(?:fully|100 ?%|completely|entirely|permanently) remote(?:ly)?", r"full[ -]remote",
        r"remote[ -](?:first|only)", r"work from anywhere",
        r"100 ?% (?:teletravail|home[ -]?office)",
        r"(?:this|the) (?:role|position|job|internship) (?:is|can be|will be) (?:fully |100 ?% )?"
        r"(?:remote|performed remotely|done remotely)", r"remote (?:role|position|job)",
        r"teletravail (?:total|complet|a 100 ?%)", r"100 ?% (?:remoto|remota)",
        r"(?:trabalho|trabajo) remoto", r"workplace(?: type)?: remote", r"location: remote",
    ),
    "hybrid": _any_of(
        r"hybrid(?:e|es|ity)?(?! (?:cloud|system|model of|rocket|vehicle|electric|power|bond|sat))",
        rf"{_DAYS}(?:[-– ]+(?:to |a |bis )?{_DAYS})? days?(?: a| per|/| each)? ?week"
        r"[^.\n]{0,30}\b(?:office|on[- ]?site|in person|remote\w*|from home)",
        rf"{_NOT_ALL}teletravail(?! (?:total|complet|a 100))",
        rf"{_NOT_ALL}home ?-?office", r"mobiles? arbeit\w*", r"hibrido", r"hibrida",
        r"smart ?working", r"thuiswerk\w*", r"partially remote", r"partly remote",
    ),
    "on_site": _any_of(
        r"(?:fully|100 ?%) (?:on[- ]?site|in[- ]person|in[- ]office)", r"no remote",
        r"(?:five|5) days(?: a| per|/) ?week (?:in|on|at|from)\b[^.\n]{0,20}(?:office|site)",
        r"(?:on[- ]?site|in[- ]person|in[- ]office) (?:role|position|job|only|internship)",
        r"(?:role|position|job|internship) is (?:based )?(?:on[- ]?site|in[- ]person)",
        r"en presentiel", r"100 ?% presencial", r"modalidad(?:e)?:? presencial",
        r"workplace(?: type)?: on[- ]?site",
    ),
}  # fmt: skip
_WORKPLACE_IN_LINE: Final[Mapping[Workplace, re.Pattern[str]]] = {
    "hybrid": _any_of(r"hybrid\w*", r"hibrid[oa]", r"flexible"),
    "remote": _any_of(
        r"remote(?! (?:sens|support|mon|pilot|control|contr|operat|diag))\w*", r"remot[oa]",
        r"teletravail", r"home ?office(?! clerk)", r"work from home", r"wfh", r"en remoto",
        r"virtual(?! (?:reality|machine|production|network|desktop|design|commission))",
    ),
    "on_site": _any_of(r"on[- _]?site", r"in[- ]person", r"in[- ]office", r"presencial"),
}  # fmt: skip


def workplace_in(line: str) -> Workplace | None:
    """Where the work of a job is done, as a title, a place or a label of a list says it."""
    said = next(_named(_WORKPLACE_IN_LINE, nfkd_key(line)), None)
    return said or ("remote" if is_remote_word(line) else None)


# -- Contract and hours ---------------------------------------------------------------------------

_CONTRACTS: Final[Mapping[ContractKind, re.Pattern[str]]] = {
    "permanent": _any_of(
        r"permanent (?:contract|position|role|job|employment|full|part|basis|employee)", r"cdi",
        r"unbefristet\w*", r"festanstellung", r"contrato (?:laboral )?indefinido", r"indefinido",
        r"(?:regime |contrato )?clt", r"(?:tempo |contratto a tempo )?indeterminato", r"efetivo",
        r"duree indeterminee", r"vast (?:contract|dienstverband)", r"onbepaalde tijd",
        r"tillsvidare\w*", r"fast stilling", r"umowa o prace",
    ),
    "fixed_term": _any_of(
        r"fixed[- ]term", r"ftc", r"cdd", r"befristet\w*", r"duree determinee", r"tijdelijk\w*",
        r"\d+[- ]months? (?:contract|assignment|ftc)", r"(?:maternity|parental)(?: leave)? cover",
        r"tempo determinato", r"contrato (?:temporal|determinado)", r"prazo determinado",
        r"bepaalde tijd", r"visstidsanstallning", r"vikariat", r"limited[- ]term",
    ),
    "temporary": _any_of(
        r"temporary (?:position|role|job|contract|assignment|work)", r"temp(?:[- ]to[- ]perm)?",
        r"seasonal", r"saisonnier\w*", r"interim(?:aire)?", r"zeitarbeit", r"saison\w*kraft\w*",
        r"temporada", r"temporario", r"stagionale", r"uitzend\w*", r"casual (?:position|role|job)",
        r"contrat(?:o)? de mission", r"job d'ete",
    ),
    "freelance": _any_of(
        r"freelanc\w*", r"independent contractor", r"1099", r"b2b contract", r"auto-?entrepreneur",
        r"freie[r]? mitarbeit\w*", r"selbst(?:st)?andig\w* basis", r"zzp\w*", r"umowa b2b",
        r"contractor (?:role|position)", r"prestacao de servicos",
    ),
}  # fmt: skip
_CONTRACTS_IN_LINE: Final[Mapping[ContractKind, re.Pattern[str]]] = {
    "permanent": _any_of(r"permanent\w*", r"regular", r"employee-regular", r"vast"),
    "fixed_term": _any_of(r"contract", r"term", r"limited", r"temporal"),
    "temporary": _any_of(r"temporary", r"temporaire", r"casual", r"per[ -]diem"),
    "freelance": _any_of(r"contractor", r"self[- ]employed", r"b2b"),
}  # fmt: skip
_HOURS: Final[Mapping[Hours, re.Pattern[str]]] = {
    "full_time": _any_of(
        r"full[- ]?time", r"temps[- ](?:plein|complet)", r"vollzeit\w*", r"tiempo completo",
        r"voll-(?= ?(?:oder|und|bzw|/))",
        r"jornada completa", r"(?:tempo|periodo) integral", r"tempo pieno", r"voltijd\w*",
        r"heltid\w*", r"pelny etat", r"tempo inteiro", r"\w*全[职職]\w*",
    ),
    "part_time": _any_of(
        r"part[- ]?time", r"temps[- ]partiel", r"teilzeit\w*", r"tiempo parcial", r"minijob\w*",
        r"media jornada", r"meio periodo", r"tempo parcial", r"deeltijd\w*", r"deltid\w*",
        r"parttimer?", r"medio tiempo", r"mi-temps", r"\w*兼[职職]\w*",
    ),
}  # fmt: skip


def contracts_in(line: str) -> tuple[ContractKind, ...]:
    """The kinds of contract that a title or a label of a list names."""
    plain = re.sub(r"(?<=[a-z])(?=[A-Z])", "-", line)
    plain = nfkd_key(plain).replace("_", " ")
    named = {*_named(_CONTRACTS, plain), *_named(_CONTRACTS_IN_LINE, plain)}
    return tuple(kind for kind in CONTRACT_KINDS if kind in named)


def hours_in(line: str) -> tuple[Hours, ...]:
    """The hours that a title or a label of a list names."""
    plain = re.sub(r"(?<=[a-z])(?=[A-Z])", "-", line)
    return tuple(_named(_HOURS, nfkd_key(plain).replace("_", " ")))


# -- Pay ------------------------------------------------------------------------------------------

_CURRENCIES: Final = {
    "us$": "USD", "usd": "USD", "ca$": "CAD", "c$": "CAD", "cad": "CAD", "a$": "AUD", "au$": "AUD",
    "aud": "AUD", "nz$": "NZD", "nzd": "NZD", "s$": "SGD", "sgd": "SGD", "hk$": "HKD",
    "hkd": "HKD", "r$": "BRL", "brl": "BRL", "mx$": "MXN", "mxn": "MXN", "$": "USD", "€": "EUR",
    "eur": "EUR", "euros": "EUR", "euro": "EUR", "£": "GBP", "gbp": "GBP", "chf": "CHF",
    "sek": "SEK", "nok": "NOK", "dkk": "DKK", "kr": "SEK", "pln": "PLN", "zł": "PLN", "zl": "PLN",
    "czk": "CZK", "kc": "CZK", "huf": "HUF", "ron": "RON", "¥": "JPY", "jpy": "JPY", "₹": "INR",
    "inr": "INR", "zar": "ZAR", "aed": "AED", "sar": "SAR", "ngn": "NGN", "kes": "KES",
    "₪": "ILS", "ils": "ILS", "try": "TRY", "₺": "TRY", "cny": "CNY", "rmb": "CNY", "₩": "KRW",
    "krw": "KRW", "php": "PHP", "idr": "IDR", "myr": "MYR", "rm": "MYR", "thb": "THB",
    "cop": "COP", "clp": "CLP", "ars": "ARS", "pen": "PEN", "s/": "PEN",
}  # fmt: skip
CURRENCIES: Final = tuple(sorted(set(_CURRENCIES.values())))
_CURRENCY = "|".join(re.escape(name) for name in sorted(_CURRENCIES, key=len, reverse=True))
# "45 000", "45.000,50", and "8,00,000" as in India
_NUMBER = r"\d{1,2}(?:,\d{2})+,\d{3}|\d{1,3}(?:[ .,'’]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?"


def _money(number: int) -> str:
    """The form of an amount with its currency, whose parts end with this number."""
    return (
        rf"(?:(?P<before{number}>{_CURRENCY}) ?)?(?P<number{number}>{_NUMBER})"
        rf" ?(?P<k{number}>k\b)?(?: ?(?P<after{number}>{_CURRENCY})(?!\w))?"
    )


_PER_UNIT = r"(?: ?(?:/|per|par|pro|por) ?(?:hour|hr|h|day|week|year|month|mois|an|heure))?"
_PAY = re.compile(
    rf"(?<![\w.,]){_money(1)}{_PER_UNIT}"
    rf"(?: ?(?:-|–|—|to|a|bis|et|and|ate|tot) ?{_money(2)})?(?![\d%])"
)


def _per(*forms: str) -> re.Pattern[str]:
    """Words for a period, which also stand right behind an amount: "€400/day"."""
    return re.compile(rf"(?:(?<!\w)|(?=/))(?:{'|'.join(forms)})(?!\w)")


_PER: Final[Mapping[PayPeriod, re.Pattern[str]]] = {
    "hour": _per(
        r"(?:per|an|/|the|each) ?(?:hour|hr)", r"hourly", r"/ ?h", r"(?:de l'|par |/)heure",
        r"horaire", r"pro stunde", r"stundenlohn", r"(?:por|a la|/) ?hora", r"per uur", r"ph",
        r"all'ora", r"/ ?(?:std|stunde)",
    ),
    "day": _per(
        r"(?:per|a|/) ?day", r"daily rate", r"day rate", r"(?:par |/ ?)jour", r"tjm", r"pro tag",
        r"tagessatz", r"(?:por|al) dia",
    ),
    "week": _per(
        r"(?:per|a|/|each) ?week", r"weekly", r"(?:par |/ ?)semaine", r"hebdomadaire", r"pro woche",
        r"(?:por|a la) semana", r"per week",
    ),
    "month": _per(
        r"(?:per|a|/|each) ?month", r"monthly", r"(?:par |/ ?)mois", r"mensu[ae]l\w*", r"pro monat",
        r"monatlich\w*", r"(?:por|al|/) ?mes", r"mensa(?:l|is|les|es)", r"per maand", r"mensili",
        r"bruto per maand", r"i manaden", r"monatsgehalt",
    ),
    "year": _per(
        r"(?:per|a|/) ?(?:year|yr)", r"yearly", r"annual\w*", r"per annum", r"p\.? ?a\.?",
        r"(?:par |/ ?)an", r"annuel\w*", r"brut annuel", r"pro jahr", r"jahrlich\w*",
        r"jahres\w*", r"(?:por|al) ano", r"anua(?:l|is|les)", r"per jaar", r"annu[ei]",
    ),
}  # fmt: skip
_ABOUT_PAY = re.compile(
    r"salar\w*|\bpay\b|\bpaid\b|\bpays\b|compensation|\bwages?\b|\brate\b|remunerat\w*|\bearn\b"
    r"|salaire|gratification|indemnite|gehalt|vergutung|verdienst|\blohn\b|remunera\w*|\bbolsa\b"
    r"|retribu\w*|salaris|stipend|\bote\b|\blon\b|wynagrodzen\w*|taux horaire|stundenlohn"
    r"|hourly|\bbrut\b|\bbrutto?\b|package"
)
_NOT_PAY = re.compile(
    r"rais(?:ed|ing)|fund(?:ed|ing|s)?\b|valuation|valued|revenue|budget|turnover|\barr\b|\baum\b"
    r"|investment|assets|learning|allowance|reimburs\w*|referral|insurance|equity|bonus|prime\b"
    r"|contribut\w*|voucher|prize|sales of|chiffre d'affaires|umsatz|ticket|401|donat\w*|customers"
    r"|tuition|relocation|credits?\b|grants?\b|perks|discount"
)
# What somebody can earn in a period, in a currency like the euro. Larger units have their factor.
_USUAL: Final[Mapping[PayPeriod, tuple[float, float]]] = {
    "hour": (4, 400), "day": (40, 3_000), "week": (150, 15_000), "month": (300, 40_000),
    "year": (8_000, 2_000_000),
}  # fmt: skip
_UNITS: Final = {
    "SEK": 10, "NOK": 10, "DKK": 7, "CZK": 25, "HUF": 400, "JPY": 150, "INR": 40, "ZAR": 12,
    "KRW": 1_400, "PHP": 40, "IDR": 10_000, "THB": 25, "COP": 3_000, "CLP": 900, "ARS": 900,
    "NGN": 800, "KES": 80, "MXN": 10, "BRL": 3, "PLN": 4, "TRY": 25, "CNY": 5,
}  # fmt: skip


def _amount(number: str, thousands: str | None) -> float:
    """A number as people write it: 45 000, 45,000.50, 45.000,50."""
    plain = re.sub(r"[ '’]", "", number)
    cents = re.search(r"[.,](\d{1,2})$", plain)
    whole = re.sub(r"[.,]", "", plain[: cents.start()] if cents else plain)
    value = float(f"{whole}.{cents[1]}" if cents else whole)
    return value * 1_000 if thousands else value


def _period(text: str, found: re.Match[str], most: float, unit: float) -> PayPeriod | None:
    """The period that the words around an amount name, or the only one that it can be for."""
    after, before = _after(text, found.end(), 45), _before(text, found.start(), 60)
    said: PayPeriod | None = next(_named(_PER, found[0]), None)
    near: list[tuple[int, PayPeriod]] = [
        (match.start(), name) for name, form in _PER.items() if (match := form.search(after))
    ]
    said = said or (min(near)[1] if near else next(_named(_PER, before), None))
    if said:
        least, highest = _USUAL[said]
        return said if least * unit <= most <= highest * unit else None
    if unit == 1 and most >= 15_000:
        return "year"
    return "month" if unit == 1 and 400 <= most <= 9_000 else None


def _pays(text: str) -> Iterator[Pay]:
    """The amounts in a text that somebody is paid."""
    for found in _PAY.finditer(text):
        names = (found["before1"], found["after1"], found["before2"], found["after2"])
        name = next(filter(None, names), None)
        if name is None:
            continue
        after, before = _after(text, found.end(), 45), _before(text, found.start(), 160)
        sentence = re.split(r"[\n;]|\. ", before)[-1]
        if re.match(r" ?(?:m|mm|b|bn|million|billion|mrd|mio|milli\w+|\+? ?(?:in|of) )\b", after):
            continue
        says_pay = _ABOUT_PAY.search(before) or _ABOUT_PAY.search(after.partition("\n")[0])
        if not says_pay or _NOT_PAY.search(sentence[-60:]) or _NOT_PAY.search(after[:25]):
            continue
        thousands = found["k1"] or found["k2"]
        least = _amount(found["number1"], thousands)
        most = _amount(found["number2"], found["k2"] or thousands) if found["number2"] else least
        currency = _CURRENCIES[name]
        period = _period(text, found, most, _UNITS.get(currency, 1))
        if period and least <= most <= least * 5:
            yield Pay(least=least, most=most, currency=currency, per=period)


def _pay(text: str) -> Pay | None:
    """What a text says that a job pays: a range before a single amount."""
    named = list(_pays(text))
    ranges = (pay for pay in named if pay.least < pay.most)
    return next(ranges, named[0] if named else None)


# -- Time -----------------------------------------------------------------------------------------

_MONTH_NAMES: Final = (
    "january|jan|janvier|januar|enero|janeiro|gennaio|januari|styczen",
    "february|feb|fevrier|fev|februar|febrero|fevereiro|febbraio|februari",
    "march|mar|mars|marz|marzo|marco|maart",
    "april|apr|avril|avr|abril|aprile",
    "may|mai|mayo|maio|maggio|mei|maj",
    "june|jun|juin|juni|junio|junho|giugno",
    "july|jul|juillet|juli|julio|julho|luglio",
    "august|aug|aout|agosto|augustus|augusti",
    "september|sept|sep|septembre|septiembre|setembro|settembre",
    "october|oct|octobre|oktober|octubre|outubro|ottobre|okt",
    "november|nov|novembre|noviembre|novembro",
    "december|dec|decembre|dezember|diciembre|dezembro|dicembre|desember|dez",
)
_MONTH_OF: Final = {
    name: number for number, names in enumerate(_MONTH_NAMES, 1) for name in names.split("|")
}
_SEASONS: Final = {
    "winter": 1, "hiver": 1, "spring": 3, "printemps": 3, "summer": 6, "ete": 6, "sommer": 6,
    "fall": 9, "autumn": 9, "automne": 9, "herbst": 9,
}  # fmt: skip
_YEAR = r"(?P<year>20[2-3]\d)"
_ANY_MONTH = "|".join(sorted([*_MONTH_OF, *_SEASONS], key=len, reverse=True))
_OR_ANOTHER = rf"(?:[ ,/]{{0,2}}(?:ou|or|et|and|to|a|oder|bis|o|e|-|–|/)? ?(?:{_ANY_MONTH}))*"
# "In January or February 2027" begins in January.
_NAMED_MONTH = re.compile(
    rf"(?<!\w)(?P<month>{_ANY_MONTH}){_OR_ANOTHER}\.?,?"
    rf" (?:\d{{1,2}}(?:st|nd|rd|th)?,? )?(?:de |of |del |do )?{_YEAR}(?!\d)"
)
_NUMBERED_MONTH = re.compile(
    rf"(?<![\d/.])(?:\d{{1,2}}[/.])?(?P<month>0?[1-9]|1[0-2])[/.]{_YEAR}(?!\d)"
)
_WRITTEN_MONTH = re.compile(rf"(?<!\d){_YEAR}-(?P<month>0[1-9]|1[0-2])(?!\d)")
_BEGINS = re.compile(
    r"(?<!\w)(?:start(?:s|ing)?(?: date)?|begin(?:s|ning)?|commenc\w+|date de (?:debut|demarrage"
    r"|prise)|debut|demarrage|a partir d[eu']|a compter d[eu']|to start|available from"
    r"|eintritts\w*|startdatum|beginn|inicio|incorporacion|comienzo|a partire da"
    r"|ingangsdatum|vanaf|tilltrade|intake|entry)(?!\w)"
    # These mean many other things, unless the month is the next word.
    r"|(?<!\w)(?:des|from|ab(?: dem)?|zum|per)(?: le)? (?:\d{1,2}\.? )?$"
)
_AT_ONCE_TEXT = _any_of(
    r"(?:start(?:ing|s)?(?: date)?|begin(?:ning)?|available)[ :]{1,3}(?:is )?"
    r"(?:asap|immediate(?:ly)?|as soon as possible|now)", r"immediate (?:start|joiner)",
    r"des que possible", r"poste a pourvoir immediatement", r"asap start",
    r"ab sofort", r"zum nachstmoglichen zeitpunkt", r"nachstmoglich\w*",
    r"incorporacion inmediata", r"inicio imediato", r"contratacao imediata",
    r"zo snel mogelijk", r"per direct", r"omgaende", r"od zaraz",
)  # fmt: skip


def _month_of(found: re.Match[str]) -> str:
    named = found["month"]
    month = int(named) if named.isdigit() else _MONTH_OF.get(named) or _SEASONS[named]
    return f"{found['year']}-{month:02d}"


def _months_in(text: str) -> Iterator[tuple[int, str]]:
    """The months in a text, with where they stand."""
    for form in (_NAMED_MONTH, _NUMBERED_MONTH, _WRITTEN_MONTH):
        for found in form.finditer(text):
            yield found.start(), _month_of(found)


def _starts(text: str) -> str:
    """The first month that a text calls the beginning, or that it begins at once."""
    for start, month in sorted(_months_in(text)):
        before = _before(text, start, 45).rpartition("\n")[2]
        if _BEGINS.search(before):
            return month
    return AT_ONCE if _AT_ONCE_TEXT.search(text) else ""


def starts_in(title: str) -> str:
    """The month that a title names: "Summer 2027", "Stage - mars 2027"."""
    return next((month for _, month in sorted(_months_in(nfkd_key(title)))), "")


_UNITS_OF_TIME: Final = (
    (r"months?|mois|monat(?:e|en)?|meses|mesi|maanden|manader|maneder", 1.0),
    (r"weeks?|semaines?|wochen|semanas|settimane|weken", 12 / 52),
    (r"years?|ans?|jahre?n?|anos?|anni|jaar", 12.0),
)
_LENGTH = re.compile(
    r"(?<![\w.,/])(?P<least>\d{1,2})(?: ?(?:-|–|—|to|a|bis|or|ou|e|et|and|/) ?(?P<most>\d{1,2}))?"
    rf"[- ]?(?:(?P<u0>{_UNITS_OF_TIME[0][0]})|(?P<u1>{_UNITS_OF_TIME[1][0]})"
    rf"|(?P<u2>{_UNITS_OF_TIME[2][0]}))(?!\w)"
)
_ABOUT_LENGTH = re.compile(
    r"(?<!\w)(?:intern(?:ship)?s?|stages?|contracts?|contrats?|cdd|ftc|fixed[- ]term|placements?"
    r"|co-?op|duree|duration|dauer|duracion|duracao|durata|duur|lasts?|lasting|befristet\w*"
    r"|praktikum|estagio|alternance|apprenti\w*|assignment|cover|rotation|mission|cesure|pfe"
    r"|programme?|tirocinio|practicas|traineeship|off[- ]?cycle|befristung|vikariat)(?!\w)"
)
_NOT_LENGTH = re.compile(
    r"(?<!\w)(?:experien\w*|erfahrung|ervaring|esperienza|probation|probezeit|periode d'essai"
    r"|within|every"
    r"|notice|preavis|kundigungsfrist|anciennete|years? old|founded|depuis|since|age[ds]?"
    r"|vesting|parental|maternity leave|vacation|urlaub|conges|paid|commence\w*|en)(?!\w)"
    r"|(?:first|last|past|next|previous|over the|premiers?|derniers?|tous les|ersten|dans les"
    r"|after)\s*$"
)
_LONGEST: Final = 60


def _length(found: re.Match[str]) -> Months | None:
    factor = next(size for n, (_, size) in enumerate(_UNITS_OF_TIME) if found[f"u{n}"])
    least = int(found["least"])
    most = int(found["most"] or least)
    months = Months(least=max(1, round(least * factor)), most=max(1, round(most * factor)))
    return months if 0 < least <= most and months.most <= _LONGEST else None


def _lasts(text: str) -> Months | None:
    """How long a job lasts, from the first sentence that says it."""
    for found in _LENGTH.finditer(text):
        before = re.split(r"[.\n;]", _before(text, found.start(), 70))[-1]
        after = re.split(r"[.\n;]", _after(text, found.end(), 45))[0]
        is_length = _ABOUT_LENGTH.search(before) or _ABOUT_LENGTH.search(after)
        if not is_length or _NOT_LENGTH.search(before) or _NOT_LENGTH.search(after):
            continue
        if months := _length(found):
            return months
    return None


# -- Experience -----------------------------------------------------------------------------------

_COUNTS: Final = {
    "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8,
    "ten": 10, "un": 1, "une": 1, "deux": 2, "trois": 3, "quatre": 4, "cinq": 5, "dix": 10,
    "zwei": 2, "drei": 3, "vier": 4, "funf": 5, "dos": 2, "tres": 3, "cinco": 5, "dois": 2,
}  # fmt: skip
_COUNT = rf"(?P<years>\d{{1,2}}|{'|'.join(_COUNTS)})"
_YEARS_ASKED = re.compile(
    rf"(?<![\w.,-]){_COUNT} ?\+?(?: ?(?:-|–|—|to|a|bis|or|ou|/) ?\d{{1,2}})? ?\+?(?: \(\w+\))? ?"
    r"(?:years?|yrs?|ans?|annees?|jahren?|anos?|anni|jaar)(?!\w)'?"
    r"(?P<after>[^.\n;]{0,60})"
)
_EXPERIENCE = re.compile(
    r"experien\w*|berufserfahrung|erfahrung|esperienza|ervaring|erfarenhet|doswiadczen\w*"
)
# "With more than 15 years of experience, our company ..."
_OF_THE_COMPANY = re.compile(
    r"(?<!\w)(?:forte? de|building on|our|nos|notre|unsere\w*|depuis|company with|over the)"
    r"(?: \w+){0,4} ?$"
)
_ASKS = re.compile(r"(?:experien\w*|erfahrung|esperienza|ervaring)[^.\n;]{0,40}$")
_NO_EXPERIENCE = _any_of(
    r"no (?:prior |previous )?(?:\w+ )?experience (?:is )?(?:needed|required|necessary)",
    r"(?:sans|aucune) experience", r"debutante?s? acceptee?s?", r"keine (?:vor)?(?:erfahrung|"
    r"kenntnisse)", r"quereinsteiger\w*", r"sem experiencia", r"sin experiencia",
    r"non e richiesta esperienza", r"geen ervaring", r"no experience\?",
)  # fmt: skip


def _experience(text: str) -> int | None:
    """The years of experience that a text asks for first."""
    for found in _YEARS_ASKED.finditer(text):
        before = _before(text, found.start(), 60)
        if _OF_THE_COMPANY.search(before):
            continue
        if _EXPERIENCE.search(found["after"]) or _ASKS.search(before):
            named = found["years"]
            years = int(named) if named.isdigit() else _COUNTS[named]
            if years <= 20:
                return years
    return 0 if _NO_EXPERIENCE.search(text) else None


# -- Everything -----------------------------------------------------------------------------------


def _workplace(text: str) -> Workplace | None:
    """Hybrid before the others: "remote work two days a week" names both."""
    named = set(_named(_WORKPLACE_IN_TEXT, text))
    order: Sequence[Workplace] = ("remote", "hybrid", "on_site")
    if "hybrid" in named and "remote" in named:
        order = ("hybrid",)
    return next((workplace for workplace in order if workplace in named), None)


def terms_in(text: str) -> JobTerms:
    """What the text of a job says about its terms."""
    plain = re.sub(r"[^\S\n]+", " ", nfkd_key(text).replace("’", "'"))
    contracts = tuple(_named(_CONTRACTS, plain))
    return JobTerms(
        workplace=_workplace(plain),
        # A text that names three of them is about the company, and not about this job.
        contracts=contracts if len(contracts) < 3 else (),
        hours=tuple(_named(_HOURS, plain)),
        pay=_pay(plain),
        starts=_starts(plain),
        lasts=_lasts(plain),
        experience=_experience(plain),
    )


def without_terms(text: str) -> str:
    """The words of a text, in small letters, without those for a contract, hours, a workplace, a
    length and a month."""
    plain = nfkd_key(text)
    for forms in (_CONTRACTS, _CONTRACTS_IN_LINE, _HOURS, _WORKPLACE_IN_LINE):
        for form in forms.values():
            plain = form.sub(" ", plain)
    for form in (_LENGTH, _NAMED_MONTH, _NUMBERED_MONTH, _WRITTEN_MONTH):
        plain = form.sub(" ", plain)
    return plain


def terms_in_lines(title: str, lines: Iterable[str]) -> JobTerms:
    """What the title of a job and the short labels next to it say about its terms."""
    labels = [title, *filter(None, lines)]
    workplace: Workplace | None = next(
        (named for label in labels if (named := workplace_in(label))), None
    )
    lengths = (_LENGTH.search(nfkd_key(label)) for label in labels)
    return JobTerms(
        workplace=workplace,
        contracts=next(filter(None, map(contracts_in, labels)), ()),
        hours=next(filter(None, map(hours_in, labels)), ()),
        starts=starts_in(title),
        lasts=next(filter(None, (_length(found) for found in lengths if found)), None),
    )
