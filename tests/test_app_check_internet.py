"""`npm run check:app` says that it reaches nothing real: this is what keeps it true."""

import subprocess
import sys
import unittest

import httpx
import httpx2

from src.utils.page_reader import read_page
from src.utils.site_answers import UnreadablePageError
from tests import app_check_internet
from tests.app_check_internet import Internet

SITE = "site.invalid"
LOOKED_UP, ADDRESS = "looked-up.invalid", "3ffe::1"


class TestInventedInternet(unittest.TestCase):
    """The service of the check talks to invented sites, and to nothing else."""

    def setUp(self) -> None:
        app_check_internet.strays.clear()
        self.addCleanup(app_check_internet.strays.clear)
        self.internet = Internet(
            {
                SITE: lambda request: httpx.Response(201, json={"said": request.content.decode()}),
                LOOKED_UP: lambda request: httpx.Response(200, text=f"Page {request.url.path}"),
            },
            addresses={LOOKED_UP: ADDRESS},
        )

    def test_both_libraries_end_at_the_invented_sites(self) -> None:
        """Google's client uses `httpx2`: the check once asked the real Google through it."""
        for library in (httpx, httpx2):
            with (
                self.subTest(library.__name__),
                self.internet.is_the_only_one(),
                library.Client() as client,
            ):
                answer = client.post(f"https://{SITE}/a", content="hello")
                self.assertEqual((answer.status_code, answer.json()), (201, {"said": "hello"}))
                with self.assertRaises(library.ConnectError):
                    client.get("https://other.invalid/page")
                self.assertEqual(app_check_internet.strays, ["https://other.invalid/page"])
                app_check_internet.strays.clear()

    def test_without_a_connection_no_site_answers(self) -> None:
        """Each library raises the error that the app has to know."""
        self.internet.is_offline = True
        with self.internet.is_the_only_one():
            for library in (httpx, httpx2):
                with self.subTest(library.__name__), self.assertRaises(library.ConnectError):
                    library.get(f"https://{SITE}/a")
        self.assertEqual(app_check_internet.strays, [])

    def test_a_site_that_is_looked_up_answers_at_its_address(self) -> None:
        """The page of a link is read as from a real site, and only from the invented one."""
        with self.internet.is_the_only_one():
            self.assertEqual(read_page(f"https://{LOOKED_UP}/a").text, "Page /a")
            self.assertEqual(app_check_internet.strays, [])
            # The other invented site has no address, so the app would have to ask a real one.
            for name in (SITE, "other.invalid"):
                with self.subTest(name), self.assertRaises(UnreadablePageError):
                    read_page(f"https://{name}/a")
                self.assertEqual(app_check_internet.strays, [name])
                app_check_internet.strays.clear()
            self.internet.is_offline = True
            with self.assertRaises(UnreadablePageError):
                read_page(f"https://{LOOKED_UP}/a")
        self.assertEqual(app_check_internet.strays, [])

    def test_a_site_that_is_looked_up_answers_nowhere_else(self) -> None:
        """A connection by name would look it up again, and could end at another computer."""
        named = {"Host": LOOKED_UP}
        for address, headers, extensions in (
            (f"https://{LOOKED_UP}/a", named, {"sni_hostname": LOOKED_UP}),
            (f"https://[{ADDRESS}]/a", {}, {"sni_hostname": LOOKED_UP}),
            (f"https://[{ADDRESS}]/a", named, {}),
            (f"https://[{ADDRESS}]/a", named, {"sni_hostname": SITE}),
            ("https://[3ffe::2]/a", named, {"sni_hostname": LOOKED_UP}),
        ):
            with (
                self.subTest(address, headers=headers, extensions=extensions),
                self.internet.is_the_only_one(),
                httpx.Client() as client,
            ):
                with self.assertRaises(httpx.ConnectError):
                    client.get(address, headers=headers, extensions=extensions)
                self.assertEqual(app_check_internet.strays, [address])
                app_check_internet.strays.clear()

    def test_nothing_else_gets_past_the_door(self) -> None:
        """In a process of its own, because the door cannot be opened again."""
        program = """
import socket, urllib.error, urllib.request
from tests.app_check_internet import close_the_door, strays
close_the_door()
listener = socket.create_server(("127.0.0.1", 0))
socket.create_connection(listener.getsockname()).close()
for ask in (
    lambda: urllib.request.urlopen("http://other.invalid/"),
    lambda: socket.create_connection(("192.0.2.1", 80), timeout=1),
    lambda: socket.socket().connect(("192.0.2.1", 80)),
):
    try:
        ask()
    except OSError as error:
        assert "name resolution" in str(error), error
    else:
        raise SystemExit("It got out.")
print(strays)
"""
        done = subprocess.run(
            [sys.executable, "-c", program], capture_output=True, text=True, timeout=60, check=False
        )
        self.assertEqual(done.stderr, "")
        self.assertEqual(done.stdout.strip(), "['other.invalid', '192.0.2.1', '192.0.2.1']")


if __name__ == "__main__":
    unittest.main()
