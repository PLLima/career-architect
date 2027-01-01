"""Stopping the service, or one run, at any moment: saves are finished, the rest ends."""

from __future__ import annotations

import os
import signal
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from unittest.mock import MagicMock, patch

import httpx
import uvicorn
from fastapi import FastAPI
from fastapi.routing import APIRoute

from src import desktop_backend
from src.agents.base import GeminiAgent, OllamaAgent
from src.api.app import create_app
from src.api.safe_to_stop import SafeToStopMiddleware, is_save
from src.api.sse import EventStreamResponse, stream_with_keepalive
from src.config import Config
from src.utils.running_work import (
    RunningWork,
    RunStoppedError,
    ServiceLeavingError,
    raise_if_stopped,
    stop_of_this_run,
    stoppable_run,
)
from tests.shared_fixtures import LocalClient

ROOT = Path(__file__).resolve().parent.parent

# Every endpoint that does more than read. A new one must be added to one of the two lists:
# can stopping in the middle of it leave something half done?
SAVES = {
    ("POST", "/api/artifacts/export-local"),
    ("POST", "/api/documents/save"),
    ("PUT", "/api/profile/core"),
    ("POST", "/api/profile/sections/{section}"),
    ("PUT", "/api/profile/sections/{section}/{item_id}"),
    ("DELETE", "/api/profile/sections/{section}/{item_id}"),
    ("POST", "/api/profile/documents/save-local"),
    ("DELETE", "/api/profile/documents/{collection}/{doc_id}"),
    ("POST", "/api/profile/deploy-portfolio"),
    ("POST", "/api/media/save-local"),
    ("POST", "/api/media/profile-photo"),
    ("POST", "/api/media/signature"),
    ("POST", "/api/media/sync"),
    ("DELETE", "/api/media/assets/{filename}"),
    ("POST", "/api/intake/commit"),
    ("PATCH", "/api/github/repos/{owner}/{repo}"),
    ("PUT", "/api/github/profile-readme"),
    ("POST", "/api/applications"),
    ("PUT", "/api/applications/{application_id}"),
    ("PUT", "/api/applications/{application_id}/posting"),
    ("POST", "/api/applications/{application_id}/status"),
    ("DELETE", "/api/applications/{application_id}/status"),
    ("PUT", "/api/applications/{application_id}/stages"),
    ("PUT", "/api/applications/{application_id}/english"),
    ("DELETE", "/api/applications/{application_id}"),
    ("POST", "/api/companies/look-up-again"),
    ("PUT", "/api/digest/settings"),
    ("PUT", "/api/digest/routine"),
    ("PUT", "/api/digest/sources"),
    ("DELETE", "/api/digest/sources/{key}"),
    ("POST", "/api/digest/copied-page"),
    ("PUT", "/api/digest/jobs/{job_id}/decision"),
    ("POST", "/api/digest/jobs/{job_id}/application"),
}
CAN_END_ANYWHERE = {
    ("POST", "/api/strategy/resolve"),
    ("POST", "/api/pipeline/clarify"),
    ("POST", "/api/pipeline/starting-resumes"),
    ("POST", "/api/pipeline/blueprint"),
    ("POST", "/api/pipeline/latex"),
    ("POST", "/api/pipeline/latex/stream"),
    ("POST", "/api/pipeline/stream"),
    ("POST", "/api/latex/compile"),
    ("POST", "/api/latex/fix"),
    ("POST", "/api/jd/extract-image"),
    ("POST", "/api/jd/extract-file"),
    ("POST", "/api/profile/sections/{section}/similar"),
    ("POST", "/api/intake/draft"),
    ("POST", "/api/links/read"),
    ("POST", "/api/github/repos/{owner}/{repo}/suggestions"),
    ("POST", "/api/linkedin/texts"),
    ("POST", "/api/linkedin/posts"),
    ("POST", "/api/applications/{application_id}/suggestions"),
    ("POST", "/api/applications/{application_id}/match"),
    ("POST", "/api/digest/look"),
    ("POST", "/api/digest/sources"),
    ("POST", "/api/digest/sources/check"),
    ("POST", "/api/digest/sources/{key}/check"),
    ("POST", "/api/digest/jobs/{job_id}/text"),
}


def _wait_until(condition: Any, seconds: float = 30.0) -> None:
    deadline = time.monotonic() + seconds
    while not condition():
        if time.monotonic() > deadline:
            raise TimeoutError("The condition never became true.")
        time.sleep(0.01)


