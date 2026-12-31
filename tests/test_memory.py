"""Tests of the memory that is given back after a long run."""

import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from src.utils.memory import give_back_memory


class GiveBackMemoryTest(unittest.TestCase):
    """What happens after a look."""

    def test_linux_is_asked_to_take_it_back(self) -> None:
        """The usual C library has a function for it."""
        library = MagicMock()
        with patch("sys.platform", "linux"), patch("ctypes.CDLL", return_value=library):
            give_back_memory()
        library.malloc_trim.assert_called_once_with(0)

    def test_another_c_library_is_no_problem(self) -> None:
        """Not every Linux has the usual one."""
        with patch("sys.platform", "linux"), patch("ctypes.CDLL", return_value=SimpleNamespace()):
            give_back_memory()

    def test_other_systems_do_it_by_themselves(self) -> None:
        """Windows and macOS have no such function."""
        for system in ("win32", "darwin"):
            with (
                self.subTest(system=system),
                patch("sys.platform", system),
                patch("ctypes.CDLL") as library,
                patch("gc.collect") as collect,
            ):
                give_back_memory()
                library.assert_not_called()
                collect.assert_called_once_with()


if __name__ == "__main__":
    unittest.main()
