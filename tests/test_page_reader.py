"""
Tests for reading a page of the internet: where the connection goes, what comes back of a page,
and what is said about one that cannot be read. No test reaches a real site.
"""

import socket
import subprocess
import threading
import unittest
from collections.abc import Callable, Iterator, Mapping
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest.mock import MagicMock, patch

import httpx

from src.utils import page_reader, site_answers
from src.utils.page_reader import (
    MAX_PAGE_CHARS,
    NO_EMPLOYER,
    NO_PDF_TEXT,
    NO_TEXT,
    TOO_LONG,
    ListLimits,
    ReadPage,
    read_page,
)
from src.utils.running_work import RunStoppedError, stoppable_run
from src.utils.site_answers import (
    BROWSER_ONLY,
    GONE,
    LOGIN,
    MAX_REDIRECTS,
    NO_LINK,
    NO_PAGE,
    NOT_FOUND,
    NOT_PUBLIC,
    NOT_REACHED,
    SITE_FAILED,
    TOO_LARGE,
    TOO_OFTEN,
    TOO_SLOW,
    UnreadablePageError,
    is_public_address,
)

PUBLIC = "93.184.216.34"
LINK = "https://careers.example/jobs/42"
POSTING = "Embedded engineer for flight software in Rust, in Toulouse, from March. " * 6
HTML = {"content-type": "text/html; charset=utf-8"}

type Answers = Mapping[str, httpx.Response | Exception | Callable[[], httpx.Response]]


def _page(body: str, title: str = "Embedded Engineer") -> httpx.Response:
    return httpx.Response(
        200,
        headers=HTML,
        text=f"<!DOCTYPE html><html><head><title>{title}</title></head><body>{body}</body></html>",
    )


class _Sites(httpx.MockTransport):
    """Invented sites by the name they are asked for, and what they were asked."""

    def __init__(self, answers: Answers) -> None:
        super().__init__(self._answer)
        self._answers = answers
        self.asked: list[httpx.Request] = []

    def _answer(self, request: httpx.Request) -> httpx.Response:
        self.asked.append(request)
        answer = self._answers[f"{request.headers['host']}{request.url.path}"]
        if isinstance(answer, Exception):
            raise answer
        return answer if isinstance(answer, httpx.Response) else answer()


def _read(answer: httpx.Response | Exception, link: str = LINK) -> ReadPage:
    """What is read of a page of an invented site at a public address."""
    sites = _Sites({"careers.example/jobs/42": answer})
    return read_page(link, find=lambda _host: [PUBLIC], transport=sites)