class EndpointKindTest(unittest.TestCase):
    """What the service finishes before it stops, and what it leaves."""

    def test_every_endpoint_that_changes_something_is_finished_first(self) -> None:
        """A new endpoint fails here until someone decides what stopping in it means."""
        found: dict[bool, set[tuple[str, str]]] = {True: set(), False: set()}
        for route in create_app(MagicMock()).routes:
            if isinstance(route, APIRoute):
                for method in (route.methods or set()) - {"GET"}:
                    found[is_save(method, route.path)].add((method, route.path))
        self.assertEqual(found[True], SAVES)
        self.assertEqual(found[False], CAN_END_ANYWHERE)

    def test_reading_never_holds_the_service_open(self) -> None:
        """A page that reloads its lists does not delay closing the app."""
        self.assertFalse(is_save("GET", "/api/documents/save"))
        self.assertTrue(is_save("POST", "/api/something/new"))

    def test_a_save_that_arrives_too_late_is_refused_in_plain_words(self) -> None:
        """Nothing new starts while the service leaves; reading still works."""
        work = RunningWork()
        api = FastAPI()
        api.add_middleware(SafeToStopMiddleware, work=work)

        @api.api_route("/api/thing", methods=["GET", "PUT"])
        def thing() -> int:
            return work.saves

        client = LocalClient(api)
        self.assertEqual((client.get("/api/thing").json(), client.put("/api/thing").json()), (0, 1))
        self.assertEqual(work.saves, 0)
        work.leave()
        refused = client.put("/api/thing")
        self.assertEqual(refused.status_code, 503)
        self.assertIn("was not saved", refused.json()["detail"])
        self.assertEqual(client.get("/api/thing").status_code, 200)
        with self.assertRaises(ServiceLeavingError), work.saving():
            self.fail("A save started while the service was leaving.")


class StopRunTest(unittest.TestCase):
    """A run nobody waits for asks no model for another answer."""

    def test_a_closed_stream_ends_the_run_before_its_next_step(self) -> None:
        """Stop, or a closed page: the step under way ends, and the next never starts."""
        steps: list[str] = []
        first_step = threading.Event()
        ended = threading.Event()

        def run() -> Iterator[str]:
            try:
                yield "data: started\n\n"
                first_step.wait(30)
                steps.append("first answer")
                try:
                    raise_if_stopped()
                except Exception:  # noqa: BLE001  # pylint: disable=broad-exception-caught
                    steps.append("tried again")  # what a fallback would do
                steps.append("second answer")
                yield "data: more\n\n"
            finally:
                ended.set()

        events = stream_with_keepalive(run(), heartbeat_seconds=0.01)
        self.assertEqual(next(events), "data: started\n\n")
        self.assertEqual(next(events), ": keepalive\n\n")
        events.close()
        first_step.set()
        self.assertTrue(ended.wait(30))
        self.assertEqual(steps, ["first answer"])

    def test_what_a_run_holds_is_free_before_it_is_over(self) -> None:
        """Somebody who hears that a run ended can start the next one at once."""
        free = threading.Event()

        def run() -> Iterator[str]:
            try:
                yield "data: started\n\n"
            finally:
                free.wait(0.05)
                free.set()

        self.assertEqual(list(stream_with_keepalive(run())), ["data: started\n\n"])
        self.assertTrue(free.is_set())

        def broken() -> Iterator[str]:
            yield "data: started\n\n"
            raise RuntimeError("secret detail")

        *_, last = stream_with_keepalive(broken())
        self.assertIn("event: error", last)

    def test_the_threads_of_a_run_can_know_what_ends_it(self) -> None:
        """A thread that a run starts does not know the run by itself."""
        self.assertIsNone(stop_of_this_run())
        stop = threading.Event()
        with stoppable_run(stop):
            self.assertIs(stop_of_this_run(), stop)

    def test_no_model_is_asked_once_a_run_is_stopped(self) -> None:
        """The check sits at the only places that talk to a model."""
        stop = threading.Event()
        stop.set()
        with (
            patch("src.agents.base.genai.Client") as gemini,
            patch("src.agents.base.ollama.Client") as ollama,
            stoppable_run(stop),
        ):
            cloud = GeminiAgent(api_key="key")
            for ask in (cloud.generate, cloud.generate_with_search, OllamaAgent().generate):
                with self.assertRaises(RunStoppedError):
                    ask("prompt", "model")
        gemini.return_value.models.generate_content.assert_not_called()
        ollama.return_value.generate.assert_not_called()
        # An answer that never comes is given up, instead of waiting forever.
        options = gemini.call_args.kwargs["http_options"]
        self.assertEqual(options.timeout, Config.GEMINI_TIMEOUT_MS)
        raise_if_stopped()

    def test_leaving_ends_every_run(self) -> None:
        """Runs that are not streamed have no stop of their own."""
        work = RunningWork()
        with patch("src.utils.running_work.WORK", work):
            raise_if_stopped()
            work.leave()
            with self.assertRaises(RunStoppedError):
                raise_if_stopped()


