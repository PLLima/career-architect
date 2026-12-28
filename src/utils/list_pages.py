"""
Where a list that a site shows in several pages goes on, and how many jobs the site says that it
has. Sites number their pages in many ways: in the path, in the query, or on buttons only.
"""

from __future__ import annotations

import re
from urllib.parse import SplitResult, parse_qsl, urlencode, urlsplit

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


def next_part(root: Element, url: str) -> str | None:
    """
    The address of the page on which a list goes on, or None at its end: the one that the page
    names, or the one with the next number. A page may only have buttons with these numbers, and
    leave some of them out ("1 2 3 … 15").
    """
    here = urlsplit(url)._replace(fragment="")
    form, number = _numbered(here)
    following = max(number, 1) + 1
    later: dict[int, SplitResult] = {}
    for element in root.every("link", "a"):
        found_at = address_of(element.attributes.get("href", ""), url)
        address = found_at._replace(fragment="") if found_at else here
        if address.netloc != here.netloc or address == here:
            continue
        if "next" in element.attributes.get("rel", "").lower().split():
            return address.geturl()
        found = _numbered(address)
        # The first page is this one, whose address has no number yet.
        is_first = not number and found[1] == 1 and text_of(element) == "1"
        if element.tag == "a" and found[0] == form and found[1] > number and not is_first:
            later.setdefault(found[1], address)
    if later:
        nearest = min(later)
        return _on_page(later[nearest], min(nearest, following))
    labels = (button.attributes.get("aria-label", "") for button in root.every("button"))
    if any(int(shown) >= following for text in labels for shown in _PAGE_IN_LABEL.findall(text)):
        rest = [(key, value) for key, value in parse_qsl(here.query) if key != "page"]
        return here._replace(query=urlencode([*rest, ("page", following)])).geturl()
    return None


# "234 offres", "Showing 1-10 of 1,234 open jobs", "2 000+ postes"
_COUNT_RE = re.compile(
    r"(?<![\d.,])(\d{1,3}(?:[ \u00a0\u202f.,]\d{3}){1,2}|\d{1,7})\+?\s+(?:[^\W\d]+\s+){0,2}"
    r"(?:jobs?|roles?|openings?|positions?|vacanc(?:y|ies)|results?|offres?|postes?|emplois?"
    r"|r[ée]sultats?|vagas?|resultados?|ofertas?)\b",
    re.IGNORECASE,
)


def count_said(text: str) -> int:
    """How many jobs a page says that it has; 0 when it does not say."""
    return max((int(re.sub(r"\D", "", said)) for said in _COUNT_RE.findall(text)), default=0)
