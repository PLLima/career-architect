"""Tests for what a site allows programs to ask for. Every site here is invented."""

import unittest

from src.utils.site_answers import PLAIN_TEXT, Answer, UnreadablePageError
from src.utils.site_rules import may_ask

SITE = "https://jobs.example"


def _may_ask(rules: str | UnreadablePageError, path: str) -> bool:
    asked = []

    def ask(address: str, wanted: str) -> Answer:
        asked.append((address, wanted))
        if isinstance(rules, UnreadablePageError):
            raise rules
        return Answer(address, "text/plain", rules.encode())

    answer = may_ask(f"{SITE}{path}", ask)
    assert asked == [(f"{SITE}/robots.txt", PLAIN_TEXT)]
    return answer


class TestSiteRules(unittest.TestCase):
    """The rules of a site for programs, as RFC 9309 has them."""

    def test_the_longest_rule_counts(self) -> None:
        """Whatever its place in the file. Of two that are as long, the one that allows."""
        rules = """
            # What programs may read
            User-agent: *
            Disallow: /          # everything,
            Allow: /$
            Allow: /api/jobs     # but not this
            Disallow: /api/jobs/private
            Disallow: /api/*.json$
            Disallow: /*?team=*&secret=
            Allow: /same
            Disallow: /same
        """
        for path, is_allowed in (
            ("/", True), ("", True), ("/about", False), ("/api/jobs", True),
            ("/api/jobs?start=10", True), ("/api/jobs/private/1", False), ("/api", False),
            ("/api/jobs.json", False), ("/api/jobs.json?a=1", True), ("/same/page", True),
            ("/api/jobs?team=1&secret=2", False), ("/api/jobs?team=1", True),
        ):  # fmt: skip
            with self.subTest(path=path):
                self.assertIs(_may_ask(rules, path), is_allowed)

    def test_the_rules_for_a_program_of_this_name(self) -> None:
        """They count in place of those for all. Names in a row share what follows them."""
        rules = (
            "User-agent: Other\nUser-agent: CareerArchitect/3.0\nDisallow: /own\n\n"
            "User-agent: *\nDisallow: /all\nSitemap: https://jobs.example/map.xml\n"
        )
        self.assertFalse(_may_ask(rules, "/own"))
        self.assertTrue(_may_ask(rules, "/all"))
        self.assertTrue(_may_ask("User-agent: Other\nDisallow: /", "/jobs"))
        self.assertFalse(_may_ask("USER-AGENT: *\nDISALLOW: /caf%C3%A9", "/caf%c3%a9/1"))

    def test_a_file_that_says_nothing(self) -> None:
        """An empty one, one with an empty rule, a page in its place, and one without a name."""
        for rules in ("", "User-agent: *\nDisallow:", "<html>Jobs: all</html>", "Disallow: /"):
            with self.subTest(rules=rules):
                self.assertTrue(_may_ask(rules, "/jobs"))

    def test_a_site_that_does_not_show_its_rules(self) -> None:
        """No such file allows everything. A site in trouble, or asking for a pause, nothing."""
        allowed = {404: True, 403: True, 429: False, 503: False, 0: False}
        for status, is_allowed in allowed.items():
            with self.subTest(status=status):
                self.assertIs(_may_ask(UnreadablePageError("No", status), "/jobs"), is_allowed)

    def test_rules_that_are_made_to_take_long(self) -> None:
        """Many places for any text are looked for one after the other."""
        rules = f"User-agent: *\nDisallow: /{'*a' * 5_000}$"
        self.assertTrue(_may_ask(rules, f"/{'a' * 4_000}b"))


if __name__ == "__main__":
    unittest.main()