class TestWhereItConnects(unittest.TestCase):
    """The connection goes to the address that was checked, and to nothing of this network."""

    def _refusal(self, link: str, addresses: list[str] | None = None) -> str:
        """Why a link is refused before anything is asked."""
        sites = _Sites({})
        with self.assertRaises(UnreadablePageError) as caught:
            read_page(link, find=lambda _host: addresses or [], transport=sites)
        self.assertEqual(sites.asked, [])
        return str(caught.exception)

    def test_only_addresses_of_the_public_internet_are_public(self) -> None:
        """Private, shared, reserved, multicast and mapped addresses are not."""
        for address in (
            "127.0.0.1", "0.0.0.0", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.169.254",
            "100.64.0.1", "224.0.0.1", "240.0.0.1", "255.255.255.255", "x", "",
            "::", "::1", "fe80::1", "fe80::1%eth0", "fc00::1", "fec0::1", "ff02::1", "2001:db8::1",
            # An IPv4 address of this computer or network, written as an IPv6 address.
            "::ffff:127.0.0.1", "::ffff:192.168.1.1", "::127.0.0.1", "::ffff:0:127.0.0.1",
            "64:ff9b::127.0.0.1", "64:ff9b::a00:1", "64:ff9b:1::1", "2002:7f00:1::",
            "2001:0:7f00:1::",
        ):  # fmt: skip
            with self.subTest(address=address):
                self.assertFalse(is_public_address(address))
        for address in (PUBLIC, "2606:4700::1111", f"::ffff:{PUBLIC}", f"64:ff9b::{PUBLIC}"):
            with self.subTest(address=address):
                self.assertTrue(is_public_address(address))

    def test_a_link_into_this_computer_or_network_is_refused(self) -> None:
        """By its name, its address or its port, and also when only one address is inside."""
        for link in (
            "http://localhost:8000/api/health", "http://localhost/", "https://printer.local/",
            "https://api.internal/", "https://app.localhost./", "http://127.0.0.1/",
            "http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://169.254.169.254/latest",
            f"http://{PUBLIC}:22/", "https://careers.example:8443/",
            "https://careers.example:99999/",
        ):  # fmt: skip
            with self.subTest(link=link):
                self.assertEqual(self._refusal(link, [PUBLIC]), NOT_PUBLIC)
        # Other ways to write 127.0.0.1 are names, which are looked up.
        for addresses in (["127.0.0.1"], [PUBLIC, "10.0.0.5"], ["::1", PUBLIC], ["not-an-ip"]):
            with self.subTest(addresses=addresses):
                self.assertEqual(self._refusal("http://2130706433/", addresses), NOT_PUBLIC)

    def test_what_is_no_link_is_refused(self) -> None:
        """Other schemes, credentials, and what has no site."""
        for link in (
            "", "careers.example", "file:///etc/passwd", "ftp://careers.example/a", "https://",
            "https:///jobs", "javascript:alert(1)", "https://user:word@careers.example/",
            "https://careers.example/\n", "https://careers.example/a b", "https://[::1",
            "http://careers.example:port/",
        ):  # fmt: skip
            with self.subTest(link=link):
                self.assertEqual(self._refusal(link, [PUBLIC]), NO_LINK)
        self.assertEqual(self._refusal(f"{LINK}?a={'a' * 2_000}", [PUBLIC]), TOO_LONG)

    def test_a_job_system_without_an_employer(self) -> None:
        """It is said before anything is asked. A company can have a name of two letters."""
        for host in (
            "jobs.ashbyhq.com", "jobs.lever.co", "jobs.eu.lever.co", "boards.greenhouse.io",
            "job-boards.eu.greenhouse.io", "apply.workable.com", "Careers.SmartRecruiters.com",
            "ats.rippling.com", "jobs.jobvite.com",
        ):  # fmt: skip
            with self.subTest(host=host):
                self.assertEqual(self._refusal(f"https://{host}"), NO_EMPLOYER)
                self.assertEqual(self._refusal(f"https://{host}/?utm_source=x"), NO_EMPLOYER)
                self.assertEqual(self._refusal(f"https://{host}/hp", []), NOT_FOUND)

    def test_a_site_that_is_not_found(self) -> None:
        """No address, no answer of the name service, and a name that is too long for it."""
        self.assertEqual(self._refusal(LINK, []), NOT_FOUND)
        for problem in (socket.gaierror(-2, "unknown"), UnicodeError("label too long")):
            with self.subTest(problem=problem), self.assertRaises(UnreadablePageError) as caught:
                read_page(LINK, find=MagicMock(side_effect=problem))
            self.assertEqual(str(caught.exception), NOT_FOUND)

    def test_the_site_is_asked_by_name_at_the_checked_address(self) -> None:
        """The site has to prove its name, and hears nothing about the person."""
        sites = _Sites({"careers.example/jobs/42": _page(POSTING)})
        read_page(f"{LINK}?ref=7#apply", find=lambda _host: [PUBLIC], transport=sites)
        self.assertEqual(len(sites.asked), 1)
        request = sites.asked[0]
        self.assertEqual(request.url.host, PUBLIC)
        self.assertEqual(request.headers["host"], "careers.example")
        self.assertEqual(request.extensions["sni_hostname"], "careers.example")
        self.assertEqual(request.url.query, b"ref=7")
        self.assertEqual(
            set(request.headers), {"host", "accept", "accept-encoding", "connection", "user-agent"}
        )
        self.assertEqual(request.headers["user-agent"], "Mozilla/5.0 (compatible; CareerArchitect)")

    def test_a_name_that_changes_its_address_reaches_nothing_here(self) -> None:
        """The name is looked up once: what it means a moment later is not asked."""
        answers = [
            [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (address, 0))]
            for address in (PUBLIC, "127.0.0.1", "127.0.0.1")
        ]
        with (
            patch("src.utils.site_answers.socket.getaddrinfo", side_effect=answers) as looked_up,
            patch("socket.create_connection", side_effect=ConnectionRefusedError) as connected,
            self.assertRaises(UnreadablePageError) as caught,
        ):
            read_page("https://rebind.example/")
        self.assertEqual(str(caught.exception), NOT_REACHED)
        looked_up.assert_called_once()
        self.assertEqual([call.args[0] for call in connected.call_args_list], [(PUBLIC, 443)])

    def test_the_next_address_is_tried_when_one_does_not_answer(self) -> None:
        """Such as the IPv6 address of a site on a network without IPv6."""
        tried: list[str] = []

        def answer(request: httpx.Request) -> httpx.Response:
            tried.append(request.url.host)
            if len(tried) == 1:
                raise httpx.ConnectError("Network is unreachable")
            return _page(POSTING)

        page = read_page(
            LINK,
            find=lambda _host: ["2606:4700::1111", PUBLIC],
            transport=httpx.MockTransport(answer),
        )
        self.assertEqual(page.title, "Embedded Engineer")
        self.assertEqual(tried, ["2606:4700::1111", PUBLIC])

    def test_a_redirect_is_checked_before_it_is_followed(self) -> None:
        """A public page cannot send the app to a service of this computer."""

        def moved(to: str) -> httpx.Response:
            return httpx.Response(302, headers={"location": to, "set-cookie": "id=1"})

        sites = _Sites(
            {
                "short.example/a": moved("https://careers.example/new"),
                "careers.example/new": moved("/jobs/42"),
                "careers.example/jobs/42": _page(POSTING),
                "trap.example/": moved("http://127.0.0.1:8000/api/profile"),
                "inside.example/": moved("https://router.example/"),
                "login.example/jobs": moved("https://careers.example/new"),
                "careers.example/me": moved("https://careers.example/authwall?back=1"),
                "careers.example/you": moved("https://login.example/jobs"),
                "loop.example/": moved("https://loop.example/"),
                "broken.example/": moved("https://[::1"),
            }
        )

        def find(host: str) -> list[str]:
            return ["192.168.1.1" if host == "router.example" else PUBLIC]

        page = read_page("https://short.example/a", find=find, transport=sites)
        # The address stays the one that was typed.
        self.assertEqual((page.url, page.title), ("https://short.example/a", "Embedded Engineer"))
        self.assertTrue(all("cookie" not in request.headers for request in sites.asked))
        for link, problem in (
            ("https://trap.example/", NOT_PUBLIC),
            ("https://inside.example/", NOT_PUBLIC),
            ("https://careers.example/me", LOGIN),
            ("https://careers.example/you", LOGIN),
            ("https://broken.example/", SITE_FAILED),
        ):
            sites.asked.clear()
            with self.subTest(link=link), self.assertRaises(UnreadablePageError) as caught:
                read_page(link, find=find, transport=sites)
            self.assertEqual(str(caught.exception), problem)
            self.assertEqual(len(sites.asked), 1)
        # The address of a login that somebody typed is asked, as any other.
        self.assertTrue(read_page("https://login.example/jobs", find=find, transport=sites).text)
        sites.asked.clear()
        with self.assertRaises(UnreadablePageError) as caught:
            read_page("https://loop.example/", find=find, transport=sites)
        self.assertEqual(str(caught.exception), SITE_FAILED)
        self.assertEqual(len(sites.asked), MAX_REDIRECTS + 1)

    def test_a_real_connection(self) -> None:
        """The same with a server of this test, which stands for a public one."""
        heard: dict[str, str] = {}

        class Site(BaseHTTPRequestHandler):
            """Answers every request with the posting."""

            def do_GET(self) -> None:  # pylint: disable=invalid-name
                """Keeps what was asked."""
                heard.update({name.lower(): value for name, value in self.headers.items()})
                self.send_response(200)
                self.send_header("Content-Type", "text/plain")
                self.end_headers()
                self.wfile.write(POSTING.encode())

            def log_request(self, code: object = "-", size: object = "-") -> None:
                """Says nothing."""

        with HTTPServer(("127.0.0.1", 0), Site) as server:
            port = server.server_port
            thread = threading.Thread(target=server.handle_request)
            thread.start()
            with (
                patch.object(site_answers, "is_public_address", return_value=True),
                patch.object(site_answers, "_WEB_PORTS", {port}),
                # A proxy would look the name up again.
                patch.dict("os.environ", {"HTTP_PROXY": "http://127.0.0.1:9"}),
            ):
                page = read_page(
                    f"http://careers.example:{port}/", find=lambda _host: ["127.0.0.1"]
                )
            thread.join()
        self.assertEqual(page.text, POSTING.strip())
        self.assertEqual(heard["host"], f"careers.example:{port}")
        self.assertNotIn("referer", heard)


