"""Copies of stored files saved into a folder the user picked."""

import os
import stat
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException

from src.api import local_downloads
from src.api.local_downloads import (
    local_save_errors,
    safe_filename,
    save_files_to_folder,
    validated_folder,
)


class TestLocalDownloads(unittest.TestCase):
    """Folder checks, safe names and never replacing a file."""

    def test_only_an_existing_writable_absolute_folder_is_accepted(self) -> None:
        """Relative, missing, file or malformed destinations are refused."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            folder = Path(tmp_dir)
            self.assertEqual(validated_folder(f"  {tmp_dir}  "), folder.resolve())
            a_file = folder / "note.txt"
            a_file.write_text("x", encoding="utf-8")
            for bad in ("", "   ", "relative/folder", f"{tmp_dir}\nother", str(a_file),
                        str(folder / "missing")):
                with self.assertRaises(ValueError, msg=bad):
                    validated_folder(bad)

    @unittest.skipIf(
        sys.platform == "win32" or os.geteuid() == 0, "permission bits are not enforced"
    )
    def test_a_read_only_folder_is_refused(self) -> None:
        """A folder without write permission is refused before writing."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            locked = Path(tmp_dir) / "locked"
            locked.mkdir()
            locked.chmod(stat.S_IRUSR | stat.S_IXUSR)
            try:
                with self.assertRaisesRegex(ValueError, "cannot be written"):
                    validated_folder(str(locked))
            finally:
                locked.chmod(stat.S_IRWXU)

    def test_names_become_plain_file_names_every_system_accepts(self) -> None:
        """Folders, reserved names and forbidden characters are removed."""
        self.assertEqual(safe_filename("../../etc/passwd"), "passwd")
        self.assertEqual(safe_filename("..\\..\\boot.ini"), "boot.ini")
        self.assertEqual(safe_filename('a<b>c:d"e|f?g*.pdf'), "a_b_c_d_e_f_g_.pdf")
        self.assertEqual(safe_filename("tab\tname.pdf"), "tab_name.pdf")
        self.assertEqual(safe_filename("CON.pdf"), "file_CON.pdf")
        self.assertEqual(safe_filename("lpt1"), "file_lpt1")
        self.assertEqual(safe_filename("report. . "), "report")
        self.assertEqual(safe_filename(""), "file")
        self.assertEqual(safe_filename("...", "document"), "document")
        long_name = safe_filename("x" * 400 + ".pdf")
        self.assertEqual(len(long_name), 180)
        self.assertTrue(long_name.endswith(".pdf"))

    def test_files_are_written_without_replacing_anything(self) -> None:
        """Existing files and earlier files of the batch get numbered copies."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            folder = Path(tmp_dir)
            (folder / "cv.pdf").write_bytes(b"mine")
            saved_dir, names = save_files_to_folder(
                [("cv.pdf", b"one"), ("cv.pdf", b"two"), ("../photo.jpg", b"jpg")],
                tmp_dir,
            )
            self.assertEqual(saved_dir, str(folder.resolve()))
            self.assertEqual(names, ["cv (2).pdf", "cv (3).pdf", "photo.jpg"])
            self.assertEqual((folder / "cv.pdf").read_bytes(), b"mine")
            self.assertEqual((folder / "cv (2).pdf").read_bytes(), b"one")
            self.assertEqual((folder / "cv (3).pdf").read_bytes(), b"two")
            self.assertFalse((folder.parent / "photo.jpg").exists())

    def test_a_link_with_the_name_is_never_followed(self) -> None:
        """A symbolic link already using the name is left alone."""
        with tempfile.TemporaryDirectory() as tmp_dir, tempfile.TemporaryDirectory() as other:
            outside = Path(other) / "outside.txt"
            outside.write_bytes(b"keep")
            try:
                os.symlink(outside, Path(tmp_dir) / "cv.pdf")
            except (OSError, NotImplementedError):  # pragma: no cover - no link rights
                self.skipTest("symbolic links are not available")
            _, names = save_files_to_folder([("cv.pdf", b"new")], tmp_dir)
            self.assertEqual(names, ["cv (2).pdf"])
            self.assertEqual(outside.read_bytes(), b"keep")

    def test_too_many_copies_stop_with_a_clear_error(self) -> None:
        """The numbering stops with an error instead of looping."""
        with tempfile.TemporaryDirectory() as tmp_dir:
            (Path(tmp_dir) / "cv.pdf").write_bytes(b"1")
            (Path(tmp_dir) / "cv (2).pdf").write_bytes(b"2")
            with (
                patch.object(local_downloads, "_MAX_COPIES", 2),
                self.assertRaisesRegex(ValueError, "already has 2 copies of cv.pdf"),
            ):
                save_files_to_folder([("cv.pdf", b"3")], tmp_dir)

    def test_errors_become_http_answers(self) -> None:
        """Folder problems are a 400 and failed writes a 500."""
        with self.assertRaises(HTTPException) as bad_folder, local_save_errors():
            raise ValueError("The chosen folder does not exist.")
        self.assertEqual(bad_folder.exception.status_code, 400)
        with self.assertRaises(HTTPException) as failed_write, local_save_errors():
            raise OSError(28, "No space left on device")
        self.assertEqual(failed_write.exception.status_code, 500)
        self.assertEqual(
            failed_write.exception.detail, "Could not save the files: No space left on device"
        )


if __name__ == "__main__":
    unittest.main()
