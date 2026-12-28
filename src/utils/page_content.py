"""
What a web page is about: one job, a list of jobs, or something else. What stands around the
job or the list, such as filters, other jobs and the questions about cookies, is left out as
far as the page tells it apart.
"""

from __future__ import annotations

from dataclasses import dataclass, replace

from src.utils.job_lists import MIN_JOBS, JobList, ListedJob, find_jobs, is_of_kind
from src.utils.list_pages import count_said, next_part, shows_more
from src.utils.page_data import jobs_in_data, postings_in_data
from src.utils.page_tree import Element, follow_base, read_tree, text_of

# A description as long as this is that of the whole job, and not its first lines.
_WHOLE_DESCRIPTION = 1_000
# A page with fewer jobs and more to read than this is about something else, such as its company.
_FEW_JOBS = 10
_MUCH_TEXT = 1_500
# A line that is a sentence, and not the name of a filter.
_SENTENCE = 80
# What a page has around its main part, such as a question about cookies, does not count when
# that part says at least this.
_MAIN_TEXT = 500
# A page that programs fill has less text than the first, and fewer sentences than the second.
_LITTLE_TEXT = 1_000
_FEW_SENTENCES = 250
# The card of a job in a list says less than this; one that says more holds the page itself.
_CARD_CHARS = 600


@dataclass(frozen=True)
class ListPart:
    """The jobs of a page that lists them, and where the list goes on."""

    jobs: tuple[ListedJob, ...]
    # What the addresses of these jobs have in common; empty when they come from data.
    kind: tuple[str, ...] = ()
    following: str | None = None
    # How many jobs the page says that there are; 0 when it does not say.
    said: int = 0
    # Whether there are more of them that only a browser can ask for.
    goes_on: bool = False


@dataclass(frozen=True)
class PageContent:
    """What a page is called and says, and its jobs when it lists some."""

    title: str
    text: str
    listed: ListPart | None = None
    asks_password: bool = False
    # Whether the page shows what it is about only once a browser has run its programs.
    needs_browser: bool = False


def _sentences(text: str) -> str:
    return "\n\n".join(line for line in text.splitlines() if len(line) >= _SENTENCE)


def _labels(text: str) -> str:
    """The lines that are no sentences, because those tell of other numbers, too."""
    return "\n".join(line for line in text.splitlines() if len(line) < _SENTENCE)


def _main_part(root: Element) -> Element:
    """The part of the page that it names as its main one, when it holds what there is to read."""
    named = [e for e in root.every() if e.tag == "main" or e.attributes.get("role") == "main"]
    is_whole = len(named) == 1 and len(text_of(named[0])) >= _MAIN_TEXT
    return named[0] if is_whole else root


def _without_other_jobs(part: Element, found: JobList | None) -> str:
    """The text of the page of a job without the similar ones that it lists."""
    cards = found.cards if found else ()
    return text_of(part, without={card for card in cards if len(text_of(card)) < _CARD_CHARS})


def _needs_browser(root: Element, text: str) -> bool:
    has_programs = next(root.every("script"), None) is not None
    is_short = len(text) < _LITTLE_TEXT and len(_sentences(text)) < _FEW_SENTENCES
    return has_programs and is_short


def read_html(html: str, url: str, first: ListPart | None = None) -> PageContent:
    """
    What the page at `url` is about. It is a later part of a list whose `first` part is given,
    and may hold fewer jobs than make a list, or a single one.
    """
    root = read_tree(html)
    follow_base(root, url)
    title = " ".join(next((e.source for e in root.every("title")), "").split())
    postings = postings_in_data(root, url)
    found = find_jobs(root, url, first.kind if first else ())
    part = _main_part(root)
    if len(postings) == 1 and not first:
        posting = postings[0]
        text = posting.text
        if posting.described < _WHOLE_DESCRIPTION:
            text = f"{text}\n\n{_without_other_jobs(part, found)}".strip()
        named = " | ".join(filter(None, [posting.job.title, posting.company]))
        return PageContent(title or named, text)
    whole = text_of(part)
    page = PageContent(
        title,
        whole,
        asks_password=any(e.attributes.get("type") == "password" for e in root.every("input")),
        needs_browser=_needs_browser(root, whole),
    )
    if found and is_of_kind(url, found.kind):
        return replace(page, text=_without_other_jobs(part, found))
    jobs = max(
        (found.jobs if found else (), tuple(p.job for p in postings), jobs_in_data(root, url)),
        key=len,
    )
    rest = _sentences(text_of(part, without=found.cards if found else ()))
    is_list = len(jobs) >= _FEW_JOBS or (len(jobs) >= MIN_JOBS and len(rest) <= _MUCH_TEXT)
    if not (is_list or (first and jobs)):
        return page
    following = next_part(root, url)
    listed = ListPart(
        jobs,
        kind=found.kind if found and jobs == found.jobs else (),
        following=following,
        said=count_said(title) or count_said(_labels(text_of(root))),
        goes_on=following is None and shows_more(root),
    )
    return PageContent(title, rest, listed)
