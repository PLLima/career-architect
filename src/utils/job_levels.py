"""
What kind of job a job is: an internship, a job for students or graduates, one with experience,
one that leads others, a doctorate, or volunteering.

Its title says so, or the kind of contract next to it, in the languages in which jobs are
offered. The words are tricky: "Internal Audit", "Stage 0 Welder" and "Campus Recruiter" are no
internships, and "Senior Living" is a home. A title that only hints at students or beginners is
`unclear`, and never left out without a look at the text.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping, Sequence
from typing import Final, Literal, get_args

# What a person can look for.
ChosenLevel = Literal[
    "internship", "apprenticeship", "student_job", "graduate", "regular", "senior", "lead",
    "doctoral", "volunteering",
]  # fmt: skip
# `unclear` always passes, and says so.
JobLevel = ChosenLevel | Literal["unclear"]
CHOSEN_LEVELS: Final[tuple[ChosenLevel, ...]] = get_args(ChosenLevel)
EVERY_LEVEL: Final[frozenset[JobLevel]] = frozenset((*CHOSEN_LEVELS, "unclear"))
# Until v3.2.0, there were four. What was chosen then means these now, so that nobody loses a job.
_SINCE_THEN: Final[dict[ChosenLevel, tuple[ChosenLevel, ...]]] = {
    "graduate": ("graduate", "doctoral"),
    "regular": ("regular", "senior", "lead"),
}
_KNOWN_THEN: Final[tuple[ChosenLevel, ...]] = (
    "internship", "apprenticeship", "graduate", "regular",
)  # fmt: skip
_BEFORE_THEN: Final[dict[ChosenLevel, ChosenLevel]] = {
    now: before for before, levels in _SINCE_THEN.items() for now in levels
}


def levels_since(levels: Iterable[ChosenLevel]) -> list[ChosenLevel]:
    """The levels of today for those that an older version of the app stored."""
    return [now for level in levels for now in _SINCE_THEN.get(level, (level,))]


def levels_before(levels: Iterable[ChosenLevel]) -> list[ChosenLevel]:
    """The levels that an older version of the app knows for those of today."""
    before: list[ChosenLevel] = [_BEFORE_THEN.get(level, level) for level in levels]
    return [level for level in _KNOWN_THEN if level in before]


def _any_of(*forms: str) -> re.Pattern[str]:
    return re.compile(rf"(?<!\w)(?:{'|'.join(forms)})(?!\w)", re.IGNORECASE)


# People who look after interns and students, and buildings that are called a campus.
_ABOUT_THEM = _any_of(
    r"(?:interns?|internships?|volunteers?) program(?:me)?s?"
    r" (?:manager|lead|coordinator|specialist|administrator)",
    r"(?:volunteers?|student) (?:coordinator|manager|engagement|services|success|affairs|support"
    r"|counsell?or|life|experience|housing|finance|advis\w+|wellbeing)",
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
    r"academy recruit\w*", r"freiwilligenmanagement",
)  # fmt: skip
# "Stage" is an internship in French, Dutch and Italian, and a part of a rocket, a theater or the
# life of a company in English.
_STAGE = (
    r"(?<!early )(?<!early-)(?<!late )(?<!late-)(?<!growth )(?<!growth-)(?<!seed )(?<!multi-)"
    r"(?<!second )(?<!first )(?<!upper )(?<!senior )(?<!on )(?<!on-)(?<!any )(?<!all )"
    r"(?<!mid-)stages?(?![ -]?(?:\d|[ivx]+\b|manag|hand|system|structur|light|produc|technic|direct"
    r"|test|engineer\b|separat|company|compani|startup|design|set|fluids?\b))"
)
_LEVEL_WORDS: Final[Mapping[JobLevel, re.Pattern[str]]] = {
    "internship": _any_of(
        r"interns?", r"internships?", _STAGE, r"stagiaires?", r"stagiair", r"c[ée]sures?",
        r"off[ -]?cycle", r"gap[ -]year", r"summer (?:analyst|associate|student)s?",
        r"(?:industrial|student|summer|year(?:[ -]long)?|\d+[ -]months?) placements?",
        r"placements? (?:students?|year)", r"co-?ops?", r"\w*prakti(?:k(?:um|a)|kant\w*)",
        r"\w*praktikant(?:in|:in|\*in|/in)?", r"praxissemester", r"famulatur",
        r"praktikplats\w*", r"est[áa]gios?", r"estagi[áa]ri[oa]s?", r"tirocini[oa]",
        r"tirocinante", r"stagist[aei]", r"pr[áa]cticas", r"practicantes?", r"becari[oa]s?",
        r"pasant[ií]as?", r"pasantes?", r"fin d['’][ée]tudes", r"pfe", r"praktyk(?:i|ant\w*)",
        r"sta[żz]yst\w*", r"st[áa]ž\w*", r"\w*harjoittelija\w*", r"gyakornok\w*",
        r"(?:meewerk|afstudeer|student|snuffel)stages?", r"sta[żz]e?", r"praktik",
        r"praksisplass\w*", r"praks[ae]", r"harjoittelu\w*", r"stagi(?:u|ar\w*)",
        r"staj(?:yer\w*)?", r"magang\w*", r"th[ựu]c t[ậa]p(?: sinh)?", r"стаж[её]р\w*",
        r"стажант\w*", r"стажировк\w*", r"стажуван\w*", r"практикант\w*", r"πρακτικ[ήη] [άα]σκηση",
        r"ασκο[ύυ]μεν\w*", r"מתמח\w*", r"התמחות", r"متدرب\w*", r"تدريب (?:صيفي|تعاوني)",
    ),
    "apprenticeship": _any_of(
        r"apprentices?(?:hips?)?", r"apprenti(?:e|s|es|\(e\)|\.e|·e)?", r"apprentissages?",
        r"altern(?:ances?|ant(?:e|s|es|\(e\)|\.e|·e)?)", r"contrat pro(?:fessionnalisation)?",
        r"ausbildung\w*", r"auszubildende\w*", r"azubis?", r"duales? studi\w+", r"lehrlinge?",
        r"lehrstellen?", r"umschulung\w*", r"aprendi(?:z|zes|ces)", r"apprendist[ai]",
        r"werkend leren", r"opleidings?plaats\w*", r"leerling\w*", r"l[äæ]rlinge?\w*",
        r"oppisopimus\w*", r"apprendistat[oi]", r"u[čc]e[ňn]", r"uczeń", r"nauka zawodu",
        r"młodocian\w*", r"çırak\w*", r"\w*elev(?:plads)?", r"bbl", r"naučnik\w*", r"ucenic\w*",
        r"pemagangan", r"học việc", r"ученик\w*", r"учень", r"учн\w+", r"чирак\w*",
        r"μαθητεία\w*", r"μαθητευ[όο]μεν\w*", r"חני(?:ך|כ\w+)",
    ),
    "student_job": _any_of(
        r"werkstudent\w*", r"(?:working|summer|part[ -]time) students?", r"jobstudent\w*",
        r"studentische\w*", r"student (?:workers?|assistants?|associates?|jobs?|employees?)",
        r"studenten?(?:job|bijbaan|aushilfe)\w*", r"bijbaan\w*", r"ferienjobs?",
        r"jobs? (?:[ée]tudiants?|d['’][ée]t[ée])", r"studenter?med\w+", r"studiejobs?",
        r"student(?:jobb|en ?baan)\w*", r"(?:deltids|extra)jobb student\w*",
        r"praca dla student\w+", r"práce pro studenty", r"φοιτητ\w+", r"brigád\w*", r"diákmunk\w*",
        r"studentski posao", r"lavor[oi] per studenti", r"job studen[țt]i",
        r"part[ -]time (?:öğrenci\w*|mahasiswa)", r"việc làm thêm\b.*", r"(?:для|за) студент\w+",
        r"ל?סטודנט\w*", r"للطلاب",
    ),
    "doctoral": _any_of(
        r"(?:ph\.?d|doctoral) (?:positions?|students?|candidates?|thes[ie]s|projects?"
        r"|scholarships?|studentships?|researchers?|fellow\w*|residents?|residency)",
        r"doctorante?s?", r"doktorand\w*", r"promovend\w*", r"promotionsstelle\w*",
        r"dottorand[oaie]", r"doutorand[oa]s?", r"th[èe]ses? (?:cifre|de doctorat)", r"cifre",
        r"(?:post|pre)[ -]?doc\w*", r"ph\.?d\.?[ -](?:stipendiat|studerende|student)\w*",
        r"stipendiat\w*", r"doctorad[oa]s?", r"dout?ora(?:do|mento)s?", r"dottorat[oi]",
        r"dokto(?:rant|rat)\w*", r"doctorand\w*", r"väitöskirja\w*", r"tohtorikoulutett\w*",
        r"аспирант\w*", r"аспірант\w*", r"докторант\w*", r"υποψήφι\w+ διδάκτ\w+",
        r"διδακτορικ\w*", r"דוקטורנט\w*",
    ),
    "volunteering": _any_of(
        r"(?:e-)?volunteer(?:s|ing)?", r"b[ée]n[ée]vol\w*", r"volunt[áa]ri\w*", r"ehrenamt\w*",
        r"vrijwillig\w*", r"frivillig\w*", r"service civique", r"freiwilliges \w+ jahr",
        r"fsj\w*", r"bfd\w*", r"\w*freiwilligendienst\w*", r"zivildienst\w*", r"volontariato",
        r"wolontari\w*", r"dobrovo[ľl]n[íi]\w*", r"volontir\w*", r"volonter\w*", r"önkéntes\w*",
        r"vapaaehtoi\w*", r"gönüllü\w*", r"relawan\w*", r"sukarela\w*", r"voluntar",
        r"tình nguyện\b.*", r"волонт[её]р\w*", r"добровол[её]?ц\w*", r"εθελοντ\w*", r"מתנדב\w*",
        r"متطوع\w*", r"تطوع",
    ),
    "graduate": _any_of(
        r"(?:new|recent|fresh|young|university|college)[ -]grad(?:uate)?s?", r"graduates?",
        r"grads?", r"trainees?(?:ship)?", r"early[ -]careers?", r"entry[ -]level", r"juniors?",
        r"jr\.?", r"jeunes? dipl[ôo]m[ée](?:s|e|es)?", r"nouve(?:llement|aux) dipl[ôo]m[ée]s?",
        r"premier emploi", r"primer empleo", r"rotational program(?:me)?", r"ph\.?ds?",
        r"docto(?:ral|rat)\w*", r"rec[ée]m[ -]formad[oa]s?",
        r"reci[ée]n (?:graduad|titulad|egresad)[oa]s?",
        r"berufseinsteiger\w*", r"absolvent\w*", r"referendar\w*", r"neolaureat[oaie]",
        r"startersfunctie", r"nyutexaminera\w*", r"nyuddanne\w*", r"ny(?:utdanne|examinera)\w*",
        # The first years of a journalist in Germany, and the French contract abroad.
        r"volontariat(?: international)?", r"absolwent\w*", r"m[łl]odsz[yae]\w*", r"pripravnik\w*",
        r"pályakezdő\w*", r"frissdiplom[áa]s\w*", r"vastavalmistun\w*", r"yeni mezun\w*",
        r"lulusan baru", r"mới (?:ra trường|tốt nghiệp)", r"младш\w+", r"молодш\w+",
        r"млад специалист", r"(?:без опыта|без досвіду)\b.*", r"выпускник\w*", r"випускник\w*",
        r"απ[όο]φοιτ\w*", r"ללא ניסיון", r"حديث\w* التخرج",
    ),
    "unclear": _any_of(
        r"students?", r"[ée]tudiant(?:e|s|es)?", r"estudantes?", r"estudiantes?", r"campus",
        # Paid for years in Germany, and without pay in Sweden.
        r"volont[äa]r\w*", r"opiskelija\w*",
        r"early[ -]talents?", r"fellows?(?:hips?)?", r"talent (?:pool|community)", r"academy",
        r"(?:master'?s?|bachelor'?s?)[ -]thesis", r"masterarbeit", r"abschlussarbeit\w*",
        r"spring weeks?", r"(?:insight|discovery|open|sneak peek)"
        r" (?:day|week|program(?:me)?)s?", r"stud\.", r"candidature spontan[ée]e",
        r"spontaneous application", r"open application", r"interest form",
        # A job that begins in a certain year is mostly one for students or graduates.
        r"20(?:2[6-9]|3\d)", r"['’]2[6-9](?:/['’]?2[7-9])?",
    ),
}  # fmt: skip
# Languages that put no space between words.
_EAST_ASIAN: Final[Mapping[JobLevel, re.Pattern[str]]] = {
    "internship": re.compile(r"インターン(?!ナ)|实习|實習|인턴|ฝึกงาน"),
    "apprenticeship": re.compile(r"学徒|學徒|見習い|견습생|도제"),
    "student_job": re.compile(r"学生兼职|工讀生|学生アルバイト|학생 ?아르바이트|พาร์ทไทม์นักศึกษา"),
    "graduate": re.compile(r"新卒|校招|校园招聘|应届|應屆|管培生|儲備幹部|신입|จบใหม่"),
    "doctoral": re.compile(r"博士(?:后|後|生|研究員|課程)|박사(?:후|과정)"),
    "volunteering": re.compile(r"ボランティア|志愿者|志工|자원봉사|อาสาสมัคร"),
}
# A French contract for graduates abroad. In small letters it is a word like any other.
_ABROAD: Final[Mapping[JobLevel, re.Pattern[str]]] = {
    "graduate": re.compile(r"(?<!\w)V\.?I\.?E\.?(?!\w)")
}

_SENIOR = _any_of(
    # Not "Senior Living", which is a home.
    r"seniors?(?! (?:living|care|services|centers?|citizens?|homes?|housing|residences?|day))",
    r"sr\.?", r"sênior", r"principal", r"experienced", r"confirm[ée]e?s?", r"berufserfahren\w*",
    r"exp[ée]riment[ée]e?s?",
    # Not "Staff Nurse"
    r"staff\+?(?= (?:\w+ ){0,3}(?:engineer|scientist|developer|designer|researcher|architect"
    r"|manager|analyst))",
    r"(?:engineer|developer|scientist|analyst|designer|technician) (?:iii|iv|v|[345])",
)  # fmt: skip
_LEADS = _any_of(
    r"heads?(?! (?:office|start|hunt\w*))", r"director[ae]?s?", r"direct(?:eur|rice)s?",
    r"diret(?:or|ora|tore|trice)", r"direktor\w*", r"vp", r"vice[ -]president", r"chief",
    r"c[eftio]o",
    r"(?:general|engineering) manager", r"team ?lead(?:er)?s?", r"superintendent", r"jef[ea]",
    r"(?:team|abteilungs|bereichs|filial|gruppen|markt|standort|betriebs|personal|schicht)leit\w*",
    r"responsables?(?! (?:ai|ia)\b)", r"responsabile", r"gerente", r"capo(?:area| \w+)",
    r"chef(?:fe)? (?:de |d['’])(?:service|[ée]quipe|d[ée]partement|rayon|secteur)",
)  # fmt: skip
# "Lead Engineer" is about experience, and often about people, too. Not "Lead Generation".
_LEAD = _any_of(r"leads?(?! (?:gen\w*|manag\w+|nurtur\w+|time|qualif\w+|free))", r"leader")
# These look after other people, and are named like any other job.
_MANAGES = _any_of(
    r"(?:store|shop|branch|restaurant|hotel|plant|area|regional|district|office|shift|floor|duty"
    r"|night|department|kitchen|warehouse|site) manager", r"supervisor\w*", r"fore(?:man|woman)",
)  # fmt: skip
# Nobody begins with these, whatever year the title names.
_NO_BEGINNER = _any_of(r"manager", r"pleno", r"staff\+?")
_PERMANENT = _any_of(r"cdi", r"permanent", r"unbefristet\w*")
_FULL_TIME = _any_of(r"full[ -]?time", r"cdi", r"permanent")
_EMPLOYED = _any_of(r"full[ -]?time", r"regular", r"employee-regular")
# "Stage 6 mois Ingénieur": in front of a kind of contract, the word is never a part of a rocket.
_STAGE_CONTRACT = re.compile(r"\W*stage\b", re.IGNORECASE)
# What the text of a job says about it when its title does not.
_IN_TEXT = _any_of(
    r"(?:this|our|the|summer|\d+[ -](?:week|month)s?) internships?(?: program(?:me)?)?",
    r"as an intern", r"our interns", r"interns (?:will|work|join|are)",
    r"(?:ce|notre|un|votre) stage", r"en stage", r"stage de \d+", r"stage conventionn[ée]",
    r"this (?:off-cycle|co-?op|placement)", r"(?:este|nosso|o) est[áa]gio", r"das praktikum",
)  # fmt: skip
_TEXT_CHARS = 6_000


# Those that a title names on purpose, the ones first that say more than the others:
# "Graduate Engineer Internship", "Working Student or Intern", "PhD Intern".
_FOR_STUDENTS: Final[Sequence[JobLevel]] = ("internship", "apprenticeship", "student_job")
_NAMED_FIRST: Sequence[Sequence[JobLevel]] = (
    _FOR_STUDENTS, ("doctoral", "volunteering"), ("graduate",), ("unclear",),
)  # fmt: skip


def _named_in(text: str) -> tuple[JobLevel, ...]:
    """The levels that a title or a kind of contract names, without those with experience."""
    plain = _ABOUT_THEM.sub(" ", text)

    def names(level: JobLevel) -> bool:
        forms = (_LEVEL_WORDS[level], _EAST_ASIAN.get(level), _ABROAD.get(level))
        return any(form.search(plain) for form in forms if form)

    for levels in _NAMED_FIRST:
        found: tuple[JobLevel, ...] = tuple(level for level in levels if names(level))
        if found:
            return found
    return ()


def without_kinds(text: str, levels: Iterable[JobLevel]) -> str:
    """A text without the words for some kinds of jobs."""
    for level in levels:
        for form in (_LEVEL_WORDS.get(level), _EAST_ASIAN.get(level), _ABROAD.get(level)):
            text = form.sub(" ", text) if form else text
    return text


def kind_named_at(text: str, *, at_end: bool = False) -> int:
    """How many letters a word for interns, apprentices or students has where a text begins or
    ends; 0 without one there."""
    forms = [_LEVEL_WORDS[level] for level in _FOR_STUDENTS]
    if not at_end:
        return max((found.end() for form in forms if (found := form.match(text))), default=0)
    ends = (found for form in forms for found in form.finditer(text) if found.end() == len(text))
    return max((len(text) - found.start() for found in ends), default=0)


def _with_experience(title: str) -> tuple[JobLevel, ...]:
    """The levels of a job that is not for beginners: "Senior Director" is of two."""
    is_both = _LEAD.search(title)
    is_senior = is_both or _SENIOR.search(title)
    if is_both or _LEADS.search(title):
        return ("senior", "lead") if is_senior else ("lead",)
    if _MANAGES.search(title):
        return ("senior", "lead") if is_senior else ("regular", "lead")
    return ("senior",) if is_senior else ("regular",)


def _levels_of_contract(contract: str) -> tuple[JobLevel, ...]:
    return ("internship",) if _STAGE_CONTRACT.match(contract) else _named_in(contract)


def _level_among_beginners(named: tuple[JobLevel, ...], contract: str) -> tuple[JobLevel, ...]:
    """
    The level of a job that only its department or its contract calls one for beginners.
    "Students & Graduates" is the name of a part of a company, and not of one level: only a job
    for good says for whom of them it is, such as "Campus" with "Regular".
    """
    if not named:
        return ("regular",)
    is_for_good = "internship" not in named and _EMPLOYED.search(contract)
    return ("graduate",) if is_for_good else ("unclear",)


def levels_of(title: str, contract: str = "", department: str = "") -> tuple[JobLevel, ...]:
    """
    For whom a job is, as its title says, then its kind of contract, and then its department.
    It can be for several: "Stage ou alternance".
    """
    in_title = _named_in(title)
    if in_title and in_title[0] in _FOR_STUDENTS:
        return in_title
    by_contract = _levels_of_contract(contract)
    if by_contract and by_contract != ("unclear",):
        return by_contract
    named = in_title or by_contract
    if named and named != ("unclear",):
        return named
    experience = _with_experience(title)
    # "Candidature spontanée" with a permanent contract
    is_no_beginner = _NO_BEGINNER.search(title) or _PERMANENT.search(contract)
    if experience != ("regular",) or is_no_beginner:
        return experience
    if named and _FULL_TIME.search(title):
        # "Campus Quantitative Trader (Full-Time)"
        return ("graduate",)
    return in_title or _level_among_beginners(named or _named_in(department), contract)


def level_in_text(levels: tuple[JobLevel, ...], text: str) -> tuple[JobLevel, ...]:
    """The levels of a job once its text is known, which settles many of the unclear ones."""
    if levels == ("unclear",) and _IN_TEXT.search(text[:_TEXT_CHARS]):
        return ("internship",)
    return levels
