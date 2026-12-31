"""
Reads the newest jobs of the job sites with many employers, once, and says what is there: how many
jobs, and how many of them say a place, a day and their whole text. A site that changes its page
answers with less, or with nothing.

    python -m scripts.check_job_sites [--write] [key of a site ...]

`--write` keeps the numbers with today's date in `src/data/job_sites.toml`, next to each site.
Then the change shows what a site had before.
"""

from __future__ import annotations

import re
import sys
from collections.abc import Collection, Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor

from src.utils.job_harvest import JobReader
from src.utils.local_time import local_now
from src.utils.many_employers import JOB_SITES, SITES_FILE, JobSite
from src.utils.narrowed_lists import ANYTHING
from src.utils.open_jobs import OpenJob
from src.utils.safe_files import write_file
from src.utils.site_answers import UnreadablePageError

_TOGETHER = 8
_NOTHING = "0 jobs"


def described(jobs: Sequence[OpenJob]) -> str:
    """What the jobs of a site say, in numbers."""
    if not jobs:
        return _NOTHING
    said = {
        "jobs": len(jobs),
        "places": sum(bool(job.places) for job in jobs),
        "days": sum(bool(job.posted_at or job.closes_at) for job in jobs),
        "texts": sum(bool(job.text) for job in jobs),
    }
    return ", ".join(f"{count} {name}" for name, count in said.items())


def checked(site: JobSite, reader: JobReader) -> str:
    """What one site has, or a sentence on why it could not be read."""
    try:
        return described(reader.read_list(site.url, site.system, ANYTHING).jobs)
    except UnreadablePageError as exc:
        return f"! {exc}"


def with_numbers(written: str, found: Mapping[str, str]) -> str:
    """The text of the file with what was found at each site, below its countries."""
    for key, numbers in found.items():
        start = written.index(f"\n[{key}]\n")
        end = next(iter(re.finditer(r"\n\n", written[start:])), None)
        stop = start + end.start() if end else len(written)
        lines = [line for line in written[start:stop].split("\n") if not line.startswith("checked")]
        after = next(at for at, line in enumerate(lines) if line.startswith("countries")) + 1
        lines.insert(after, f'checked = "{local_now().date()}: {numbers}"')
        written = written[:start] + "\n".join(lines) + written[stop:]
    return written


def main(arguments: Collection[str], reader: JobReader | None = None) -> int:
    """Check the sites with these keys, or all; 1 when one of them has a problem."""
    wanted = {argument for argument in arguments if argument != "--write"}
    sites = [site for site in JOB_SITES if not wanted or site.key in wanted]
    shared = reader or JobReader()
    with ThreadPoolExecutor(_TOGETHER) as pool:
        found: dict[str, str] = {}
        for site, line in zip(sites, pool.map(lambda one: checked(one, shared), sites)):
            print(f"{site.name}: {line}", flush=True)
            found[site.key] = line
    good = {key: line for key, line in found.items() if not line.startswith(("!", _NOTHING))}
    if "--write" in arguments:
        written = with_numbers(SITES_FILE.read_text(encoding="utf-8"), good)
        write_file(SITES_FILE, written.encode())
    return int(len(good) < len(found))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
