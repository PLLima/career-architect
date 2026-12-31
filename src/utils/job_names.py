"""How the title and the company of a found job are shown, next to what its list says."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

from src.utils.company_names import CompanyNames
from src.utils.found_jobs import FoundJob
from src.utils.job_titles import short_title


@dataclass(frozen=True)
class ShownNames:
    """The names of a job as people write them."""

    title: str
    # Empty when the list has something else in the place of a name, such as "121 offres".
    company: str
    # The company that a branch, a region or another spelling belongs to.
    group: str


class JobNames:
    """The names of some jobs, worked out together: one spelling explains the others."""

    def __init__(self, companies: Iterable[str]) -> None:
        self._companies = CompanyNames(companies)

    def of(self, job: FoundJob, *, with_kind: bool = False) -> ShownNames:
        """
        The names of a job. The kind of job is shown next to the title, so the title goes
        without it, except where it stands alone, as in an application.
        """
        company, group = self._companies.shown(job.company), self._companies.group(job.company)
        named = tuple(dict.fromkeys(filter(None, (company, group))))
        title = short_title(job.title, named, job.places, with_kind=with_kind)
        return ShownNames(title=title, company=company, group=group)
