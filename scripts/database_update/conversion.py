"""
Writes what was judged, one write for each record, and in an order in which being stopped
anywhere leaves something twice and never nowhere: an application says how it was found before
its posting stops saying it.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any, Final

from scripts.database_update.judgments import Judgment
from scripts.database_update.problems import UpdateError
from scripts.database_update.questions import Answers
from scripts.database_update.records import Judge
from scripts.database_update.snapshot import Snapshot, read_everything

# Applications and what waits for them take two rounds. More are only needed when something
# else changes the database at the same time.
_MOST_ROUNDS: Final = 6


@dataclass
class Conversion:
    """What was written, and what every record is afterwards."""

    # In the order of the writes.
    written: list[Judgment] = field(default_factory=list)
    # Every record as it was judged last.
    left: list[Judgment] = field(default_factory=list)

    @property
    def is_done(self) -> bool:
        """Whether every record has its form of today, or the one that somebody chose."""
        return not any(judgment.questions or judgment.changes for judgment in self.left)


def convert(
    database: Any, answers: Answers, on_write: Callable[[Judgment], None] = lambda _: None
) -> Conversion:
    """
    Writes every record that nothing is left to say about. Each write asks for the record as
    it was read; one that changed meanwhile is read and judged again. Doing all of it again
    completes it, and changes nothing that is done.
    """
    conversion = Conversion()
    for _ in range(_MOST_ROUNDS):
        conversion.left = Judge(Snapshot(read_everything(database)), answers).judge_all()
        ready = [judgment for judgment in conversion.left if judgment.is_ready]
        if not ready:
            return conversion
        for judgment in ready:
            collection = database.get_collection(judgment.collection)
            if collection.update_one(judgment.as_read, judgment.update).matched_count:
                conversion.written.append(judgment)
                on_write(judgment)
    raise UpdateError(
        "Something else keeps changing the database. What was converted stays converted. Close "
        "the app on every computer, and do it again to complete it."
    )
