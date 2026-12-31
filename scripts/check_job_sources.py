"""
Reads every list where the Job Digest looks, once, and says what is there: whether it still
answers, how many jobs it has, and whom a board belongs to, because two companies can have a
board of the same name.

    python -m scripts.check_job_sources [part of a name ...]

With a folder, it also writes into the catalog (`src/data/job_sources.tsv`) in which countries
and fields each employer had jobs, which decides whom a look asks. A new employer is one line
there, whose last three columns are empty. Reading all of them takes about half an hour. What
was read is kept in the folder, so that the run goes on after a stop, and so that the columns
can be worked out again after the words of a field changed. Empty the folder for a new run.

    python -m scripts.check_job_sources --write ~/.cache/career-architect-sources
"""

from __future__ import annotations

import argparse
import json
import sys
import threading
import time
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from pathlib import Path
from typing import Any, Final

from src.utils.job_fields import fields_in
from src.utils.job_harvest import JobReader
from src.utils.job_places import where_is
from src.utils.job_sources import (
    CATALOG,
    COLUMNS,
    EMPLOYERS,
    EVERYWHERE,
    SOURCES,
    Source,
    read_catalog,
)
from src.utils.narrowed_lists import Sought
from src.utils.open_jobs import Harvest
from src.utils.places import places_named
from src.utils.safe_files import write_file
from src.utils.site_answers import UnreadablePageError
from src.utils.site_lanes import lanes_of

_AT_ONCE: Final = 16
# A country or a field with fewer of the jobs of a long list than this is more often a word that
# was misread than one in which the employer looks for people.
_LEAST_SHARE: Final = 0.004
# An employer with jobs in more countries than this can have one in any other, too.
_MOST_COUNTRIES: Final = 40
# Of an employer that shows only its newest jobs, nobody knows in which countries the rest are.
_MOST_OF_A_PART: Final = 4


def describe(source: Source, harvest: Harvest) -> str:
    """One line on what was read, with a mark when somebody should look at it."""
    companies = {job.company for job in harvest.jobs if job.company}
    names = ", ".join(sorted(companies)[:3])
    first = source.name.split()[0].casefold()
    is_other = source.is_employer and companies and first not in names.casefold()
    mark = "?" if is_other or not harvest.jobs else " "
    count = f"{len(harvest.jobs)} of {harvest.total}"
    return f"{mark} {source.name}: {count}{f' ({names})' if names else ''}"


def check(wanted: Sequence[str], reader: JobReader) -> int:
    """Check the sources whose name has one of these parts, or all; 1 when one has a problem."""
    lines = []
    sought = Sought(fields=("quant",), levels=("internship",))
    for source in SOURCES:
        if wanted and not any(part.casefold() in source.name.casefold() for part in wanted):
            continue
        for url in source.lists_for(sought):
            try:
                line = describe(source, reader.read_list(url, source.system))
            except UnreadablePageError as exc:
                line = f"! {source.name}: {exc}"
            print(line, flush=True)
            lines.append(line)
    return int(any(not line.startswith(" ") for line in lines))


# -- What the catalog says about each employer ----------------------------------------------------


def _kept(harvest: Harvest) -> dict[str, Any]:
    """What is kept of a list: enough to work out the columns again."""
    jobs = [[job.title, job.department, *job.places] for job in harvest.jobs]
    return {"jobs": jobs, "whole": harvest.is_whole}


def _read_kept(path: Path) -> dict[str, dict[str, Any]]:
    """What an earlier run has read, by the keys of the sources."""
    lines = path.read_text(encoding="utf-8").splitlines() if path.exists() else []
    kept = {}
    for line in lines:
        try:
            record = json.loads(line)
        except ValueError:
            # The run was stopped while it wrote this line.
            continue
        kept[record["key"]] = record
    return kept


def read_all(sources: Iterable[Source], path: Path, reader: JobReader) -> None:
    """Read each of these once, and keep what was read, one line for each."""
    writing = threading.Lock()

    def read(source: Source) -> None:
        started = time.monotonic()
        try:
            harvest = reader.read_list(source.lists_for(Sought())[0], source.system)
            record = _kept(harvest)
        except UnreadablePageError as exc:
            record = {"problem": str(exc)}
        seconds = round(time.monotonic() - started, 1)
        line = json.dumps({"key": source.key, **record, "seconds": seconds}, ensure_ascii=False)
        with writing, path.open("a", encoding="utf-8") as kept:
            kept.write(f"{line}\n")
        print(f"{source.name}: {record.get('problem') or len(record['jobs'])}", flush=True)

    lanes = lanes_of(sources, lambda source: (source.url, source.system))
    with ThreadPoolExecutor(_AT_ONCE) as pool:
        tasks = [pool.submit(lane.run, read) for lane in lanes]
    for task in tasks:
        # An error that nobody expected ends one lane, and is told once the others are done.
        task.result()


def _most_first(found: Counter[str], jobs: int) -> tuple[str, ...]:
    return tuple(name for name, count in found.most_common() if count >= _LEAST_SHARE * jobs)


def described(source: Source, jobs: Sequence[Sequence[str]], *, is_whole: bool) -> Source:
    """An employer with the countries and the fields in which it had these jobs."""
    countries: Counter[str] = Counter()
    fields: Counter[str] = Counter()
    for title, department, *places in jobs:
        there = {code for where in where_is(places) for code in _codes_of(where.country)}
        countries.update(there or filter(None, [source.home]))
        fields.update(fields_in(title).fields or fields_in(department).fields)
    codes = _most_first(countries, len(jobs))
    if len(codes) > (_MOST_COUNTRIES if is_whole else _MOST_OF_A_PART):
        codes = (EVERYWHERE, *codes)
    return replace(source, countries=codes, fields=_most_first(fields, len(jobs)))


def _codes_of(country: str) -> list[str]:
    return [place.country for place in places_named(country)[:1]]


def write_catalog(kept: Mapping[str, Mapping[str, Any]], path: Path = CATALOG) -> None:
    """
    Write what is known about the employers now. One that could not be read, or has no job now,
    stays as it was: whether it goes is for a person to decide.
    """
    lines = ["\t".join(COLUMNS)]
    for source in read_catalog(path):
        record = kept.get(source.key, {})
        if jobs := record.get("jobs"):
            source = described(source, jobs, is_whole=bool(record.get("whole")))
        cells = (
            source.key, source.system, source.url, source.name, ",".join(source.sectors),
            ",".join(source.countries), ",".join(source.fields), source.home,
        )  # fmt: skip
        lines.append("\t".join(cells))
    write_file(path, ("\n".join(lines) + "\n").encode())


def main(arguments: Sequence[str], reader: JobReader | None = None) -> int:
    """Check some sources, or read all of them again for the catalog."""
    parser = argparse.ArgumentParser(description="Read the lists of the Job Digest once.")
    parser.add_argument("names", nargs="*", help="only the sources with one of these in the name")
    parser.add_argument("--write", type=Path, metavar="FOLDER", help="renew the catalog")
    chosen = parser.parse_args(arguments)
    reader = reader or JobReader()
    if chosen.write is None:
        return check(chosen.names, reader)
    chosen.write.mkdir(parents=True, exist_ok=True)
    path = chosen.write / "read.jsonl"
    there = _read_kept(path)
    read_all([source for source in EMPLOYERS if source.key not in there], path, reader)
    write_catalog(_read_kept(path))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
