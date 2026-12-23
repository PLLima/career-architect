"""
Checks for what people reach the candidate by: the email address, the phone number, and
the links of the profile and of its entries.

Each check returns the value as it is stored ("" for an empty one) and raises a
`ValueError` that says what to enter. The interface checks the same before saving
(`frontend/src/utils/contactChecks.ts`); `tests/contact_examples.json` keeps both alike.
"""

from __future__ import annotations

import re

MAX_LINK_CHARS = 512
MAX_EMAIL_CHARS = 254

EMAIL_HINT = "Enter a complete email address, such as name@example.com."
PHONE_HINT = "Enter the phone number with its country code, such as +33 1 23 45 67 89."
LINK_HINT = "Enter a complete web address, such as https://example.com."
PICTURE_HINT = (
    "Enter the full web address of the picture, such as https://example.com/photo.jpg."
)
LINKEDIN_HINT = "Enter the link to your LinkedIn profile, such as linkedin.com/in/ada-lovelace."
GITHUB_HINT = "Enter the link to your GitHub profile, such as github.com/ada-lovelace."

# Letters and digits of any script, with hyphens inside.
_LABEL = r"(?!-)(?:[^\W_]|-){1,63}(?<!-)"
# A name with a real-looking ending: "www.example", "localhost" and "10.0.0.1" have none.
HOST_PATTERN = rf"(?!www\.[^.]+(?:[:/?#]|$))(?:{_LABEL}\.)+(?:xn--[a-z0-9-]+|[^\W\d_]{{2,63}})"
_LINK_RE = re.compile(
    rf"(?:(https?)://)?({HOST_PATTERN}(?::\d{{1,5}})?(?:[/?#][^\s\"<>\\^`{{|}}]*)?)",
    re.IGNORECASE,
)
_PAGE_RE = re.compile(r"https?://[^/]+/[^/]", re.IGNORECASE)
_EMAIL_RE = re.compile(
    rf"[\w!#$%&'*+/=?~-]+(?:\.[\w!#$%&'*+/=?~-]+)*@{HOST_PATTERN}", re.IGNORECASE
)
_LINKEDIN_RE = re.compile(
    r"(?:https?://)?(?:[a-z0-9-]+\.)?linkedin\.com/in/([^\s\"<>\\^`{|}/?#]+)(?:[/?#]\S*)?",
    re.IGNORECASE,
)
# A profile, not a repository; people often type only the name of their account.
_GITHUB_RE = re.compile(
    r"(?:(?:https?://)?(?:www\.)?github\.com/|@?)([a-z0-9](?:[a-z0-9-]{0,38}))/?(?:[?#]\S*)?",
    re.IGNORECASE,
)
_PHONE_RE = re.compile(r"\+[1-9][\d\s().-]*")
_PHONE_DIGITS = range(8, 16)


def check_email(raw: str) -> str:
    """An email address, as typed."""
    email = raw.strip()
    if not email:
        return ""
    if len(email) > MAX_EMAIL_CHARS or not _EMAIL_RE.fullmatch(email):
        raise ValueError(EMAIL_HINT)
    return email


def check_phone(raw: str) -> str:
    """
    A phone number in its international form. The interface also knows how many digits
    each country uses.
    """
    phone = " ".join(raw.split())
    if not phone:
        return ""
    if not _PHONE_RE.fullmatch(phone) or len(re.sub(r"\D", "", phone)) not in _PHONE_DIGITS:
        raise ValueError(PHONE_HINT)
    return phone


def check_link(raw: str, hint: str = LINK_HINT) -> str:
    """A web address with its `https://`, which the website needs to open it."""
    link = raw.strip()
    if not link:
        return ""
    match = _LINK_RE.fullmatch(link)
    if match is None or len(link) > MAX_LINK_CHARS:
        raise ValueError(hint)
    return f"{(match[1] or 'https').lower()}://{match[2]}"


def check_picture_link(raw: str) -> str:
    """The web address of the profile picture, and not just the name of its file."""
    link = check_link(raw, PICTURE_HINT)
    if link and not _PAGE_RE.match(link):
        raise ValueError(PICTURE_HINT)
    return link


def check_website(raw: str) -> str:
    """The candidate's website, without `https://`, as documents print it."""
    return check_link(raw).removeprefix("https://")


def check_linkedin(raw: str) -> str:
    """A LinkedIn profile, always as `linkedin.com/in/…`: the website adds the `https://`."""
    link = raw.strip()
    if not link:
        return ""
    match = _LINKEDIN_RE.fullmatch(link)
    if match is None or len(link) > MAX_LINK_CHARS:
        raise ValueError(LINKEDIN_HINT)
    return f"linkedin.com/in/{match[1]}"


def check_github(raw: str) -> str:
    """A GitHub profile, always as `github.com/…`: the website adds the `https://`."""
    link = raw.strip()
    if not link:
        return ""
    match = _GITHUB_RE.fullmatch(link)
    if match is None or len(link) > MAX_LINK_CHARS:
        raise ValueError(GITHUB_HINT)
    return f"github.com/{match[1]}"