class LeavingTest(unittest.TestCase):
    """The server that finishes its saves."""

    def _server(self, api: Any) -> tuple[desktop_backend.BackendServer, threading.Thread, str]:
        server = desktop_backend.BackendServer(
            uvicorn.Config(api, host="127.0.0.1", port=0, log_level="critical")
        )
        thread = threading.Thread(target=server.run)
        thread.start()
        _wait_until(lambda: server.started)
        port = server.servers[0].sockets[0].getsockname()[1]
        return server, thread, f"http://127.0.0.1:{port}"

    def _leave_during_a_save(self, *, limit: float) -> tuple[list[int], int]:
        """Ask the server to stop while it saves; the save ends 0.3 s later."""
        work = RunningWork()
        started = threading.Event()
        finish = threading.Event()
        api = FastAPI()
        api.add_middleware(SafeToStopMiddleware, work=work)

        @api.post("/api/save")
        def save() -> None:
            started.set()
            finish.wait(30)

        answers: list[int] = []
        saves_when_leaving: list[int] = []
        with (
            patch.object(desktop_backend, "WORK", work),
            patch.object(desktop_backend, "SAVE_LIMIT_SECONDS", limit),
            patch.object(desktop_backend, "end_running_tools") as end_tools,
            patch.object(
                desktop_backend,
                "_end_process",
                side_effect=lambda: saves_when_leaving.append(work.saves),
            ),
        ):
            server, thread, url = self._server(api)

            def ask() -> None:
                answers.append(httpx.post(f"{url}/api/save", timeout=30).status_code)

            page = threading.Thread(target=ask)
            page.start()
            self.assertTrue(started.wait(30))
            server.should_exit = True
            _wait_until(lambda: work.leaving)
            timer = threading.Timer(0.3, finish.set)
            timer.start()
            thread.join(30)
            page.join(30)
            end_tools.assert_called_once_with()
        return answers, saves_when_leaving[0]

    def test_it_leaves_only_after_the_last_save(self) -> None:
        """The page even gets its answer."""
        self.assertEqual(self._leave_during_a_save(limit=30), ([200], 0))

    def test_a_save_that_never_ends_does_not_hold_the_app_forever(self) -> None:
        """After the limit it leaves; what was not stored is reported as such next time."""
        _, saves = self._leave_during_a_save(limit=0.05)
        self.assertEqual(saves, 1)

    def test_it_frees_the_output_and_ends_the_process(self) -> None:
        """Threads that still wait for a model must not hold the process open."""
        with (
            patch.object(desktop_backend.os, "_exit") as leave,
            patch.object(desktop_backend.sys, "stdout", None),
        ):
            desktop_backend._end_process()  # pylint: disable=protected-access
        leave.assert_called_once_with(0)


class RealProcessTest(unittest.TestCase):
    """The real program, asked to stop in the middle of a save."""

    SCRIPT = """
import sys, time
from pathlib import Path
from fastapi import FastAPI
from src import desktop_backend
from src.api.safe_to_stop import SafeToStopMiddleware
folder = Path(sys.argv[1])
api = FastAPI()
api.add_middleware(SafeToStopMiddleware)
@api.post("/api/save")
def save():
    (folder / "started").touch()
    time.sleep(1)
    (folder / "saved").touch()
desktop_backend.serve(api, port=0)
"""

    def _stop_during_a_save(self, *, held_by_app: bool) -> tuple[int, bool]:
        """Return the exit code, and whether the save was finished."""
        with tempfile.TemporaryDirectory() as tmp:
            env = {**os.environ, "PYTHONPATH": str(ROOT), "PYTHONUNBUFFERED": "1"}
            env[desktop_backend.STOP_WITH_APP_ENV] = "1" if held_by_app else ""
            with subprocess.Popen(
                [sys.executable, "-c", self.SCRIPT, tmp],
                stdin=subprocess.PIPE,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                env=env,
                text=True,
            ) as process:
                assert process.stderr is not None and process.stdin is not None
                url = ""
                for line in process.stderr:
                    if "running on" in line:
                        url = line.split("running on ")[1].split()[0]
                        break
                page = threading.Thread(target=httpx.post, args=(f"{url}/api/save",))
                page.start()
                _wait_until(Path(tmp, "started").exists)
                if held_by_app:
                    # What the system does when the app is killed: its end of the pipe closes.
                    process.stdin.close()
                else:
                    process.send_signal(signal.SIGTERM)
                code = process.wait(timeout=30)
                page.join(30)
                return code, Path(tmp, "saved").exists()

    def test_a_killed_app_takes_the_service_with_it_after_the_save(self) -> None:
        """Nothing is left running, and nothing half saved."""
        self.assertEqual(self._stop_during_a_save(held_by_app=True), (0, True))

    @unittest.skipIf(os.name == "nt", "Windows ends a process without asking it")
    def test_a_system_that_shuts_down_lets_the_save_finish(self) -> None:
        """SIGTERM, as sent at logout, shutdown and by `kill`."""
        self.assertEqual(self._stop_during_a_save(held_by_app=False), (0, True))


class EventStreamTest(unittest.TestCase):
    """The response that carries a run's events."""

    def test_it_streams_events_and_accepts_a_plain_iterator(self) -> None:
        """Tests and small runs hand over iterators that cannot be closed."""
        api = FastAPI()

        @api.get("/events")
        def events() -> EventStreamResponse:
            return EventStreamResponse(iter(["data: 1\n\n"]))

        response = LocalClient(api).get("/events")
        self.assertEqual(response.text, "data: 1\n\n")
        self.assertTrue(response.headers["content-type"].startswith("text/event-stream"))


if __name__ == "__main__":
    unittest.main()
