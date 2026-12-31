"""Many sites are read at the same time, and each of them slowly."""

from __future__ import annotations

import threading
import unittest

from src.utils.running_work import RunStoppedError, stoppable_run
from src.utils.site_lanes import SLOW_SYSTEMS, Lane, lanes_of


class LaneTest(unittest.TestCase):
    """What one thread does at one site."""

    def test_each_site_has_a_lane(self) -> None:
        """The longest comes first, because it ends last."""
        items = [("https://b.example/1", ""), *((f"https://a.example/{n}", "") for n in range(3))]
        lanes = lanes_of(items, lambda item: item)
        self.assertEqual([lane.site for lane in lanes], ["a.example", "b.example"])
        self.assertEqual([len(lane) for lane in lanes], [3, 1])

    def test_a_system_with_many_lists_gets_a_few_threads(self) -> None:
        """Which share what is in its lane, so that nothing is read twice."""
        many = [(f"https://boards.greenhouse.io/{n}", "") for n in range(90)]
        lanes = lanes_of([*many, ("https://a.example", "")], lambda item: item)
        self.assertEqual(len(lanes), 4)
        self.assertIs(lanes[0], lanes[2])
        read: list[tuple[str, str]] = []
        threads = [threading.Thread(target=lane.run, args=(read.append,)) for lane in lanes]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(30)
        self.assertEqual(sorted(read), sorted([*many, ("https://a.example", "")]))

    def test_a_system_that_wants_rests_has_one_lane_for_all_its_employers(self) -> None:
        """Whatever their addresses are, and with a rest between two lists, not after the last."""
        items = [(f"https://acme{n}.wd3.myworkdayjobs.com/jobs", "workday") for n in range(40)]
        [lane] = lanes_of(items, lambda item: item)
        self.assertEqual((lane.site, lane.is_slow), ("workday", True))
        [lane] = lanes_of(items[:3], lambda item: item)
        rests: list[float] = []
        lane.run(lambda _item: None, rests.append)
        self.assertAlmostEqual(sum(rests), 2 * SLOW_SYSTEMS["workday"])

    def test_a_stop_ends_a_rest(self) -> None:
        """Nobody waits twenty seconds for it."""
        stop = threading.Event()
        lane: Lane[int] = Lane("workday", 20.0)
        lane.add(1)
        lane.add(2)
        read: list[int] = []
        rests: list[float] = []

        def rest(seconds: float) -> None:
            rests.append(seconds)
            stop.set()

        with stoppable_run(stop), self.assertRaises(RunStoppedError):
            lane.run(read.append, rest)
        self.assertEqual((read, len(rests)), ([1], 1))


if __name__ == "__main__":
    unittest.main()