class TestWhatIsRead(unittest.TestCase):
    """The title and the text of a page, whole and in order."""

    def test_a_posting_without_what_surrounds_it(self) -> None:
        """No scripts, styles, drawings or menus, and a line where the page has one."""
        page = _read(
            _page(
                "<nav><a href='/'>All jobs</a></nav><style>p { color: red }</style>"
                "<svg><title>Logo</title></svg><h1>Embedded\n  Engineer</h1>"
                "<ul><li>Rust &amp; C++</li><li>Tests</li></ul>"
                "<table><tr><td>Start</td><td>March</td></tr></table>"
                f"<script>track('me')</script><p>{POSTING}</p><footer>Cookies</footer>",
                title=" Embedded\n Engineer | Acme ",
            )
        )
        self.assertEqual(page.title, "Embedded Engineer | Acme")
        self.assertEqual(
            page.text.split("\n\n"),
            ["Embedded Engineer", "- Rust & C++", "- Tests", "Start March", POSTING.strip()],
        )
        self.assertFalse(page.is_cut)
        self.assertEqual(page.url, LINK)

    def test_the_whole_posting_counts_and_a_cut_is_said(self) -> None:
        """A long posting is read to its end, and a longer page says that it goes on."""
        long = _read(_page(f"<p>{'word ' * 3_000}</p><p>The last line.</p>"))
        self.assertTrue(long.text.endswith("The last line."))
        self.assertFalse(long.is_cut)
        longer = _read(_page("word " * 5_000))
        self.assertEqual(len(longer.text), MAX_PAGE_CHARS - 1)
        self.assertTrue(longer.is_cut)

    def test_texts_in_other_character_sets(self) -> None:
        """What the site names, what the page names, and what neither names."""
        words = "Développeur embarqué – 2 000 €"
        meta = '<meta http-equiv="Content-Type" content="text/html; charset=windows-1252">'
        for kind, content in (
            ("text/html; charset=iso-8859-1", words.encode("cp1252")),
            ("text/html", meta.encode() + words.encode("cp1252")),
            ("text/html; charset=no-such-set", words.encode()),
            ("text/html", words.encode()),
            ("text/plain", words.encode("cp1252")),
            ("text/markdown; charset=utf-8", words.encode()),
            ("", words.encode()),
        ):
            with self.subTest(kind=kind):
                answer = httpx.Response(200, headers={"content-type": kind}, content=content)
                self.assertEqual(_read(answer).text.split(), words.split())

    def test_characters_that_the_database_cannot_store_are_left_out(self) -> None:
        """A page cannot make a text that is refused when it is saved."""
        page = _read(_page("Ru\u200bst\x07 and\ufeff C++", title="Jo\x08b"))
        self.assertEqual((page.title, page.text), ("Job", "Rust and C++"))
        self.assertLessEqual(len(_read(_page("Rust", title="Job " * 100)).title), 200)

    def test_a_pdf(self) -> None:
        """Its text is read, also when the site does not say what it is."""
        done = subprocess.CompletedProcess(args=[], returncode=0, stdout=b"A brochure", stderr=b"")
        with patch("src.utils.attached_files.run_tool", return_value=done):
            for kind in ("application/pdf", "application/octet-stream"):
                answer = httpx.Response(200, headers={"content-type": kind}, content=b"%PDF-1.7")
                self.assertEqual(_read(answer), ReadPage(LINK, "", "A brochure"))


