"""
The elements of a web page as a tree, to tell what belongs together: which text is the title
of a job, which one is a filter next to the list, and where the list goes on.
"""

from __future__ import annotations

import re
from collections.abc import Container, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from html.parser import HTMLParser
from urllib.parse import SplitResult, urljoin, urlsplit

# Elements without an end, and those that end where another one of these starts.
_EMPTY = frozenset(
    [
        "area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param",
        "source", "track", "wbr",
    ]
)
_ENDS_BEFORE: Mapping[str, frozenset[str]] = {
    "li": frozenset({"li"}),
    "dt": frozenset({"dt", "dd"}),
    "dd": frozenset({"dt", "dd"}),
    "td": frozenset({"td", "th"}),
    "th": frozenset({"td", "th"}),
    "tr": frozenset({"td", "th", "tr"}),
}
# No page that people read is deeper. In one that is, the rest stays on this level.
_MAX_DEPTH = 400
# No link that a page needs is longer.
_MAX_ADDRESS_CHARS = 1_000

# What is no text of the page: programs, drawings, menus, and what somebody fills in.
_SKIPPED = frozenset(
    [
        "script", "style", "noscript", "svg", "template", "nav", "footer", "select", "textarea",
        "label", "dialog",
    ]
)
_SKIPPED_ROLES = frozenset({"navigation", "dialog", "alertdialog"})
# A font draws these as pictures: their text is the name of an icon, such as `bar_chart`.
_ICON_CLASS = re.compile(
    r"(?:^|[\s_-])(?:material-(?:icon|symbol)s?|google-symbols|mat-icon)(?:[\s_-]|$)"
)
# What stands on a line of its own, and what stands next to something else.
_LINES = frozenset(
    [
        "address", "article", "aside", "blockquote", "br", "dd", "div", "dl", "dt", "fieldset",
        "figure", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "li", "main", "ol",
        "p", "pre", "section", "table", "tr", "ul",
    ]
)
_CELLS = frozenset({"td", "th"})
# Stands for the mark of a point until the line it belongs to is known.
_POINT = "\x00"


@dataclass(eq=False)
class Element:
    """An element of a page, with the texts and the elements in it in their order."""

    tag: str
    attributes: Mapping[str, str] = field(default_factory=dict)
    parent: Element | None = field(default=None, repr=False)
    children: list[Element | str] = field(default_factory=list, repr=False)

    def around(self) -> Iterator[Element]:
        """The elements that this one is in, the nearest first."""
        element = self.parent
        while element is not None:
            yield element
            element = element.parent

    def every(self, *tags: str) -> Iterator[Element]:
        """The elements in this one, in the order of the page; those of `tags` when given."""
        waiting: list[Element | str] = self.children[::-1]
        while waiting:
            element = waiting.pop()
            if isinstance(element, Element):
                if not tags or element.tag in tags:
                    yield element
                waiting.extend(element.children[::-1])

    @property
    def source(self) -> str:
        """The texts right in this element as they are written, such as the data of a script."""
        return "".join(child for child in self.children if isinstance(child, str))

    @property
    def is_skipped(self) -> bool:
        """Whether nobody reads this element as a text of the page."""
        if self.tag in _SKIPPED or self.attributes.get("role", "").lower() in _SKIPPED_ROLES:
            return True
        # Some sites keep their data in it.
        style = self.attributes.get("style", "").replace(" ", "")
        if self.tag == "code" and "display:none" in style:
            return True
        return _ICON_CLASS.search(self.attributes.get("class", "").lower()) is not None


class _TreeBuilder(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.root = Element("")
        self._open = [self.root]

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self._open[-1].tag in _ENDS_BEFORE.get(tag, ()):
            self._open.pop()
        parent = self._open[-1]
        element = Element(tag, {name: value or "" for name, value in attrs}, parent)
        parent.children.append(element)
        if tag not in _EMPTY and len(self._open) < _MAX_DEPTH:
            self._open.append(element)

    def handle_endtag(self, tag: str) -> None:
        for position in range(len(self._open) - 1, 0, -1):
            if self._open[position].tag == tag:
                del self._open[position:]
                return

    def handle_data(self, data: str) -> None:
        self._open[-1].children.append(data)


def read_tree(html: str) -> Element:
    """The page as a tree, however well it is written."""
    builder = _TreeBuilder()
    builder.feed(html)
    builder.close()
    return builder.root


def follow_base(root: Element, url: str) -> None:
    """Complete the links of the page at `url` that names another address they start from."""
    named = next((e.attributes["href"] for e in root.every("base") if "href" in e.attributes), "")
    base = address_of(named, url) if named else None
    for element in root.every("a", "link") if base else ():
        target = address_of(element.attributes.get("href", ""), base.geturl()) if base else None
        if target:
            element.attributes = {**element.attributes, "href": target.geturl()}


def _with_gaps(children: Sequence[Element | str], apart: str) -> Iterator[Element | str]:
    """What is in an element, with `apart` between two elements that have nothing between them."""
    before: Element | str = ""
    for child in children:
        if isinstance(child, Element) and isinstance(before, Element):
            yield apart
        # Where the source breaks a line, the page does not.
        yield re.sub(r"\s+", " ", child) if isinstance(child, str) else child
        before = child


def _with_points(lines: Iterable[str]) -> Iterator[str]:
    """The lines, with a mark before each that begins a point, however deep its text is."""
    is_point = False
    for line in lines:
        text = line.replace(_POINT, " ").strip()
        is_point = is_point or _POINT in line
        if text or not is_point:
            yield f"- {text}" if is_point else text
            is_point = False


def text_of(
    element: Element,
    without: Container[Element] = (),
    apart: str = " ",
    points: bool = False,
) -> str:
    """
    The readable text in an element: a line where the page has one, at most one empty line
    between two others, and nothing of the elements in `without`. Two elements side by side,
    which only the look of the page keeps `apart`, do not become one word. With `points`, those
    of a list begin with a mark, for who reads the text of a job.
    """
    parts: list[str] = []
    waiting: list[Element | str] = [element]
    while waiting:
        part = waiting.pop()
        if isinstance(part, str):
            parts.append(part)
        elif not (part.is_skipped or part.tag == "title" or part in without):
            gap = "\n" if part.tag in _LINES else " " if part.tag in _CELLS else ""
            mark = f"{gap}{_POINT}" if points and part.tag == "li" else gap
            waiting += [gap, *list(_with_gaps(part.children, apart))[::-1], mark]
    lines = [" ".join(line.split()) for line in "".join(parts).split("\n")]
    said = "\n".join(_with_points(lines) if points else lines)
    return re.sub(r"\n{3,}", "\n\n", said).strip()


def address_of(target: str, url: str) -> SplitResult | None:
    """Where a link of the page at `url` leads; None when it is no address."""
    target = target.strip()
    try:
        return urlsplit(urljoin(url, target)) if len(target) <= _MAX_ADDRESS_CHARS else None
    except ValueError:
        return None
