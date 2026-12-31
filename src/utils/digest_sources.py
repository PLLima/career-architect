"""
Which lists a look reads: those that can have a job for the person, out of thousands.

What an employer had jobs for is written down (`job_sources.py`), but that changes. So every look
also reads some of the others, the ones that were not read for the longest time, and a list in
which something fit once is always read.
"""

from __future__ import annotations

import datetime
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Final

from src.db.digest_states import SourceState
from src.utils.job_fields import fields_in
from src.utils.job_levels import CHOSEN_LEVELS
from src.utils.job_sources import MANY, OWN, Source
from src.utils.job_wishes import Wanted
from src.utils.narrowed_lists import Sought
from src.utils.places import places_named, region_code
from src.utils.site_lanes import SLOW_SYSTEMS

# How many lists a look reads that had nothing for the person until now.
OTHERS_PER_LOOK: Final = 40
# Systems that want long rests would decide how long a look takes. Their employers take turns.
SLOW_PER_LOOK: Final = 8
# A list that was read for the same wishes so short a time ago is not asked again.
FRESH_FOR: Final = datetime.timedelta(hours=1)

_NEVER: Final = datetime.datetime.min.replace(tzinfo=datetime.UTC)


def _codes_of(country: str) -> list[str]:
    return [place.country for place in places_named(country)[:1] if place.kind == "country"]


def sought_by(wanted: Wanted) -> Sought:
    """What the sites are asked for, as far as they can be: nothing of it is about the person."""
    countries, regions = [], []
    for place in wanted.places:
        for code in _codes_of(place.country):
            countries.append(code)
            regions += [(code, region_code(code, name)) for name in sorted(place.regions)]
    named = {key for word in _words_of(wanted) for key in fields_in(word).fields}
    return Sought(
        countries=tuple(dict.fromkeys(countries)),
        regions=tuple(one for one in regions if one[1]),
        fields=tuple(sorted(wanted.fields | named)),
        levels=tuple(level for level in CHOSEN_LEVELS if level in wanted.levels),
    )


def _words_of(wanted: Wanted) -> list[str]:
    """The words of titles that are looked for, besides the fields that the app knows."""
    return [*wanted.also, *(word for _, words in wanted.own_fields for word in words)]


@dataclass(frozen=True)
class ListChoice:
    """Chooses the lists for what somebody looks for."""

    wanted: Wanted
    states: Mapping[str, SourceState]
    # Every list that is on, also the ones that never had a job for the person.
    reads_all: bool = False
    # The look that goes on, whose lists stay the same.
    look: str = ""

    def is_wanted(self, source: Source, sought: Sought) -> bool:
        """Whether a list can have a job for the person."""
        if source.sectors[0] == OWN:
            return True
        state = self.states.get(source.key)
        if state is not None and state.fitting > 0:
            return True
        # A word of a title that belongs to no field can be anywhere.
        says_nothing = any(fields_in(word).says_nothing for word in _words_of(self.wanted))
        fields = () if says_nothing else sought.fields
        return source.has_jobs_in(sought.countries) and source.has_jobs_about(fields)

    def _turn(self, source: Source) -> tuple[bool, datetime.datetime]:
        """Those that this look has read already, and then those that wait for the longest time."""
        state = self.states.get(source.key)
        if state is None:
            return True, _NEVER
        return state.look != self.look or not self.look, state.asked_at or state.read_at or _NEVER

    def wanted_among(self, sources: Iterable[Source]) -> frozenset[str]:
        """The keys of those that can have a job for the person."""
        sought = sought_by(self.wanted)
        return frozenset(one.key for one in sources if self.is_wanted(one, sought))

    def among(self, sources: Sequence[Source]) -> list[Source]:
        """The lists that a look reads."""
        sought = sought_by(self.wanted)
        in_turn = sorted(sources, key=self._turn)
        chosen: list[Source] = []
        others: list[Source] = []
        for source in in_turn:
            is_read = self.reads_all or self.is_wanted(source, sought)
            (chosen if is_read else others).append(source)
        near = [
            one
            for one in others
            if one.sectors[0] != MANY and one.has_jobs_in(sought.countries)
        ]
        slow: Counter[str] = Counter()
        read = []
        for source in (*chosen, *near[:OTHERS_PER_LOOK]):
            slow[source.system] += 1
            if source.system not in SLOW_SYSTEMS or slow[source.system] <= SLOW_PER_LOOK:
                read.append(source)
        return read


def is_fresh(state: SourceState | None, wishes: str, now: datetime.datetime) -> bool:
    """Whether a list was read to its end for the same wishes a moment ago."""
    if state is None or state.read_at is None or state.status != "read" or state.waiting:
        return False
    return state.wishes == wishes and now - state.read_at < FRESH_FOR
