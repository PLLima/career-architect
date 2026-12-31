"""
What a site allows programs to ask for, as it says in its `robots.txt` (RFC 9309).

Somebody who pastes a link asks for that page. Anything that the app asks for on its own, such as
the interface of a job system in place of a page, is asked for only when the site allows it.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from urllib.parse import unquote, urlsplit

from src.utils.site_answers import PLAIN_TEXT, Answer, UnreadablePageError

# The app by name, or any program.
_NAME = "careerarchitect"
_ANYBODY = "*"
_LINE_RE = re.compile(r"\s*([a-z-]+)\s*:\s*([^#]*)", re.IGNORECASE)
# As much of the file as a program has to read.
_MAX_CHARS = 500_000


def _rules_in(text: str) -> dict[str, list[tuple[bool, str]]]:
    """By the name of a program, what it may ask for (True) and what not, as in the file."""
    rules: dict[str, list[tuple[bool, str]]] = {}
    names: list[str] = []
    is_open = False
    for line in text[:_MAX_CHARS].splitlines():
        found = _LINE_RE.match(line)
        key, value = (found[1].lower(), found[2].strip()) if found else ("", "")
        if key == "user-agent":
            # Several names in a row share the rules after them.
            names = [*(names if is_open else []), value.partition("/")[0].strip().lower()]
            is_open = True
            rules.setdefault(names[-1], [])
        elif key in {"allow", "disallow"}:
            is_open = False
            if value:
                for name in names:
                    rules[name].append((key == "allow", value))
    return rules


def _fits(form: str, address: str) -> bool:
    """Whether an address begins like `form`, where `*` is any text and a last `$` the end."""
    *parts, last = form.removesuffix("$").split("*")
    at = 0
    for number, part in enumerate(parts):
        found = address.find(part, at)
        if found < 0 or (not number and found):
            return False
        at = found + len(part)
    if not form.endswith("$"):
        return address.find(last, at) >= 0 if parts else address.startswith(last)
    return address[at:].endswith(last) if parts else address == last


def _is_allowed(text: str, address: str) -> bool:
    """Whether the rules in `text` allow `address`: the longest one that fits it counts."""
    rules = _rules_in(text)
    own = rules.get(_NAME, rules.get(_ANYBODY, []))
    fitting = ((len(form), is_allowed) for is_allowed, form in own if _fits(unquote(form), address))
    return max(fitting, default=(0, True))[1]


def pause_asked(text: str) -> float:
    """How many seconds the rules want between two questions; 0 when they do not say it."""
    names: list[str] = []
    is_open, pauses = False, dict[str, float]()
    for line in text[:_MAX_CHARS].splitlines():
        found = _LINE_RE.match(line)
        key, value = (found[1].lower(), found[2].strip()) if found else ("", "")
        if key == "user-agent":
            names = [*(names if is_open else []), value.partition("/")[0].strip().lower()]
        is_open = key == "user-agent"
        if key == "crawl-delay" and re.fullmatch(r"\d{1,4}(?:\.\d+)?", value):
            pauses.update(dict.fromkeys(names, float(value)))
    return pauses.get(_NAME, pauses.get(_ANYBODY, 0.0))


def rules_address(address: str) -> str:
    """Where the site of `address` says what programs may ask for."""
    here = urlsplit(address)
    return f"{here.scheme}://{here.netloc}/robots.txt"


def may_ask(address: str, ask: Callable[[str, str], Answer]) -> bool:
    """
    Whether the site of `address` allows programs to ask for it. A site without rules allows
    everything, and one that cannot show them now allows nothing. `ask` gets what is at an
    address, in the form that is wanted.
    """
    try:
        rules = ask(rules_address(address), PLAIN_TEXT).text
    except UnreadablePageError as exc:
        return 400 <= exc.status < 500 and exc.status != 429
    here = urlsplit(address)
    path = f"{here.path or '/'}?{here.query}" if here.query else here.path or "/"
    return _is_allowed(rules, unquote(path))