class TestListsOfJobs(unittest.TestCase):
    """A list is read with its next parts, one after the other."""

    @staticmethod
    def _part(*numbers: int, following: int | None = None, about: str = "") -> httpx.Response:
        jobs = "".join(
            f"<li><a href='/jobs/{n}'>Embedded Engineer {n}</a> <p>Lyon {n}</p></li>"
            for n in numbers
        )
        more = f"<a rel='next' href='/list/{following}'>Next</a>" if following else ""
        return _page(f"<ul>{jobs}</ul>{more}{about}", title="Jobs")

    def _read_list(self, *parts: httpx.Response | Exception) -> tuple[ReadPage, int]:
        """The list that starts with the first part, and how many parts were asked for."""
        sites = _Sites({f"careers.example/list/{n}": part for n, part in enumerate(parts, 1)})
        page = read_page(
            "https://careers.example/list/1", find=lambda _host: [PUBLIC], transport=sites
        )
        return page, len(sites.asked)

    def test_every_part_of_a_list(self) -> None:
        """With what else the page says after the jobs, and each job once."""
        page, asked = self._read_list(
            self._part(1, 2, 3, following=2, about=f"<h2>7 jobs</h2><p>{POSTING}</p>"),
            self._part(3, 4, 5, following=3),
            self._part(6, 7, 8),
        )
        self.assertEqual(asked, 3)
        assert page.jobs is not None
        self.assertEqual([job.url[-1] for job in page.jobs.listed], list("12345678"))
        self.assertTrue(page.jobs.is_whole)
        lines = page.text.splitlines()
        self.assertEqual(lines[0], "- Embedded Engineer 1 | Lyon 1")
        self.assertEqual(lines[-1], POSTING.strip())
        self.assertEqual((page.url, page.is_cut), ("https://careers.example/list/1", False))

    def test_the_last_part_of_a_list_can_have_one_job(self) -> None:
        """It is known by its address, although one job alone is no list."""
        page, _ = self._read_list(self._part(1, 2, 3, following=2), self._part(4))
        assert page.jobs is not None
        self.assertEqual((len(page.jobs.listed), page.jobs.is_whole), (4, True))

    def test_a_list_that_names_all_its_parts(self) -> None:
        """Each of them is read, and one without jobs does not end the list."""
        about = "<div data-more='/more' data-page='0' data-groups-pages='4'></div>"
        groups = iter([self._part(4), _page("<p></p>"), self._part(5)])
        sites = _Sites(
            {
                "careers.example/list": self._part(1, 2, 3, about=about),
                "careers.example/more": lambda: next(groups),
            }
        )
        page = read_page(
            "https://careers.example/list", find=lambda _host: [PUBLIC], transport=sites
        )
        asked = [request.url.query for request in sites.asked[1:]]
        self.assertEqual(asked, [b"page=1", b"page=2", b"page=3"])
        assert page.jobs is not None
        self.assertEqual((len(page.jobs.listed), page.jobs.is_whole), (5, True))

    def test_a_list_that_only_a_browser_shows_whole(self) -> None:
        """The app does not say that it has read all of it."""
        first = self._part(1, 2, 3, about="<button>Load more</button>")
        page, asked = self._read_list(first)
        assert page.jobs is not None
        self.assertEqual((asked, page.jobs.is_whole, page.jobs.total), (1, False, 0))

    def test_a_part_that_cannot_be_read_ends_the_list(self) -> None:
        """What was read until then is used, and it is said that there is more."""
        for problem in (
            httpx.Response(429),
            httpx.ConnectError("gone"),
            httpx.RemoteProtocolError("nonsense"),
            _page("<p>Nothing here.</p>"),
        ):
            with self.subTest(problem=problem):
                page, _ = self._read_list(self._part(1, 2, 3, following=2), problem)
                assert page.jobs is not None
                self.assertEqual(len(page.jobs.listed), 3)
                is_end = isinstance(problem, httpx.Response) and problem.is_success
                self.assertEqual((page.jobs.is_whole, page.jobs.total), (is_end, 0))

    def test_a_list_that_goes_round_in_circles(self) -> None:
        """One part without a new job can be a mistake of the site; after two, it ends."""
        page, asked = self._read_list(
            self._part(1, 2, 3, following=2),
            self._part(1, 2, 3, following=3),
            self._part(4, 5, 6, following=4),
            self._part(4, 5, 6, following=5),
            self._part(4, 5, 6, following=6),
        )
        assert page.jobs is not None
        self.assertEqual((asked, len(page.jobs.listed), page.jobs.is_whole), (5, 6, True))
        page, asked = self._read_list(
            self._part(1, 2, 3, following=2), self._part(4, 5, 6, following=2)
        )
        self.assertEqual(asked, 2)

    def test_a_list_that_is_too_long(self) -> None:
        """No more parts than fit are asked for, and the text ends with a whole job."""
        parts = [
            self._part(*range(n * 200, n * 200 + 200), following=n + 2, about="<h2>9,000 jobs</h2>")
            for n in range(5)
        ]
        page, asked = self._read_list(*parts)
        assert page.jobs is not None
        self.assertLess(asked, 5)
        self.assertLessEqual(len(page.text), MAX_PAGE_CHARS)
        last = len(page.jobs.listed) - 1
        self.assertTrue(page.text.endswith(f"- Embedded Engineer {last} | Lyon {last}"))
        self.assertEqual((page.jobs.total, page.jobs.is_whole, page.is_cut), (9_000, False, False))

    def test_a_list_that_takes_too_long_or_has_too_many_parts(self) -> None:
        """The first parts are used."""
        parts = [self._part(n * 3, n * 3 + 1, n * 3 + 2, following=n + 2) for n in range(5)]
        with patch.object(page_reader, "FOR_A_MODEL", ListLimits(parts=2)):
            page, asked = self._read_list(*parts)
        self.assertEqual(asked, 3)
        with patch.object(page_reader, "FOR_A_MODEL", ListLimits(seconds=-1.0)):
            page, asked = self._read_list(*parts)
        self.assertEqual(asked, 1)
        assert page.jobs is not None
        self.assertEqual((len(page.jobs.listed), page.jobs.is_whole), (3, False))

    def test_reading_a_list_can_be_stopped(self) -> None:
        """Before its next part is asked for."""
        stop = threading.Event()
        first = self._part(1, 2, 3, following=2)

        def answer(_request: httpx.Request) -> httpx.Response:
            stop.set()
            return first

        with stoppable_run(stop), self.assertRaises(RunStoppedError):
            read_page(
                "https://careers.example/list/1",
                find=lambda _host: [PUBLIC],
                transport=httpx.MockTransport(answer),
            )

    def test_a_next_part_inside_this_network(self) -> None:
        """Its address is checked like that of a link."""
        sites = _Sites(
            {
                "careers.example/list/1": self._part(1, 2, 3, following=2),
                "careers.example/list/2": httpx.Response(
                    302, headers={"location": "http://127.0.0.1:8000/api/profile"}
                ),
            }
        )
        page = read_page(
            "https://careers.example/list/1", find=lambda _host: [PUBLIC], transport=sites
        )
        assert page.jobs is not None
        self.assertEqual((len(sites.asked), page.jobs.is_whole), (2, False))


