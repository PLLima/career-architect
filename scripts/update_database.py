"""
Gives every record of the database the structure of today, instead of waiting for its next
change. By default it only reads, and reports what it would do; docs/install.md says
how to use it.

    python -m scripts.update_database --report FILE --questions FILE
    python -m scripts.update_database --make-copy FOLDER
    python -m scripts.update_database --write --copy FOLDER --answers FILE
    python -m scripts.update_database --go-back --copy FOLDER --write
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Callable, Iterator, Sequence
from contextlib import AbstractContextManager, contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from pymongo.errors import PyMongoError

from scripts.database_update.conversion import Conversion, convert
from scripts.database_update.copies import (
    check_copy,
    find_older,
    free_place,
    make_copy,
    put_back,
    read_copy,
    write_private_file,
)
from scripts.database_update.judgments import Judgment, is_identical
from scripts.database_update.problems import UpdateError
from scripts.database_update.questions import (
    Answers,
    merge_questions,
    questions_file,
    read_answers,
)
from scripts.database_update.records import Judge
from scripts.database_update.report import Findings, result_of, write_report
from scripts.database_update.snapshot import (
    MemoryDatabase,
    Records,
    Snapshot,
    read_everything,
)
from scripts.database_update.structure import NEVER_CONVERTED, STRUCTURE
from scripts.database_update.views import Difference, View, compare, look_at
from src.api.http_errors import describe_error
from src.config import Config
from src.db.client import DatabaseClient
from src.utils.count_of import count_of
from src.utils.local_time import local_now

type OpenDatabase = Callable[[], AbstractContextManager[Any]]

# How often somebody who waits hears how far it is.
_TELL_EVERY = 25


@dataclass(frozen=True)
class Rehearsal:
    """The whole update, done in memory with the records as they are."""

    records: Records
    shown_before: View
    findings: Findings


def rehearse(records: Records, answers: Answers) -> Rehearsal:
    """
    Does in memory what `convert` does to a database, and compares what the app shows before
    and after. Nothing outside of this process changes.
    """
    database = MemoryDatabase(records)
    before = look_at(database)
    conversion = convert(database, answers)
    answers.check()
    findings = Findings(
        conversion,
        merge_questions(one for judgment in conversion.left for one in judgment.questions),
        compare(before, look_at(database), conversion.written),
        Judge(Snapshot(records), answers).name_of,
        [name for name in records if name not in {*STRUCTURE, *NEVER_CONVERTED}],
        answers.not_needed,
    )
    return Rehearsal(records, before, findings)


@contextmanager
def _open_database() -> Iterator[Any]:
    """The database of the settings, as the app opens it."""
    print(f'Reading the database "{Config.DB_NAME}"…', flush=True)
    client = DatabaseClient()
    try:
        yield client.db
    finally:
        client.client.close()


def _tell_progress(total: int) -> Callable[[Judgment], None]:
    written = 0

    def tell(_: Judgment) -> None:
        nonlocal written
        written += 1
        if written % _TELL_EVERY == 0:
            print(f"{written:,} of {count_of(total, 'record')} converted…", flush=True)

    return tell


def _write(database: Any, rehearsal: Rehearsal, answers: Answers, copy: Path) -> Rehearsal:
    """Converts the database itself, and looks at it again afterwards."""
    findings = rehearsal.findings
    if unexpected := [str(one) for one in findings.differences if not one.is_announced]:
        listed = "\n".join(f"    {line}" for line in unexpected)
        raise UpdateError(
            "Nothing was written: the app would show something else afterwards, and no change "
            f"explains it.\n{listed}"
        )
    planned = findings.conversion.written
    if planned:
        check_copy(copy, rehearsal.records, planned)
    done = convert(database, answers, _tell_progress(len(planned)))
    after = rehearse(read_everything(database), answers)
    _tell_result(done, compare(rehearsal.shown_before, after.shown_before, done.written))
    _tell_changes(done, rehearsal.records)
    return after


def _tell_changes(done: Conversion, records: Records) -> None:
    """Which records somebody changed after the copy was checked, and before they were converted."""
    checked = {
        (name, str(record.get("_id"))): record
        for name, found in records.items()
        for record in found
    }
    newer = [
        f"{one.collection} {one.record_id}"
        for one in done.written
        if not is_identical(one.before, checked.get((one.collection, one.record_id)))
    ]
    if newer:
        listed = ", ".join(newer)
        print(f"Changed at the same time, so that the copy holds them as before: {listed}")


def _tell_result(done: Conversion, differences: Sequence[Difference]) -> None:
    """What was written, and whether the app shows the same as before."""
    print(f"{count_of(len(done.written), 'record')} converted.")
    for difference in differences:
        about = "as the report said" if difference.is_announced else "unless you changed it now"
        print(f"The app shows something else, {about}: {difference}")
    if not differences:
        print("The app shows the same as before.")


def _go_back(database: Any, copy: Path, *, is_writing: bool) -> None:
    """Says which records differ from a copy, and brings them back when that is asked for."""
    copied = read_copy(copy)
    records = read_everything(database)
    older = find_older(records, copied)
    in_copy = {str(record.get("_id")) for found in copied.values() for record in found}
    newer = [one for found in records.values() for one in found if str(one["_id"]) not in in_copy]
    print(f"Changed or deleted since the copy: {count_of(len(older), 'record')}.")
    print(f"Added since the copy, and left as they are: {count_of(len(newer), 'record')}.")
    if not is_writing:
        print(
            "Nothing was written to the database. With --write, the copy replaces what changed "
            "or was deleted, and everything that was entered there since is lost."
        )
        return
    put_back(database, older)
    if left := find_older(read_everything(database), copied):
        raise UpdateError(
            f"{count_of(len(left), 'record')} changed again meanwhile. Close the app on every "
            "computer, and do it again."
        )
    print("The database holds every record of the copy again.")


def _update(args: argparse.Namespace, open_database: OpenDatabase) -> None:
    """Does what the options ask for."""
    if args.make_copy:
        with open_database() as database:
            count = make_copy(database, args.make_copy)
        print(f"{count_of(count, 'record')} copied to {args.make_copy}. The copy is complete.")
        return
    if args.go_back:
        with open_database() as database:
            _go_back(database, args.copy, is_writing=args.write)
        return
    for path in filter(None, (args.report, args.questions)):
        free_place(path)
    answers = read_answers(args.answers) if args.answers else Answers()
    if args.from_copy:
        rehearsal = rehearse(read_copy(args.from_copy), answers)
    else:
        with open_database() as database:
            rehearsal = rehearse(read_everything(database), answers)
            if args.write:
                rehearsal = _write(database, rehearsal, answers, args.copy)
    _hand_over(args, rehearsal.findings)


def _hand_over(args: argparse.Namespace, findings: Findings) -> None:
    """Writes the report and the questions to where they were asked for."""
    result = f"{'A second look: ' if args.write else ''}{result_of(findings)}"
    if args.report:
        write_private_file(args.report, write_report(findings, local_now()).encode("utf-8"))
        print(f"{result} The report is in {args.report}.")
    else:
        print(result if args.write else write_report(findings, local_now()))
    if args.questions and findings.questions:
        write_private_file(args.questions, questions_file(findings.questions))
        print(f"Write the answers into {args.questions}, and give it with --answers.")
    elif args.questions:
        print("There is no question, so there is no file for the answers.")
    if not args.write:
        print("Nothing was written to the database.")


def _read_arguments(argv: Sequence[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="python -m scripts.update_database",
        description="Compares every record of the database with its structure, and reports it. "
        "Nothing is written to the database without --write.",
    )
    parser.add_argument("--report", type=Path, metavar="FILE",
                        help="write the report into this new file, not on the screen")  # fmt: skip
    parser.add_argument("--questions", type=Path, metavar="FILE",
                        help="write the open questions into this new file")  # fmt: skip
    parser.add_argument("--answers", type=Path, metavar="FILE",
                        help="the file of --questions with the answers in it")  # fmt: skip
    parser.add_argument("--from-copy", type=Path, metavar="FOLDER",
                        help="read a copy and not the database")  # fmt: skip
    parser.add_argument("--make-copy", type=Path, metavar="FOLDER",
                        help="only copy the database into this new folder")  # fmt: skip
    parser.add_argument("--write", action="store_true",
                        help="convert what no question is open about; needs --copy")  # fmt: skip
    parser.add_argument("--copy", type=Path, metavar="FOLDER",
                        help="the copy to go back to, from --make-copy")  # fmt: skip
    parser.add_argument("--go-back", action="store_true",
                        help="give every record of --copy back; asks for --write, too")  # fmt: skip
    args = parser.parse_args(argv)
    about_files = (args.report, args.questions, args.answers, args.from_copy)
    if args.make_copy and any((*about_files, args.write, args.copy, args.go_back)):
        parser.error("--make-copy goes without any other option")
    if args.go_back and (any(about_files) or not args.copy):
        parser.error("--go-back needs --copy, and takes no other option but --write")
    if args.write and args.from_copy:
        parser.error("--write converts the database, so it goes without --from-copy")
    if args.write and not args.copy:
        parser.error("--write needs --copy, the folder of a copy to go back to")
    if args.copy and not (args.write or args.go_back):
        parser.error("--copy is only for --write and --go-back")
    return args


def main(
    argv: Sequence[str] | None = None, open_database: OpenDatabase = _open_database
) -> int:
    """Command-line entry; exits with 1 when it could not do what was asked."""
    args = _read_arguments(argv)
    try:
        _update(args, open_database)
    except UpdateError as exc:
        print(exc, file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print(
            "\nStopped. Every record is whole, in its old form or in the new one, and the app "
            "reads both. Do it again to complete it.",
            file=sys.stderr,
        )
        return 130
    except (PyMongoError, OSError) as exc:
        print(describe_error(exc), file=sys.stderr)
        return 1
    except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
        # A program that writes to a database says what went wrong, and never shows a value.
        print(
            f"Something unexpected went wrong ({type(exc).__name__}). What was converted stays "
            "converted, and nothing else changed.",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
