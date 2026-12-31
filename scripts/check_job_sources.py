"""
Reads every list where the Job Digest looks, once, and says what is there: whether it still
answers, how many jobs it has, and whom a board belongs to, because two companies can have a
board of the same name.

    python -m scripts.check_job_sources [part of a name ...]
"""

from __future__ import annotations

import sys
from collections.abc import Sequence

from src.utils.job_harvest import JobReader
from src.utils.job_sources import SOURCES, Source
from src.utils.open_jobs import Harvest
from src.utils.site_answers import UnreadablePageError


def describe(source: Source, harvest: Harvest) -> str:
    """One line on what was read, with a mark when somebody should look at it."""
    companies = {job.company for job in harvest.jobs if job.company}
    names = ", ".join(sorted(companies)[:3])
    first = source.name.split()[0].casefold()
    is_other = source.is_employer and companies and first not in names.casefold()
    mark = "?" if is_other or not harvest.jobs else " "
    count = f"{len(harvest.jobs)} of {harvest.total}"
    return f"{mark} {source.name}: {count}{f' ({names})' if names else ''}"


def main(wanted: Sequence[str], reader: JobReader | None = None) -> int:
    """Check the sources whose name has one of these parts, or all; 1 when one has a problem."""
    reader = reader or JobReader()
    lines = []
    for source in SOURCES:
        if wanted and not any(part.casefold() in source.name.casefold() for part in wanted):
            continue
        for url in source.lists_for({"quant"}, {"internship"}):
            try:
                line = describe(source, reader.read_list(url))
            except UnreadablePageError as exc:
                line = f"! {source.name}: {exc}"
            print(line, flush=True)
            lines.append(line)
    return int(any(not line.startswith(" ") for line in lines))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