class TestLinkedIn(unittest.TestCase):
    """A job that is shown next to a list has a page of its own."""

    def _read(self, link: str) -> tuple[str, ReadPage]:
        """Which address was asked for, and what was read."""
        asked: list[str] = []

        def answer(request: httpx.Request) -> httpx.Response:
            asked.append(f"https://{request.headers['host']}{request.url.raw_path.decode()}")
            return _page(POSTING)

        page = read_page(
            link, find=lambda _host: [PUBLIC], transport=httpx.MockTransport(answer)
        )
        return asked[0], page

    def test_the_page_of_the_job_is_read(self) -> None:
        """What the address says about the way to it is not sent, and the page read is said."""
        own = "https://www.linkedin.com/jobs/view/42/"
        for link, read_at in (
            ("https://www.linkedin.com/jobs/search/?keywords=a&currentJobId=42&start=2", own),
            ("https://www.linkedin.com/jobs/collections/recommended/?currentJobId=42", own),
            ("https://www.linkedin.com/comm/jobs/view/42/?trackingId=abc", own),
            ("https://fr.linkedin.com/jobs/view/engineer-at-acme-42?refId=abc", own),
            ("https://www.linkedin.com/jobs/view/42?refId=abc&trackingId=abc", ""),
        ):
            with self.subTest(link=link):
                asked, page = self._read(link)
                self.assertEqual((asked, page.url, page.read_at), (own, link, read_at))

    def test_any_other_address_stays_as_it_is(self) -> None:
        """A search without a selected job, another part of the site, and another site."""
        for link in (
            "https://www.linkedin.com/jobs/search/?keywords=a",
            "https://www.linkedin.com/jobs/search/?myCurrentJobId=42",
            "https://www.linkedin.com/company/acme/?currentJobId=42",
            "https://linkedin.com.example/jobs/search/?currentJobId=42",
            "https://notlinkedin.com/jobs/view/42?refId=abc",
        ):
            with self.subTest(link=link):
                asked, page = self._read(link)
                self.assertEqual((asked, page.read_at), (link, ""))


