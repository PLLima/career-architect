"""An invented online storage, in memory, and pictures to put there, for `npm run check:app`."""

from __future__ import annotations

import base64
import io
import re
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Any

import httpx
from PIL import ExifTags, Image, ImageDraw

CLOUD = "check"
_DELIVERY = f"https://res.cloudinary.com/{CLOUD}"
_NAME_RE = re.compile(rb'name="([^"]+)"')
_FORMATS = {b"%PDF": "pdf", b"\xff\xd8\xff": "jpg"}


@dataclass(frozen=True)
class StoredFile:
    """One file that is online."""

    kind: str
    name: str
    folder: str
    content: bytes

    @property
    def address(self) -> str:
        """Where everybody can open it. A picture gets its ending there."""
        ending = next(end for start, end in _FORMATS.items() if self.content.startswith(start))
        name = self.name if self.kind == "raw" else f"{self.name}.{ending}"
        return f"{_DELIVERY}/{self.kind}/upload/v1/{name}"

    def described(self) -> dict[str, Any]:
        """What the storage says about it."""
        width, height = None, None
        if self.address.endswith(".jpg"):
            with Image.open(io.BytesIO(self.content)) as picture:
                width, height = picture.size
        return {
            "public_id": self.name,
            "resource_type": self.kind,
            "secure_url": self.address,
            "bytes": len(self.content),
            "width": width,
            "height": height,
            "created_at": "2025-12-01T10:00:00Z",
        }


def _written(picture: Image.Image, form: str, **options: Any) -> str:
    buffer = io.BytesIO()
    picture.save(buffer, form, **options)
    return base64.b64encode(buffer.getvalue()).decode()


def pictures() -> dict[str, str]:
    """
    The files a person uploads: a photo as a phone stores it, lying on its side and with its
    camera and place, and a signature on paper.
    """
    photo = Image.linear_gradient("L").resize((1600, 1200)).convert("RGB")
    about = Image.Exif()
    about[ExifTags.Base.Make] = "TEST Camera"
    about[ExifTags.Base.Orientation] = 6
    about.get_ifd(ExifTags.IFD.GPSInfo)[ExifTags.GPS.GPSMapDatum] = "TEST Place"
    signature = Image.new("RGB", (1200, 480), "white")
    ImageDraw.Draw(signature).line([(80, 360), (360, 80), (600, 400), (1120, 160)], "black", 24)
    return {"photo": _written(photo, "JPEG", exif=about), "signature": _written(signature, "PNG")}


def _fields(request: httpx.Request) -> Iterator[tuple[str, bytes]]:
    """The fields of an upload, its file among them."""
    boundary = request.headers["content-type"].partition("boundary=")[2].encode()
    for part in request.content.split(b"--" + boundary)[1:-1]:
        head, _, value = part.partition(b"\r\n\r\n")
        name = _NAME_RE.search(head)
        if name is not None:
            yield name[1].decode(), value.removesuffix(b"\r\n")


class ScriptedStorage:
    """Keeps what the app uploads, and forgets what it deletes."""

    def __init__(self) -> None:
        self.files: dict[tuple[str, str], StoredFile] = {}

    def start_over(self) -> None:
        """Nothing is online when a test starts."""
        self.files.clear()

    def state(self) -> list[dict[str, Any]]:
        """What is online now, for the check to compare."""
        return [file.described() for file in self.files.values()]

    def answer(self, request: httpx.Request) -> httpx.Response:
        """What the storage says to one request."""
        if request.url.host == "res.cloudinary.com":
            address = re.sub(r"/upload/v\d+/", "/upload/", str(request.url))
            for file in self.files.values():
                if file.address.replace("/upload/v1/", "/upload/") == address:
                    return httpx.Response(200, content=file.content)
            return httpx.Response(404)
        *_, kind, action = request.url.path.split("/")
        if action == "by_asset_folder":
            folder = request.url.params["asset_folder"]
            found = [file.described() for file in self.files.values() if file.folder == folder]
            return httpx.Response(200, json={"resources": found})
        if action == "upload":
            fields = dict(_fields(request))
            name, folder = fields["public_id"].decode(), fields["asset_folder"].decode()
            file = StoredFile(kind, name, folder, fields["file"])
            self.files[kind, name] = file
            return httpx.Response(200, json=file.described())
        if action == "destroy":
            asked = httpx.QueryParams(request.content.decode())
            gone = self.files.pop((kind, asked["public_id"]), None)
            return httpx.Response(200, json={"result": "ok" if gone else "not found"})
        return httpx.Response(200, json={"status": "ok"})
