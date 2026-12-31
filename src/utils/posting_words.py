"""
The words by which a posting shows its parts: its headings, how a line of a list of tasks or of
a profile begins, and what a line says about itself. All of them are compared without capitals
and accents. The words of the headings, and the verbs that tasks begin with, are in a data file,
because they come from more than thirty languages.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from pathlib import Path
from typing import Final, Literal, get_args

from src.utils.latex_formatting import nfkd_key

# As the app shows them, which is also the order of the standard form that a model writes.
FormPart = Literal[
    "summary", "responsibilities", "requirements", "preferred", "conditions", "process", "team",
    "other",
]  # fmt: skip
FORM_PARTS: Final[tuple[FormPart, ...]] = get_args(FormPart)
# When a heading has words of several parts, the first of them counts.
_MOST_TELLING: Final[tuple[FormPart, ...]] = (
    "preferred", "process", "conditions", "requirements", "responsibilities", "team", "summary",
)  # fmt: skip


HEADINGS_FILE: Final = Path(__file__).resolve().parents[1] / "data" / "posting_headings.txt"
# Scripts without spaces show a whole heading as one word, and a sentence as a longer one.
_LONGEST_UNSPACED: Final = 12


def _form_of(word: str) -> str:
    """The pattern of a word of the file: * stands for any letters."""
    form = re.escape(word).replace(r"\*", r"[\w-]*")
    return rf"(?=.{{1,{_LONGEST_UNSPACED}}}\Z){form}" if word.startswith("*") else form


_WORDS_OF: Final = {
    name: "|".join(map(_form_of, words.split()))
    for name, words in re.findall(
        r"^\[(.+)\]\n([^\[]+)", nfkd_key(HEADINGS_FILE.read_text(encoding="utf-8")), re.MULTILINE
    )
}
# What names a part, and what else a heading is made of.
NAMING_WORDS: Final[Mapping[FormPart, re.Pattern[str]]] = {
    part: re.compile(_WORDS_OF[part]) for part in _MOST_TELLING
}
OTHER_WORDS: Final = re.compile(_WORDS_OF["*"])

# Headings with words of two parts, where the most telling one is not what they are about.
MEANT: Final[Mapping[FormPart, re.Pattern[str]]] = {
    "requirements": re.compile(
        r"(?:prerequis|profil|criteres|requirements?|qualifications?) .*\b(?:postuler|candidater"
        r"|candidature|apply|application|offre)"
    ),
    "responsibilities": re.compile(
        r"(?:les |vos |tes |nos |the |your )?(?:missions?|taches|tasks|activites?)"
        r"(?! (?:et|and|&) ).* (?:propos\w+|offr\w+|offer|periode)"
        r"|(?:l'|les |votre |ton )?objectif.*|(?:(?:en fonction|selon"
        r"|depending) .*)?(?:activites?|missions?|taches|tasks"
        r"|activities)\b"
        r".*\b(?:profile?)\b.*|(?:en fonction|selon|depending) .*\bprofile?\b.*"
        r"\b(?:activites?|missions?|taches|tasks|activities)\b.*"
    ),
}

# Headings that are more, or less, than their words. The order is that of the search.
NAMING_PHRASES: Final[Mapping[FormPart, re.Pattern[str]]] = {
    "preferred": re.compile(
        r"(?:буде круто|будет плюсом),? .*|(?:et |and |und )?(?:idealement|ideally|idealerweise)"
        r"|(?:les |le |un |a )?(?:petits? )?plus"
        r"|what (?:sets you apart|makes you stand out)|good to have|strong candidates may .*"
        r"|(?:bonus(?: points)?|even better|(?:it|that)(?:'d| would) be (?:great|fantastic|nice"
        r"|ideal)"
        r"|we(?:'d| would) love it) if .*"
        r"|(?:what )?we(?:'d| would) love to see|(?:it(?:'s| is| would be) )?an? (?:big |huge "
        r"|real )?"
        r"(?:plus|bonus|asset)\b.*|.*\b(?:nao obrigatori[ao]|no excluyente|not required"
        r"|optional)\)?"
    ),
    "process": re.compile(
        r"how to apply|(?:what|how) .*\b(?:hiring|recruitment|interview) process\b.*|(?:our "
        r"|the |notre |le )?process(?:us)?|what happens next|next steps?"
        r"|comment (?:postuler|candidater)"
        r"|prets? a nous rejoindre|deroulement des (?:entretiens|echanges)|interested"
        r"|interesse[es]?"
        r"|(?:etes-vous )?interesse.{0,4}|the process for .*|please (?:include|send)|to apply"
        r"|(?:te|le|vous) (?:interessa|interesse)"
    ),
    "conditions": re.compile(
        r"(?:.{3,60},? )?(?:what )?you(?:'ll| will) (?:get|receive|enjoy)(?! to\b)(?: .{1,30})?"
        r"|what (?:can you|you can) expect from us|what we (?:can |will |'ll )?(?:do for|give) you"
        r"|how we (?:take care of|look after|support|reward) you|(?:.* )?here's what you get"
        r"|we(?:'ll| will)? (?:also )?offer .*|das (?:kannst|konnen) .{0,10}von uns erwarten"
        r"|damit (?:punkten|begeistern|uberzeugen) wir.*"
        r"|ce que nous (?:t'|te |vous )?(?:apport|offr|propos)\w*.*"
        r"|what we(?:'ve| have) (?:prepared|got) .*|freue? (?:dich|sie sich) .*|(?:worauf"
        r"|darauf) .*freu\w*.*|what(?:'s| is) in it for you"
        r"|what (?:you can|to) expect.*|das gibt es (?:von|bei) uns|what we (?:offer|can (?:do"
        r"|offer))"
        r"|(?:therefore,? )?we offer|why you(?:'ll| will) love.*|(?:das |was )?(?:wir )?bieten"
        r"(?: wir)?.*|informations? (?:relatives?|complementaires?|supplementaires?|pratiques?).*"
        r"|informations? sur l.*|(?:the )?details|o que oferecemos.*"
    ),
    "requirements": re.compile(
        r"(?!.*\b(?:selected|apply|plus)\b).{3,100} (?:if(?: you(?: are| have|'re)?)?|si(?: tu"
        r"| vous)?|wenn(?: du| sie)?|als je"
        r"|(?:someone|somebody|people|students) who)"
        r"|(?:.{3,60} )?(?:якщо|если|ако ти|pokud|jesli)"
        r"|(?:what|who|whom) we(?:'re| are)? (?:look|search|expect|require|want|seek)\w*"
        r"(?: for| to see)?(?: (?:from|in) .{1,30})?|who we think .*|we work well with .*"
        r"|(?:.* )?this is what we(?:'re| are) looking for|what you offer|who can apply"
        r"|to (?:thrive|succeed|excel|be successful) .*"
        r"|(?:(?:was|wen|das) )?(?:wir )?(?:suchen|erwarten)(?: wir)?(?: von (?:dir|ihnen))?"
        r"|(?:damit|so) (?:begeister|uberzeug|punkte)\w+ (?:du|sie)(?: uns)?"
        r"|mit diesen eigenschaften .*|(?:cosa|chi) (?:stiamo )?cerc(?:hiamo|ando)"
        r"|(?:wat|wie) w(?:e|ij) (?:zoeken|vragen|verwachten).*"
        r"|voce .{3,60} se|.{3,60} (?:essere )?tu,? se"
        r"|ce qu(?:e nous|e l'on|'on) (?:attend|recherch|cherch|demand)\w*.*"
        r"|(?:lo |o |a |ingredientes )?(?:que|quien) (?:buscamos|procuramos"
        r"|esperamos).*"
        r"|(?:.{3,40}, )?(?:nous|on) recherch(?:ons|e) .{0,60}(?:personne|profil|candidate?).*"
        r"|who thrives .*|(?:vous (?:etes|avez)|tu (?:es|as))"
        r"|(?:om|over) (?:dig|deg|jou)|wie je bent|(?:dit|wat) heb je nodig|vi forestiller os.*"
        r"|vi (?:soker|ser etter|leder efter|forventer).*"
        r"|wat breng j(?:e|ij) .*|wie zoeken w(?:e|ij).*|what (?:makes|helps|will help) you .*"
        r"|(?:what )?(?:this|the) (?:role|job|position)"
        r" (?:demands|requires|needs).*"
        r"|who you are|about you|you|your background|(?:(?:what |who )?we(?:'re| are)"
        r"|(?:what|who) are we) looking for.*|we look for .*|what you(?:'ll| will)? (?:need"
        r"|bring|have)(?! to do).*"
        r"|you(?:'ll| will)? (?:have|need|bring|are)|must have|qui (?:es-tu|etes-vous)"
        r"|et (?:vous|toi)|a propos de (?:vous|toi)|(?:das|was) (?:bringst du|du) mit\w*"
        r"|wer du bist|requis|required|(?:the )?(?:\w+ )?candidates? (?:must|should|will)? ?"
        r"(?:be|have)?|desirable candidates|who should apply"
        r"|you (?:may|might|could|should|would) (?:be|apply|thrive|like).{0,20}"
        r"\bif\b.*|sobre voce|chi sei|wie ben jij|technologies|outils"
        r"|(?:l'|notre |votre |the |our )?(?:tech(?:nical)? (?:stack|environment)"
        r"|environnement technique|stack technique).*"
    ),
    "summary": re.compile(
        r"(?:description|descriptif|presentation) (?:de l'|de cette |d')(?:offre|annonce)"
        r"|(?:description of|about) (?:the|this) (?:offer|posting|advert)"
    ),
    "responsibilities": re.compile(
        r"(?:about )?the (?:role|job|position|opportunity|internship)"
        r"|das (?:vertrauen|ubertragen) wir .*|so sieht (?:dein|ihr) \w*tag .*"
        r"|you(?:'ll| will) be responsible .*|(?:.{3,60},? )?you(?:'ll| will) get to(?: do)?"
        r"|what you do|what (?:you(?:'ll| will)|will you)(?: be)? (?:do|work|own|learn|build"
        r"|achieve|accomplish"
        r"|deliver|drive|tackle).*|(?:the )?day[- ]to[- ]day"
        r"|(?:in this (?:role|position|internship),? |as an? .{3,60}, )?you(?:'ll| will)(?: be)?"
        r"|what you(?:'ll| will)? (?:have|need|get) to do.*|(?:your|a typical) (?:days?|week)\b.*"
        r"|das ist fur dich zu tun|sobre a vaga|das erwartet dich.*|was (?:dich|sie) erwartet"
        r"|wat ga je .{0,12}doen.*"
        r"|wat je (?:gaat|zal|zult) doen.*"
        r"|a day in the life.*"
    ),
    "team": re.compile(
        r"(?:about|who) (?:us|we are)|qui sommes[- ]nous|a propos(?: de (?:nous|l.*))?"
        r"|company (?:background|description|profile)"
        r"|(?:description|descripcion|descricao|presentation) (?:de l'|de la |da )"
        r"(?:entreprise|empresa|societe)"
        r"|about (?:the )?(?:company|team|group)|uber uns|wer wir sind|sobre (?:nos|a empresa)"
        r"|(?:por que|waarom) .*|quem somos|quienes somos|sobre nosotros|chi siamo|over ons"
        r"|wie zijn wij|warum .*"
        r"|(?:why|pourquoi) (?:join|choose|nous (?:rejoindre|choisir)|rejoindre|work (?:at|with"
        r"|for))"
        r".*"
        r"|how we(?:'re| are) different|life at .*|our (?:story|culture|values|mission|team)"
    ),
    "other": re.compile(
        r"(?:.{2,40} an )?equal (?:employment )?opportunit.*|eeo.*"
        r"|(?:our )?diversity(?:,? (?:and|&|equity"
        r"|statement).*)?"
        r"|(?:legal|privacy)(?: (?:notice|note|statement|policy|information|disclaimer).*)?"
        r"|itar .*|(?:our )?commitment to (?:diversity|equality|equity|inclusion).*"
        r"|accommodations?"
        r"|disclaimer.*|(?:please )?note"
    ),
}

# Below such a line, a page shows other jobs or its own links.
END_OF_POSTING: Final = re.compile(
    r"(?:offres?|jobs?|annonces?|positions?|vagas?|ofertas?|stellen(?:angebote)?) "
    r"(?:proches|similaires|du meme metier|semelhantes|similares|ahnliche.*)|similar jobs?.*"
    r"|(?:related|other|more) (?:jobs|positions|openings).*|ahnliche (?:jobs|stellen).*"
    r"|you (?:may|might) also (?:like|be interested in).*|signaler cette offre.*|nos conseils"
    r"|tous les articles|share this (?:job|position).*|create a job alert.*"
)
# What only a button says.
BUTTON: Final = re.compile(
    r"apply(?: now| here| for this job| online)?|postuler(?: .{0,40})?|je postule|lien copie"
    r"|back to (?:jobs|all jobs|search).*|(?:jetzt )?bewerben|candidatar-se|save(?: job)?|share"
    r"|partager|enregistrer|imprimer|print|copy link|read more|voir plus|en savoir plus"
    r"|li-[\w-]+|learn more|sign in|log in|se connecter|submit(?: application)?"
    r"|retour(?: aux offres)?"
)

# How a line begins that tells what somebody should be or know.
_PROFILE: Final = re.compile(
    r"(?:une? |des |de |d'|la |les |en tant qu')?(?:etudiant|formation "
    r"(?:bac|de|en|superieure|ingenieur|d')"
    r"|bac ?\+|(?:derniere|deuxieme|2e(?:me)?|3e(?:me)?) annee|diplom"
    r"|preparation (?:d'une? |de la |du )(?:diplom|derniere|master|bac|formation)"
    r"|titulaire|actuellement en|issue? d|(?:tres |fortes? )?(?:bonnes?|solides?|excellentes?"
    r"|premieres?) "
    r"(?:\w+ )?(?:connaissance|maitrise|competence|capacite|notion|base|experience|comprehension"
    r"|niveau|aptitude|communication)|connaissances? |maitrise |notions? |pratique (?:de|du|des"
    r"|souhait)|sens d[eu]|capacites? (?:a |d'|de |\w+el)|aptitudes? |esprit d|rigueur|rigoureu"
    r"|autonom|curiosite"
    r"|curieu|aisance|gout (?:pour|du|de)|interet (?:pour|marque|fort)|(?:une )?experience "
    r"|vous (?:etes (?!a la recherche|responsable|en charge)|avez (?!envie|acces)"
    r"|disposez (?!.{0,20}\bdroit)|maitrisez|preparez|possedez|connaissez|justifiez|faites preuve"
    r"|suivez|recherchez|parlez|aimez)|(?:dans l'ideal|idealement),? (?:vous|tu) "
    r"|(?:ce|le) (?:stage|poste).{0,30} (?:s'adresse|necessite|requiert|exige)"
    r"|en (?:fin|cours|derniere annee) (?:de |d')?(?:cursus|cycle|etudes|formation|master|licence)"
    r"|preparation en cours|votre (?:niveau"
    r"|anglais|formation)"
    r"|.{0,120}\bprepare[sz] un diplome|tu (?:es|as|maitrises|prepares|possedes|connais|suis"
    r"|recherches|aimes)\b|anglais|(?:currently )?(?:enrolled|pursuing)|(?:a )?(?:bachelor|master"
    r"|ph\.?d|degree|bs|ms|ba|bsc|msc)\b|\d+\+? years?|(?:strong|solid|proven|excellent|good"
    r"|great|deep|basic|working) (?:\w+[ ,]+){0,3}(?:skill|knowledge|understanding|experience"
    r"|background|ability|command|foundation|communicat|track|familiarity|proficien|programming)"
    r"|experience (?:with|in|of|\w+ing)|(?:an? )?(?:proven |strong )?track record|familiar"
    r"|proficien|knowledge of|ability to|fluen"
    r"|(?:minimum|minimo|minimaal|mindestens|au moins|at least|al menos|pelo menos)\b"
    r"|(?:ter|tener|possuir|poseer|contar con|estar (?:cursando|disponivel)|residir) "
    r"|(?:ce|le) (?:stage|poste) est (?:fait )?pour (?:toi|vous)|niveau d'etudes"
    r"|formation preparee"
    r"|(?:le |votre |the )?(?:profil|candidate?) (?:cible|ideal|recherche|attendu|type)"
    r"|(?:the |our )?(?:(?:ideal|successful|suitable|right"
    r"|perfect) )?candidates? (?:.{1,30} )?(?:will (?:have(?! the (?:opportunity|chance))|possess"
    r"|be|bring)|should|must|has)\b|holder of|[a-z]+ speak(?:er|ing)\b"
    r"|(?:prior|previous|relevant|demonstrable|hands-on) (?:\w+ ){0,2}(?:experience|knowledge)"
    r"|understanding of|you (?:have (?!the (?:opportunity|chance))|are (?!responsible"
    r"|accountable|in charge"
    r"|required to)"
    r"|bring|possess|speak)|(?:have|hold|possess) (?:an? |strong |solid |excellent |proven )?"
    r"(?:\w+ )?(?:experience|knowledge|degree|background|skills?|understanding|license|\d)"
    r"|demonstrated? (?:\w+ )?(?:\w+ )?(?:skills?|ability|experience|knowledge|analytical)"
    r"|must (?:have|be|possess)|willing(?:ness)? to|be (?:fluent|currently|enrolled|at least)"
    r"|(?:abgeschlossen|laufend)\w* |studium"
    r"|(?:sehr )?(?:gute|erste|fundierte|sichere) |kenntnisse|erfahrung|du (?:bist|hast|studierst"
    r"|bringst|verfugst|liebst|magst|sprichst|kannst|besitzt|arbeitest (?:selbst|gern))"
    r"|sie (?:sind|haben|verfugen|bringen)|cursando|conhecimento|experiencia|ensino"
    r"|vivencia|habilidade?|capacidade?|facilidade?|formacao|graduacao|boa comunicacao|perfil "
    r"|disponibilidade?|voce (?:tem|possui|e )|estudiante|ingles|dominio|conocimiento|titulacion"
    r"|formacion |eres |tienes |cuentas con|manejo de|(?:buona |ottima |solida )?(?:laurea"
    r"|conoscenza|esperienza|capacita )|diploma |attitudine|je (?:bent (?!verantwoordelijk|het )"
    r"|hebt"
    r"|beschikt|spreekt)|(?:ruime |goede )?(?:ervaring|kennis|beheersing) )"
)
# French names many tasks by a verb that ends like these, and other words end like them, too.
_NO_VERB = (
    r"(?:premier|dernier|atelier|chantier|leader|partenaire|gestionnaire|histoire|territoire"
    r"|membre|cadre|titre|centre|offre|ordre|nombre|entre|contre|etre|notre|votre|autre|encore"
    r"|avenir|plaisir|salaire|janvier|fevrier|septembre|octobre|novembre|decembre|dossier|metier"
    r"|rejoindre|calendrier|quartier|particulier|courrier|loisir|souvenir|manager"
    r"|partner|engineer|trimestre"
    r"|semestre)\b"
)
# Nouns that end like a German one for a task.
_NO_TASK = r"(?:\w*erfahrung|\w*bildung|vergutung|leistung|bezahlung|anstellung|einstellung)\b"


def _forms_of(verb: str) -> set[str]:
    """How an English verb begins a line: "plan", "plans", "planning"."""
    stem = verb.removesuffix("e")
    several = f"{verb.removesuffix('y')}ies" if verb.endswith("y") else f"{verb}es"
    return {verb, f"{verb}s", several, f"{stem}ing", f"{verb}ing", f"{verb}{verb[-1]}ing"}


_VERBS: Final = frozenset(_WORDS_OF["task"].split("|")).union(
    *map(_forms_of, _WORDS_OF["english task"].split("|"))
)
_FIRST_WORD: Final = re.compile(r"[a-z]+\b(?! (?:for us|with us|life))")
_TASK: Final = re.compile(
    r"act(?:s|ing)? as |tak(?:e|es|ing) (?:on|part|care)"
    rf"|(?:s'|se )?(?!{_NO_VERB})[a-z]{{3,}}(?:er|ir|[dtvcp]re|ire|oir) (?:a |au |aux |avec |dans "
    r"|de |des |du |d'|en |et |l'|la |le |les |nos |notre |par |pour |sa |ses |son |sur |toute?s? "
    r"|une? |vos |votre |chaque |regulierement )"
    r"|(?:l'|la |le )?(?:participation|contribution|realisation|mise (?:en|a jour)|suivi|redaction"
    r"|elaboration|conception|developpement|analyse|gestion|preparation|animation|creation|veille"
    r"|support|implementation|restitution|extraction|accompagnement|controle|verification"
    r"|detection"
    r"|exploration|integration|organisation|optimisation|identification|comparaison) (?:a |aux? "
    r"|des? |du |d'|l'|la |en |place |oeuvre )"
    rf"|(?:\w+e[rsn]? )?(?!{_NO_TASK})[a-z]{{4,}}ung (?:von|der|des|und|sowie|an|bei|neuer|unserer?"
    r"|eine[rs]?) |(?:unterstutzung|mitarbeit|entwicklung|erstellung|durchfuhrung) "
    r"|het (?:\w+ )?\w+en(?:,.{3,60})? (?:van|en) "
)
# How a sentence does.
_WILL_DO: Final = re.compile(
    r"you(?:'ll| will) |you(?:'re| are) (?:responsible|accountable|in charge)|(?:your"
    r"|the) (?:primary |main )?"
    r"(?:goal|purpose|objective|mission) (?:of this (?:role|position|job|internship) )?is to "
    r"|(?:in|as|with|working|reporting|together) .{2,140}, you(?:'ll| will) "
    r"|the (?:intern|(?:successful |ideal )?candidate|\w+ \w+) will (?!be (?:based|paid|located)"
    r"|(?:possess|have|need|bring|demonstrate|hold)\b)"
    r"|(?:(?:dans|au (?:sein|coeur)|sous|avec|en|selon) .{3,160}, )?(?:(?:vous|tu) (?!beneficier"
    r"|recevr|disposer"
    r"|trouver|retrouver"
    r"|(?:ser|aur)(?:ez|as) (?:base|localise|remunere|acces|droit))\w+(?:erez|irez|vrez|drez|rrez"
    r"|urez|eras|iras|vras|dras|rras|uras)\b|vous etes (?:responsable|en charge)"
    r"|(?:le |la |l')(?:stagiaire|alternante?|titulaire|candidate?) (?:(?:\w+ )?\w+era|intervient"
    r"|participe|contribue|travaille|assure|realise) |(?:il|elle) "
    r"(?:\w+ )?(?:sera|devra|aura|participera|contribuera|travaillera|assurera) )"
    r"|vous (?!etes|avez|dispos|maitris|prepar|possed|connaiss|justifi|suivez|recherch|parlez|aim"
    r"|souhait|cherch|savez|voulez|pouvez|benefici|trouv|rejoign|rejoindrez|appreci|rev|ador"
    r"|vous |nous |reconnaiss|correspond|present|demontr|aspir|deten|pens|recev|etudi|vivez|devez"
    r"|desir|envisag|manifest|temoign|termin|entrez|attend|sent|n'|y )\w+ez\b"
    r"|du (?:wirst|bist verantwortlich|\w+st )|sie (?:ubernehmen|erstellen|planen|betreuen|leiten"
    r"|fuhren|arbeiten|unterstutzen|koordinieren|sorgen|verantworten|entwickeln|beraten|werden)\b"
    r"|je (?:bent verantwoordelijk|(?!hebt|bent|krijgt|kunt|vindt|maakt deel|ontvangt)\w+t\b)"
    r"|voce (?:vai|sera|ira)|seras responsable|te encargaras"
)
# Many name a task before they tell it: "Data quality: compare the sources".
_ITS_NAME: Final = re.compile(r"[^:.]{3,90}: ")


def _names_a_task(plain: str) -> bool:
    word = _FIRST_WORD.match(plain)
    return (word is not None and word[0] in _VERBS) or _TASK.match(plain) is not None


def begins_task(plain: str) -> bool:
    """Whether a line begins like one that tells what somebody will do."""
    if _names_a_task(plain) or _WILL_DO.match(plain):
        return True
    name = _ITS_NAME.match(plain)
    return name is not None and _names_a_task(plain.removeprefix(name[0]))


def begins_profile(plain: str) -> bool:
    """Whether a line begins like one that tells what somebody should be or know."""
    return _PROFILE.match(plain) is not None


# What a line says about itself, wherever it stands.
IS_EXTRA: Final = re.compile(
    r"(?:is|are|would be|as) an? (?:\w+ )?(?:plus|bonus|asset|advantage)\b|nice to have"
    r"|\bpreferred\b(?! (?:name|pronoun))|\b(?:est|serait|seraient|sont|etant|represente\w*"
    r"|constitue\w*) (?:\w+ )?(?:une? |des )?(?:vrai |reel |real )?(?:plus|atouts?|appreciee?s?)\b"
    r"|\b(?:appreciee?s?|souhaitee?s?|idealement|ideally|idealerweise|wunschenswert"
    r"|diferencia(?:l|is)|desejave(?:l|is)|deseable|gradit[aoei])\b|von vorteil|\bse valorara\b"
    r"|\bis een pre\b|\bbonus points?\b"
)
IS_LEGAL: Final = re.compile(
    r"equal (?:employment )?opportunit|regardless of (?:race|gender|age)|without regard to"
    r"|reasonable accommodations?|\bdiscriminat\w+|protected veteran|situation de handicap"
    r"|travailleurs? handicap|\brqth\b|privacy (?:policy|notice)|background check"
    r"|egalite des chances|chancengleichheit|schwerbehind|e-verify"
)
# A task can be about it, too.
IS_ABOUT_DATA: Final = re.compile(
    r"\b(?:gdpr|rgpd|dsgvo|lgpd|itar|consent)\b|donnees (?:personnelles|a caractere personnel)"
    r"|traitement de donnees|personal data|consentement|datenschutz|dados pessoais"
    r"|datos personales"
)
# What nobody can go without is no plus, wherever it stands.
IS_NEEDED: Final = re.compile(
    r"(?<!not )(?<!pas )\b(?:required|mandatory|obligatoires?|exigee?s?|obrigatori[ao]"
    r"|obligatori[ao]|indispensables?|zwingend|vereist)\b|^must (?:have|be|possess)"
)
IS_ASKED: Final = re.compile(
    r"\bbac ?\+ ?\d|\b\d\+? (?:years?|ans?|jahre|anos)\b.{0,30}(?:experien|erfahrung)"
    r"|\b(?:bachelor|master|phd|ph\.d|diplom\w*|degree|licence|studium|graduacao|grado)\b"
    r"|\b(?:enrolled|pursuing|etudiante?|student in|inscrite?)\b|\b(?:fluent|courant|maitrise\w*"
    r"|proficien\w+|fliessend|fluente)\b|\bstrong (?:\w+ )?(?:skills|knowledge|background)\b"
)
IS_OFFERED: Final = re.compile(
    r"\b(?:gratification|remuneration|salary|salaire|gehalt|vergutung|salario|stipend)\b"
    r"|\b(?:ticket|titres?)[- ]restaurant|\bmutuelle\b|\bpaid (?:time off|leave|vacation)\b"
    r"|\b(?:rtt|health insurance|401\(?k)\b|\bconges payes\b|^(?:(?:le|ce|la|cette) )?(?:stage"
    r"|poste|mission|contrat|alternance|offre|activite) (?:conventionnee? |s'etend"
    r"|est (?:situee?|basee?|localisee?"
    r"|a pourvoir|prevue?)|debute|dure|se deroule|aura lieu|d'une duree)|^this (?:role|position"
    r"|internship) is (?:based|located|paid|an? \d)|^(?:base|situe)e? a |^(?:demarrage|debut"
    r"|prise "
    r"de poste|date de (?:debut|demarrage)) |^acces a[ux]? .{0,20}restaurant"
    r"|^(?:prise en charge|remboursement) |\bprestations sociales\b|^(?:start date|duration)\b"
    r"|^(?:possibilite de )?teletravail|^periode de demarrage"
    r"|^(?:location|(?:job |employment )?type|type de contrat|schedule|shift|reports to) ?: "
)
IS_STEP: Final = re.compile(
    r"\b(?:cv|resume|lebenslauf|curriculo)\b.{0,60}\b(?:send|envoy\w+|adress\w+|senden|submit)\b"
    r"|\b(?:send|envoy\w+|adress\w+|senden|submit|enviar)\b.{0,60}\b(?:cv|resume|lebenslauf"
    r"|curriculo|candidature|application)\b|\bentretien (?:rh|technique|telephonique)\b"
    r"|\bphone (?:screen|interview)\b|^pour (?:postuler|candidater)\b"
    r"|^candidatures? a (?:transmettre|envoyer|adresser|deposer)"
)
IS_ABOUT_COMPANY: Final = re.compile(
    r"\b(?:founded|fondee?|gegrundet|fundada)\b.{0,40}\b(?:in|en|em)\b|\bleader\b|\bleading\b"
    r"|\b\d[\d ., ]{2,}\+? (?:collaborat\w+|employees|salaries|mitarbeit\w*|people"
    r"|colaborador\w*|clients|customers|personnes)\b|\bfiliale\b|\bwe are an? \w+"
    r"|\bnotre (?:groupe|entreprise|societe)\b|\bour (?:company|mission is|purpose)\b"
)
# What a company tells about itself, and what it is looking for.
IS_OF_US: Final = re.compile(
    r"\b(?:nous|notre|nos|we|our|us|wir|unser\w*|nosotros|nuestr\w+|noss[ao]s?|ons|onze)\b"
)
IS_LOOKING: Final = re.compile(
    r"\b(?:recherch\w+|look(?:ing)?|seek(?:ing)?|searching|hiring an?|need|expect|attend\w*"
    r"|such\w+"
    r"|busca\w*|zoek\w*)\b"
)
IS_TO_THE_PERSON: Final = re.compile(
    r"\b(?:you|your|vous|votre|vos|tu|ton|ta|tes|du|dein\w*|sie|ihr\w*|voce|seu|sua|usted|je"
    r"|jouw|intern|stagiaire|stage|internship|praktik\w+|estagi\w+|poste|role|position)\b"
)