class TestWhatIsSaid(unittest.TestCase):
    """A page that cannot be read says why, and what to do instead."""

    def _problem(self, answer: httpx.Response | Exception) -> str:
        with self.assertRaises(UnreadablePageError) as caught:
            _read(answer)
        return str(caught.exception)

    def test_each_answer_of_a_site(self) -> None:
        """What the site answered is said in words, without its number."""
        for status, problem in (
            (401, LOGIN), (403, BROWSER_ONLY), (429, TOO_OFTEN), (999, BROWSER_ONLY),
            (404, GONE), (410, GONE), (500, SITE_FAILED), (503, SITE_FAILED), (304, SITE_FAILED),
        ):  # fmt: skip
            with self.subTest(status=status):
                self.assertEqual(self._problem(httpx.Response(status, text=POSTING)), problem)

    def test_a_login_page(self) -> None:
        """One that answers as if all were well; a posting next to a login form is read."""
        form = "<form>Password <input type='password'></form><script></script>"
        self.assertEqual(self._problem(_page(f"<h1>Sign in</h1>{form}")), LOGIN)
        self.assertIn("flight software", _read(_page(f"<p>{POSTING * 3}</p>{form}")).text)

    def test_a_page_that_is_empty_without_a_browser(self) -> None:
        """No text, or next to none on a page that is built by scripts."""
        script = "<noscript>You need JavaScript.</noscript><script src='/app.js'></script>"
        self.assertEqual(self._problem(_page("<div id='root'></div>")), NO_TEXT)
        self.assertEqual(self._problem(_page(f"<p>Loading</p>{script}")), BROWSER_ONLY)
        self.assertEqual(self._problem(httpx.Response(204)), NO_TEXT)
        # A short page without scripts says all it has to say.
        self.assertEqual(_read(_page("<p>We hire.</p>")).text, "We hire.")

    def test_what_is_no_page(self) -> None:
        """Pictures, archives, and files that do not say what they are."""
        for kind, content in (
            ("image/png", b"\x89PNG"), ("application/zip", b"PK"), ("video/mp4", b""),
            ("application/octet-stream", b"MZ"), ("", b"\x00\x01"), ("text/html", b"\x00\x01"),
        ):  # fmt: skip
            with self.subTest(kind=kind):
                answer = httpx.Response(200, headers={"content-type": kind}, content=content)
                self.assertEqual(self._problem(answer), NO_PAGE)

    def test_a_pdf_without_text(self) -> None:
        """The reason of the program is not shown, because it is about this computer."""
        answer = httpx.Response(200, headers={"content-type": "application/pdf"}, content=b"no")
        self.assertEqual(self._problem(answer), NO_PDF_TEXT)

    def test_a_page_that_is_too_large_or_too_slow(self) -> None:
        """The limits also hold for a page that never ends."""

        def endless() -> Iterator[bytes]:
            while True:
                yield b"x" * 1_000_000

        self.assertEqual(
            self._problem(httpx.Response(200, headers=HTML, content=endless())), TOO_LARGE
        )
        with patch("src.utils.site_answers.time.monotonic", side_effect=[0.0, 1.0, 26.0]):
            self.assertEqual(self._problem(_page(POSTING)), TOO_SLOW)
        with patch("src.utils.site_answers.time.monotonic", side_effect=[0.0, 26.0]):
            self.assertEqual(self._problem(_page(POSTING)), TOO_SLOW)

    def test_a_connection_that_fails(self) -> None:
        """Nothing about the network is told, which nobody could use."""
        for failure, problem in (
            (httpx.ConnectError("[SSL: CERTIFICATE_VERIFY_FAILED]"), NOT_REACHED),
            (httpx.ReadError("Connection reset"), NOT_REACHED),
            (httpx.ConnectTimeout("late"), TOO_SLOW),
            (httpx.ReadTimeout("late"), TOO_SLOW),
            (httpx.RemoteProtocolError("nonsense"), SITE_FAILED),
        ):
            with self.subTest(failure=failure):
                self.assertEqual(self._problem(failure), problem)

    def test_reading_ends_when_nobody_waits_for_it(self) -> None:
        """Before the site is asked, and in the middle of its answer."""
        stop = threading.Event()

        def stopped_halfway() -> Iterator[bytes]:
            yield POSTING.encode()
            stop.set()
            yield POSTING.encode()

        with stoppable_run(stop), self.assertRaises(RunStoppedError):
            _read(httpx.Response(200, headers=HTML, content=stopped_halfway()))
        sites = _Sites({})
        with stoppable_run(stop), self.assertRaises(RunStoppedError):
            read_page(LINK, find=lambda _host: [PUBLIC], transport=sites)
        self.assertEqual(sites.asked, [])


if __name__ == "__main__":
    unittest.main()
