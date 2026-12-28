"""
What the addresses of job systems say. Many employers have their jobs at one of them, and each
system writes the address of a job in one way, whatever the job and the employer are called.
"""

from __future__ import annotations

import re
from urllib.parse import SplitResult

_UUID = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
_LANGUAGE = r"(?:[a-z]{2}(?:-[a-z]{2})?/)?"
# The page of one job, without what the site adds behind it, such as `/apply`.
_JOB_PAGE_RE = re.compile(
    "|".join(
        [
            rf"[\w-]+\.recruitee\.com/{_LANGUAGE}o/[^/]+",
            r"[\w-]+\.breezy\.hr/p/[^/]+",
            r"(?:job-)?boards(?:\.eu)?\.greenhouse\.io/[^/]+/jobs/\d+",
            rf"jobs(?:\.eu)?\.lever\.co/[^/]+/{_UUID}",
            rf"jobs\.ashbyhq\.com/[^/]+/{_UUID}",
            r"jobs\.smartrecruiters\.com/[^/]+/\d+(?:-[^/]*)?",
            rf"[\w.-]+\.teamtailor\.com/{_LANGUAGE}jobs/\d+(?:-[^/]*)?",
            r"[\w-]+\.jobs\.personio\.(?:de|com)/job/\d+",
            r"apply\.workable\.com/(?:[^/]+/)?j/[0-9a-f]+",
            rf"[\w-]+\.pinpointhq\.com/{_LANGUAGE}postings/{_UUID}",
            r"[\w-]+\.bamboohr\.com/careers/\d+",
            rf"ats\.rippling\.com/{_LANGUAGE}[^/]+/jobs/{_UUID}",
            r"[\w-]+\.applytojob\.com/apply/\w+(?:/[^/]+)?",
            r"jobs\.jobvite\.com/(?:[^/]+/)+job/\w+",
        ]
    ),
    re.IGNORECASE,
)


def site_of(address: SplitResult) -> str:
    """The name of a site without what stands in front of it, such as `example.com`."""
    return ".".join((address.hostname or "").split(".")[-2:])


def is_job_page(address: SplitResult) -> bool:
    """Whether an address is known to be that of the page of one job at a job system."""
    return bool(_JOB_PAGE_RE.fullmatch(f"{address.hostname}{address.path.rstrip('/')}"))
