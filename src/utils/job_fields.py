"""
Which field of work a job is in, as its title says: the fields that the app knows, and the ones
that are none of them, such as marketing. Between the two are titles that name no field at all
("Summer Analyst", "Intern 2027"). Those are never left out before their text was read.

A title is in English, French or Portuguese, or in the English of a German or Dutch employer.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Final

from src.utils.latex_formatting import nfkd_key


def _any_of(*forms: str) -> re.Pattern[str]:
    return re.compile(rf"(?<![\w+])(?:{'|'.join(forms)})(?![\w+])")


@dataclass(frozen=True)
class Field:
    """A field of work, with the words that name it, without accents and in small letters."""

    name: str
    # These say what the work is, whatever else stands in the title.
    clear: re.Pattern[str]
    # These can also be about the product or the customer: "AI Policy", "Cloud Sales".
    loose: re.Pattern[str]


FIELDS: Final[Mapping[str, Field]] = {
    "quant": Field(
        "Quantitative Finance",
        _any_of(
            # Not "Études quantitatives", which ask customers, nor "Hydrogéologie quantitative".
            r"(?<!etudes )(?<!geologie )quant(?:s|itati(?:ve|ves|f|fs|vo|va))?", r"strats?",
            r"trad(?:er|ers|eur|eurs|euse)", r"algorithm develop\w+", r"algo(?:rithmic)? trading",
            r"systematic", r"market[ -]mak\w+", r"financial engineer\w*", r"alpha research\w*",
            r"signal research\w*", r"sales (?:and|&) trading",
            r"derivatives? (?:pricing|model\w*|analyst|research\w*)",
            r"ingenieri[ea] financiere", r"modelisation financiere",
            r"pricing (?:model\w*|quant\w*)",
            r"(?:market|model|credit) risk (?:model\w*|quant\w*|analy\w+)", r"risk model\w*",
            r"off-cycle (?:markets|global markets)",
        ),
        _any_of(
            r"trading", r"derivatives", r"structur(?:er|ers|ing|eur)",
            r"structuration (?:de |des )?(?:produits|derives)", r"ficc",
            r"equit(?:y|ies)", r"fixed income", r"front[ -]office", r"global markets",
            r"salle(?:s)? de marches?", r"marches financiers", r"mercado financeiro",
            r"capital markets", r"hedge funds?", r"crypto", r"commodit(?:y|ies)", r"macro",
        ),
    ),
    "machine_learning": Field(
        "Machine Learning",
        _any_of(
            r"machine[ -]learning", r"ml(?:ops)?", r"deep[ -]learning", r"reinforcement learning",
            r"computer vision", r"vision par ordinateur", r"visao computacional", r"nlp",
            r"natural language\w*", r"llms?", r"gen(?:erative)?[ -]?ai", r"ia generative",
            r"(?:ai|ia) (?:engineer\w*|research\w*|scien\w+|develop\w+|technolog\w+|intern\w*"
            r"|resident|safety|infrastructure|platform)",
            r"(?:ingenieure?|developpeur|developpeuse|engenheir[oa]|stage|stagiaire|estagio)"
            r" (?:en |em |de )?(?:ia|ai|intelligence artificielle|inteligencia artificial)",
            r"(?:research|applied|ai|ml) scien(?:ce|tist)s?",
            r"apprentissage (?:automatique|profond)", r"reseaux? de neurones",
            r"(?:chef(?:fe)? de projets?|developpement|solutions?|outils?|agents?|modeles?)"
            r" (?:de |d'|en )?ia", r"ia agentique",
            r"aprendizado de maquina", r"spatial ai", r"applied ai", r"ai/ml", r"rl",
            r"perception", r"model(?:l)?ing (?:engineer|scientist)", r"autonomy",
            r"(?:pre|post)[ -]?training", r"(?:graph)?rag",
        ),
        _any_of(
            r"ai", r"ia", r"artificial intelligence", r"intelligence artificielle",
            r"inteligencia artificial", r"research engineer",
            r"(?:foundation|language|large|world) models?",
        ),
    ),
    "data": Field(
        "Data",
        _any_of(
            r"data (?:engineer\w*|scien\w+|analy\w+|architect\w*|develop\w+|platform|research\w*"
            r"|model\w*|quality|ops|intern|steward|manage\w+)",
            r"(?:ingenieure?|analyste?|architecte|scientifique|stage|stagiaire|consultante?|chef de"
            r" projet|engenheir[oa]|analista|cientista|estagio) (?:en |em |de |des |big )?"
            r"(?:data|donnees|dados|bi)",
            r"science des donnees", r"ciencia de dados", r"big data", r"business intelligence",
            r"statistic(?:s|ian|al)", r"statistiques?", r"statisticien(?:ne)?", r"data",
            r"analytics engineer\w*", r"database\w*", r"bases? de donnees",
        ),
        _any_of(r"analytics", r"donnees", r"dados", r"insights?", r"bi"),
    ),
    "software": Field(
        "Software Engineering",
        _any_of(
            r"software", r"logiciel(?:s|le|les)?", r"swe", r"sde",
            r"(?<!business )developers?",
            r"(?<!business )developp(?:eur|euse)s?(?! commercial| des ventes| d'affaires)",
            # Alone, the word is about products, skills and sales, too.
            r"developpements? (?:informatique|web|mobile|applicatif|full[ -]?stack|embarque"
            r"|java|python|c\+\+|firmware|(?:d'|de )?(?:applications?|logiciels?|firmware))",
            r"desenvolved(?:or|ora|ores)", r"desenvolvimento de (?:software|sistemas)",
            r"programm(?:er|ers|ing|eur)", r"programad(?:or|ora)", r"full[ -]?stack",
            r"back[ -]?end", r"front[ -]?end",
            r"(?:web|mobile|ios|android) (?:engineer\w*|develop\w*)",
            r"mobile", r"ios", r"android", r"python", r"java", r"typescript", r"javascript",
            r"react", r"\.net", r"c#", r"golang", r"scala",
            r"game(?:play)? (?:engineer|programmer)",
            r"(?<!support )(?<!technicien )(?<!assistance )informatique",
            r"engenh(?:aria|eir[oa]) de (?:software|computacao)", r"ciencia da computacao",
            r"computer science", r"(?:test|qa) automation", r"formal (?:methods|verification)",
            r"softwareentwick\w+", r"entwickler\w*", r"forward deployed engineer\w*",
        ),
        _any_of(
            r"tech(?:nology|nologie)?", r"it", r"application engineer\w*",
            r"applications", r"product engineer\w*", r"computing", r"ti",
            r"systemes? d'information",
        ),
    ),
    "architecture": Field(
        "Systems and Cloud",
        _any_of(
            r"cloud", r"sre", r"site reliability", r"dev(?:sec)?ops", r"infrastructure"
            r" (?:engineer\w*|develop\w+|software|platform)", r"distributed systems?",
            r"platform engineer\w*", r"(?:software|solutions?|system\w*|cloud|enterprise|technical)"
            r" architect\w*", r"architecte? (?:logiciel|solutions?|technique|cloud|si|systeme)s?",
            r"arquitet[oa] de (?:solucoes|software|sistemas|nuvem)", r"kubernetes",
            r"ci ?[-/&]? ?cd", r"administrat(?:eur|rice|ion) (?:des )?(?:systemes?|reseaux?)",
            r"systemes? (?:et|&) reseaux?", r"reseaux? (?:informatiques?|telecoms?)",
            r"network (?:engineer\w*|develop\w+|reliability)", r"production engineer\w*",
            r"linux engineer\w*", r"systems engineer\w*", r"ingenieure? (?:systemes?|reseaux?|cloud"
            r"|devops|infrastructures?)", r"engenheir[oa] de (?:infraestrutura|redes|sistemas)",
            r"trading systems?", r"mlops", r"operations engineer\w*", r"windows engineer\w*",
            r"it (?:operations|systems?|infrastructure)",
        ),
        _any_of(
            # Not "réseau" and "système", which are also those of water, heat and brakes.
            r"infrastructure", r"platforms?", r"systems", r"network",
        ),
    ),
    "low_level": Field(
        "Low-Level Systems",
        _any_of(
            r"embedded", r"firmware", r"low[ -]latency", r"low[ -]level", r"kernel", r"compilers?",
            r"fpga", r"asic", r"rtl", r"silicon", r"c\+\+(?:1\d|2\d)?", r"rust", r"c/c\+\+",
            r"operating systems?", r"real[ -]time", r"robot(?:ic|ics|ique|iques|ica|ique)",
            r"graphics?", r"rendering", r"gpu", r"cuda", r"hpc", r"high[ -]performance computing",
            r"embarque(?:s|e|es)?", r"embarcad[oa]s?", r"systemes? temps reel",
            r"drivers? (?:dev\w*"
            r"|engineer)", r"device drivers?", r"performance engineer\w*", r"gnc",
            r"flight software",
            r"(?:hardware|design) verification", r"hardware (?:engineer\w*|design\w*|develop\w*)",
            r"digital (?:design|circuits?)", r"electronique numerique", r"avionics",
            r"simulation (?:engineer|software|platform)\w*", r"systems? on chip",
            r"controls? (?:engineer|software)\w*", r"autonomous systems?", r"drones?", r"uav",
        ),
        _any_of(r"hardware", r"autonomy", r"algorithms?", r"algorithmes?"),
    ),
    "security": Field(
        "Cybersecurity",
        _any_of(
            r"cyber[ -]?(?:security|securite|seguranca|defen[cs]e)?", r"cybersecurit[ey]",
            r"(?:security|appsec|infosec) (?:engineer\w*|research\w*|analy\w+|software|develop\w+)",
            r"(?:application|information|product|cloud|network|software) security",
            r"red team\w*", r"pentest\w*", r"cryptograph\w+", r"securite (?:informatique|si)",
            r"seguranca da informacao", r"securite des (?:systemes|reseaux|donnees|applications)",
        ),
        # Not "sécurité", which is mostly that of people at work, or the name of a department.
        _any_of(r"security"),
    ),
}  # fmt: skip

# Work in none of these fields. One of these words does not count next to a clear one: "Software
# Engineer, Marketing" writes software.
_OTHER_WORK = _any_of(
    r"marketing", r"sales", r"ventes?", r"vendas", r"commercial\w*", r"comercial",
    r"vendeu(?:r|se)",
    r"business (?:develop\w+|operations|partner\w*|manager)", r"sdr", r"bdr", r"gtm",
    r"go-to-market",
    r"(?:key )?account(?:s)?(?: \w+)? (?:executive|manager|director|partner)s?",
    r"account manag\w+",
    r"customer\w*", r"client\w*", r"service client", r"support (?:specialist|associate|agent)",
    r"human resources", r"hr", r"rh", r"ressources humaines", r"recursos humanos", r"people",
    r"recruit\w*", r"recrut\w*", r"talent (?:acquisition|management|associate)",
    r"total rewards", r"legal", r"counsel", r"juridique",
    r"juriste",
    r"juridico", r"avocate?", r"lawyer", r"paralegal", r"compliance", r"conformite", r"audit\w*",
    r"account(?:ant|ants|ing)", r"comptab\w+", r"contab\w+", r"tax", r"fiscal\w*", r"treasury",
    r"tresorerie", r"payroll", r"paie", r"finance", r"financas", r"fp&a", r"controllers?",
    r"(?:financial|product|cost|export) control", r"controle(?:ur|use)?s? (?:de gestion|internes?"
    r"|qualite|financiere?s?|budgetaire)", r"controladoria", r"controle de gestao",
    r"(?<!protocoles de )(?<!systemes de )(?<!wireless )communications?", r"comunicacao",
    r"public relations",
    r"social media", r"content", r"contenu", r"seo", r"sea", r"copywrit\w+", r"editorial",
    r"journalis\w+",
    r"(?:product|graphic|ux|ui|ux/ui|visual|brand|interior|motion|web) design\w*", r"designer",
    r"events?", r"evenement\w*", r"eventos", r"office", r"administrati\w+", r"executive assistant",
    r"secretar\w+", r"receptionist", r"supply chain", r"logisti\w+", r"procurement", r"achats?",
    r"achet(?:eur|euse)", r"buyer", r"sourcing", r"real estate", r"immobilier", r"facilit(?:y|ies)",
    r"workplace", r"nurse", r"infirmi\w+", r"medical", r"clinical", r"pharma\w*", r"biolog\w+",
    r"chemi\w+", r"chimi\w+", r"technician", r"technicien(?:ne)?", r"tecnico", r"welder",
    r"machinist",
    r"fabricat\w+", r"assembl\w+", r"inspector", r"operator", r"warehouse",
    r"driver(?! (?:understanding|assist\w*|monitoring|software))", r"chef",
    r"cook",
    r"barista", r"cuisin\w+", r"mechanic(?:al|s)?", r"mecani\w+", r"civil", r"structur(?:al|es)",
    r"electrical", r"electrician", r"electrotechni\w+", r"materials?", r"materiaux",
    r"manufactur\w+",
    r"propulsion", r"production(?! engineer)", r"hvac", r"construction", r"btp", r"welding",
    r"environment\w*", r"sustainab\w+", r"rse", r"esg", r"polic(?:y|ies)",
    r"economi(?:st|sts|cs|ste)",
    r"government", r"public affairs", r"fundamental", r"investment\w*", r"investor\w*",
    r"private equity",
    r"venture capital", r"m&a", r"mergers", r"fusions", r"wealth", r"asset management",
    r"corporate",
    r"insurance", r"assurance(?! qualite)", r"underwrit\w+", r"loan\w*", r"mortgage", r"banking",
    r"(?:project|program|programme|product|office|store|shop|restaurant) manag\w+",
    r"product owner",
    r"chef(?:fe)? de projet", r"gerente", r"strategy", r"strategi(?:e|que|st)", r"estrategia",
    r"operations?", r"operacoes", r"teach\w*", r"tutor", r"instructor", r"writer", r"translator",
    r"(?<!pre-)(?<!post-)(?<!model )training", r"formation", r"security guard",
    r"agent de securite", r"retail", r"partnerships?",
    r"(?<!talent )communit(?:y|ies)", r"knowledge management", r"chess", r"pmo", r"affaires",
    r"travaux", r"dessinat(?:eur|rice)", r"projet(?:eur|euse)", r"photograph\w*", r"sommel\w+",
    r"magasini\w+", r"ouvrages",
)  # fmt: skip
# "Trade support" and the like settle trades that others made.
_NOT_TRADING = re.compile(
    r"trad(?:e|ing) (?:support|operations|compliance|investigations?|marketing|services|assistant)"
    r"|international trade|trade desk operations"
)
# In a text, a word counts only when it is more than the name of the company's product.
CLEAR_HITS: Final = 3
_TEXT_CHARS = 8_000


@dataclass(frozen=True)
class NamedFields:
    """What a title says about the field of a job."""

    fields: tuple[str, ...] = ()
    # Whether it names work in no field of the app.
    is_other: bool = False

    @property
    def says_nothing(self) -> bool:
        """Whether only the text of the job can tell."""
        return not (self.fields or self.is_other)


# "Ingénieur(e)", "Ingénieur·e", "Développeur/euse": the second ending of a French word.
_ENDINGS = re.compile(r"(?<=[a-z]{3})(?:\((?:n?e|euse|se|trice|rice)\)|[/·.](?:n?e|euse|se|trice"
                      r"|rice))s?(?![\w/])")  # fmt: skip


def _plain(text: str) -> str:
    """A text in the form of the words above."""
    return _ENDINGS.sub("", nfkd_key(text).replace("’", "'"))


def fields_in(title: str) -> NamedFields:
    """The fields that a title names. A clear word counts more than work in another field."""
    plain = _NOT_TRADING.sub(" operations ", " ".join(_plain(title).split()))
    clear = [key for key, known in FIELDS.items() if re.search(known.clear, plain)]
    loose = [key for key, known in FIELDS.items() if re.search(known.loose, plain)]
    is_other = bool(_OTHER_WORK.search(plain))
    if clear or (loose and not is_other):
        return NamedFields(tuple(key for key in FIELDS if key in clear or key in loose))
    return NamedFields(is_other=is_other)


def fields_in_text(text: str, least: int = CLEAR_HITS) -> tuple[str, ...]:
    """
    The fields that the text of a job is about, the one it speaks of the most first. Each has
    to be named `least` times.
    """
    plain = _plain(text[:_TEXT_CHARS])
    hits = {key: sum(1 for _ in re.finditer(known.clear, plain)) for key, known in FIELDS.items()}
    return tuple(sorted((key for key in hits if hits[key] >= least), key=lambda k: -hits[k]))


def fields_of_focus(names: Iterable[str], description: str) -> tuple[str, ...]:
    """
    The fields that a focus area of the Career Database means: by its name in any language, or
    else by its description; none when the app does not know them.
    """
    for text in (*names, description):
        if found := fields_in(text).fields:
            # Whoever works with models also works with their data.
            return (*found, "data") if found[0] == "machine_learning" else found
    return ()
