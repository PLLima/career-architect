"""
Where a list that a site shows in several pages goes on, and how many jobs the site says that it
has. Sites number their pages in many ways: in the path, in the query, or on buttons only.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from urllib.parse import SplitResult, parse_qsl, urlencode, urlsplit

from src.utils.job_sites import site_of
from src.utils.page_tree import Element, address_of, text_of

# `/page/2`; the number of a job stands in a path, too.
_PAGE_IN_PATH = re.compile(r"(/(?:page|p[aá]gina|seite|p)[/-]?)(\d+)(?=/|$)", re.IGNORECASE)
# `?page=2`, or the job that a page of the list starts with. Other numbers are those of filters.
_PAGE_IN_QUERY = re.compile(
    r"(?:current|results?)?[_-]?page(?:[_-]?(?:num(?:ber)?|no|index))?|paged|p|pg|pagina|seite",
    re.IGNORECASE,
)
_START_IN_QUERY = re.compile(r"from|offset|skip|start(?:[_-]?(?:row|at|index))?", re.IGNORECASE)
_PAGE_IN_LABEL = re.compile(r"\bp[aá]g(?:e|ina)\s+(\d{1,4})\b", re.IGNORECASE)
# What a link to the next page of a list says, and what a button for more jobs says.
_NEXT = re.compile(
    r"(?:(?:page )?suivante?|next|weiter|n[äa]chste|(?:p[aá]gina )?(?:seguinte|siguiente)"
    r"|pr[oó]xim[ao])(?: (?:page|p[aá]gina|seite|results?))?[ »›>→]*",
    re.IGNORECASE,
)
_MORE = re.compile(
    r"(?:(?:load|show|view|see) )?more (?:[^\W\d]+ )?"
    r"(?:jobs|roles|results|offers|positions|openings|vacancies)|load more|next page"
    r"|(?:(?:voir|afficher|charger) )?plus d['’e] ?(?:offres|postes|r[ée]sultats)|charger plus"
    r"|page suivante|mehr (?:jobs|stellen|ergebnisse|laden)|n[äa]chste seite"
    r"|(?:(?:ver|mostrar|carregar) )?mais (?:vagas|resultados)|carregar mais|pr[oó]xima p[aá]gina",
    re.IGNORECASE,
)


# What a link to the whole list says, on a page that shows a few jobs of it.
_ALL = re.compile(
    r"(?:(?:view|see|show|browse|explore|discover|search|find) )?(?:all|more) "
    r"(?:(?:of )?our |the )?(?:(?:open|current|available) )?"
    r"(?:jobs|roles|positions|openings|vacancies|opportunities)"
    r"|(?:(?:voir|d[ée]couvrir|consulter) )?toutes (?:les |nos )?offres(?: d['’]emploi)?"
    r"|alle (?:jobs|stellen(?:angebote)?)(?: ansehen| anzeigen)?"
    r"|(?:ver )?todas (?:as |las )?(?:vagas|ofertas)",
    re.IGNORECASE,
)


# What such a link says on a page that shows no job. A link that says no more than "Jobs" or
# "Careers" can lead to a page about working there, too.
_OPEN = re.compile(
    r"(?:(?:view|see|show|browse|explore|discover|search|find|check out) )?(?:(?:our|the) )?"
    r"(?:(?:current(?:ly)? )?(?:open|available)|current|job) "
    r"(?:jobs|roles|positions|openings|vacancies|opportunities)"
    r"|(?:(?:view|see|browse|explore|search) )(?:our )?(?:jobs|roles|openings|vacancies)"
    r"|(?:(?:voir|d[ée]couvrir|consulter) )?(?:les |nos )?(?:offres d['’]emploi"
    r"|(?:postes|offres) (?:disponibles|ouvert(?:e)?s|[àa] pourvoir))"
    r"|(?:(?:zu den|unsere) )?(?:offenen? stellen|stellenangeboten?)"
    r"|(?:ver )?(?:as |nossas )?vagas (?:abertas|dispon[íi]veis)",
    re.IGNORECASE,
)


# Whom a page about working somewhere is for, when it is not for everybody.
_FOR_SOME = re.compile(
    r"(?<![^\W\d_])(?:students?|intern(?:ship)?s?|graduates?|universit\w+|apprentic\w+|trainees?"
    r"|early[- ]careers?|[ée]tudiant\w*|stages?|stagiaires?|alternan\w+|praktik\w+|studierende\w*"
    r"|est[áa]gios?|estagi[áa]ri\w+)(?![^\W\d_])",
    re.IGNORECASE,
)


# No list that people look through has more of them.
_MAX_PARTS = 100


def _numbered(address: SplitResult) -> tuple[tuple[object, ...], int]:
    """
    An address without the number of its page of a list, and that number, or 0: the pages of
    one list differ there and nowhere else.
    """
    numbers = [number for _, number in _PAGE_IN_PATH.findall(address.path)]
    rest = []
    for key, value in parse_qsl(address.query, keep_blank_values=True):
        is_number = _PAGE_IN_QUERY.fullmatch(key) or _START_IN_QUERY.fullmatch(key)
        if value.isdecimal() and is_number:
            numbers.append(value)
        else:
            rest.append((key, value))
    path = _PAGE_IN_PATH.sub("", address.path).rstrip("/")
    return (address.scheme, address.netloc, path, *sorted(rest)), int(numbers[-1]) if numbers else 0


def _on_page(address: SplitResult, number: int) -> str:
    """An address with another number of its page. One that counts jobs stays as it is."""
    query = [
        (key, str(number) if value.isdecimal() and _PAGE_IN_QUERY.fullmatch(key) else value)
        for key, value in parse_qsl(address.query, keep_blank_values=True)
    ]
    path = _PAGE_IN_PATH.sub(rf"\g<1>{number}", address.path)
    return address._replace(path=path, query=urlencode(query)).geturl()


def _address_in(element: Element, url: str) -> SplitResult | None:
    """Where a link leads. Some sites forget the `?` in front of the number: `/search&p=2`."""
    found = address_of(element.attributes.get("href", ""), url)
    if found is None:
        return None
    address, here = found._replace(fragment=""), urlsplit(url).path
    behind = address.path.removeprefix(here)
    if address.query or behind == address.path or "/" in behind or "=" not in behind:
        return address
    return address._replace(path=here, query=behind.lstrip("&"))


def _says(element: Element, form: re.Pattern[str]) -> bool:
    said = (text_of(element), *(element.attributes.get(key, "") for key in ("aria-label", "title")))
    return any(form.fullmatch(" ".join(text.split())) for text in said)


def _numbered_links(root: Element, url: str) -> tuple[int, SplitResult] | None:
    """The link with the next number, or with the nearest one after it, and that number."""
    here = urlsplit(url)._replace(fragment="")
    form, number = _numbered(here)
    pagers: dict[tuple[object, ...], dict[int, SplitResult]] = {}
    for element in root.every("a"):
        address = _address_in(element, url)
        if address and address.netloc == here.netloc and address != here:
            found_form, found = _numbered(address)
            # The first page is this one, whose address has no number yet.
            is_first = not number and found == 1 and text_of(element) == "1"
            pagers.setdefault(found_form, {}).setdefault(0 if is_first else found, address)
    own = pagers.get(form, {})
    # A site can write more into these addresses than somebody asked for. Then this page is one
    # of those that are numbered, which tells them from the link of a filter.
    longer = (
        links
        for other, links in pagers.items()
        if other[:3] == form[:3] and set(other) > set(form) and number in links
    )
    for links in (own, *longer):
        later = {at: address for at, address in links.items() if at > number}
        if later:
            return min(later), later[min(later)]
    return None


def next_part(root: Element, url: str) -> str | None:
    """
    The address of the page on which a list goes on, or None at its end: the one that the page
    names, or the one with the next number. A page may only have buttons with these numbers, and
    leave some of them out ("1 2 3 … 15").
    """
    here = urlsplit(url)._replace(fragment="")
    number = _numbered(here)[1]
    following = max(number, 1) + 1
    for element in root.every("link", "a"):
        address = _address_in(element, url)
        if address is None or address.netloc != here.netloc or address == here:
            continue
        is_named = "next" in element.attributes.get("rel", "").lower().split()
        if is_named or (_says(element, _NEXT) and _numbered(address)[1] > number):
            return address.geturl()
    if numbered := _numbered_links(root, url):
        nearest, address = numbered
        return _on_page(address, min(nearest, following))
    labels = (button.attributes.get("aria-label", "") for button in root.every("button"))
    if any(int(shown) >= following for text in labels for shown in _PAGE_IN_LABEL.findall(text)):
        rest = [(key, value) for key, value in parse_qsl(here.query) if key != "page"]
        return here._replace(query=urlencode([*rest, ("page", following)])).geturl()
    return None


def other_parts(root: Element, url: str) -> tuple[str, ...]:
    """
    The rest of a list whose button for more jobs says where it gets them and in how many parts,
    as the career sites of SmartRecruiters do.
    """
    for element in root.every():
        source, number, count = (
            element.attributes.get(f"data-{key}", "") for key in ("more", "page", "groups-pages")
        )
        address = address_of(source, url) if source else None
        if address and address.netloc == urlsplit(url).netloc and (number + count).isdecimal():
            later = range(int(number or 0) + 1, int(count or 0))[:_MAX_PARTS]
            return tuple(address._replace(query=f"page={at}").geturl() for at in later)
    return ()


def _leads_to_all(root: Element, url: str) -> bool:
    """
    Whether a page has a link to all jobs, which are not on this page then. The list of one
    department (`/jobs/sales`) can be whole, and link to that of all of them (`/jobs`).
    """
    here = urlsplit(url)
    folder = f"{here.path.rstrip('/')}/"
    named = (link for link in root.every("a") if _says(link, _ALL))
    leads = [address_of(link.attributes.get("href", ""), url) for link in named]
    around = [
        there.netloc == here.netloc and folder.startswith(f"{there.path.rstrip('/')}/")
        for there in leads
        if there
    ]
    return not all(around)


def _one_place(places: Sequence[SplitResult]) -> str:
    """
    The one page that several addresses lead to, with the filters that all of them have. Empty
    when they lead to several, or when no address stands for all of them.
    """
    if len({(place.netloc, place.path.rstrip("/")) for place in places}) != 1:
        return ""
    filters = [frozenset(parse_qsl(place.query)) for place in places]
    shared = frozenset.intersection(*filters)
    common = (p for p, asked in zip(places, filters, strict=True) if asked == shared)
    place = next(common, None)
    return place.geturl() if place else ""


def list_elsewhere(root: Element, url: str, title: str) -> str:
    """
    Where a page that lists no job says that the jobs are, at the same site. Empty when it says
    no such place, or several: then it is not known which of them is meant. A page that is about
    a part of the jobs, such as those for students or one below the list (`/jobs/sales`), does
    not stand for all of them.
    """
    here = urlsplit(url)
    folder = f"{here.path.rstrip('/')}/"
    is_for_some = _FOR_SOME.search(f"{here.path} {title}")
    for form in (_ALL, _OPEN):
        leads = []
        for link in root.every("a"):
            there = address_of(link.attributes.get("href", ""), url)
            if not there or site_of(there) != site_of(here) or not _says(link, form):
                continue
            is_around = folder.startswith(f"{there.path.rstrip('/')}/")
            is_like_page = not is_for_some or _FOR_SOME.search(f"{there.path} {there.query}")
            if is_like_page and not (there.netloc == here.netloc and is_around):
                leads.append(there._replace(fragment=""))
        if leads:
            return _one_place(leads)
    return ""


def shows_more(root: Element, url: str) -> bool:
    """
    Whether a page has more jobs than it shows: behind a button, which only a browser can use,
    or on the page of the whole list.
    """
    buttons = [
        button
        for button in root.every("button", "a")
        if button.tag == "button" or button.attributes.get("href", "#").startswith("#")
        if not {"disabled", "aria-disabled"} & button.attributes.keys()
    ]
    numbers = {text_of(button) for button in buttons}
    has_button = {"2", "3"} <= numbers or any(_says(button, _MORE) for button in buttons)
    return has_button or _leads_to_all(root, url)


# "234 offres", "Showing 1-10 of 1,234 open jobs", "2 000+ postes"
_COUNT_RE = re.compile(
    r"(?<![\d.,])(\d{1,3}(?:[ \u00a0\u202f.,]\d{3}){1,2}|\d{1,7})\+?[^\S\n]+"
    r"(?:[^\W\d]+[^\S\n]+){0,2}"
    r"(?:jobs?|roles?|openings?|positions?|vacanc(?:y|ies)|results?|offres?|postes?|emplois?"
    r"|r[ée]sultats?|vagas?|resultados?|ofertas?)\b",
    re.IGNORECASE,
)


def count_said(text: str) -> int:
    """How many jobs a page says that it has; 0 when it does not say."""
    return max((int(re.sub(r"\D", "", said)) for said in _COUNT_RE.findall(text)), default=0)
