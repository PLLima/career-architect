"""
What is known about a company: its type, where it comes from, and what it builds.
"""

from dataclasses import dataclass
from typing import Literal

from src.utils.countries import country_name, find_country

CompanyType = Literal[
    "startup",
    "scaleup",
    "midsize",
    "multinational",
    "quant_ib",
    "consulting",
    "research_lab",
    "public_institution",
    "local_corporate",
    "unknown",
]

# In a link of Google's search to a page it read, which works for about a month.
SHORT_LIVED_LINK = "/grounding-api-redirect/"

# What stands in a form or a posting for a company that nobody names.
_PLACEHOLDER_COMPANIES: frozenset[str] = frozenset(
    {
        "", "none", "unknown", "unknown company", "default", "portfolio", "n/a", "na",
        "confidential", "confidentiel", "confidencial", "undisclosed", "anonymous",
    }
)  # fmt: skip


@dataclass(frozen=True)
class CompanyProfile:
    """Structured web-researched profile and engineering hooks of the target employer."""

    company_type: CompanyType = "unknown"
    origin_country: str = ""
    summary: str = ""
    engineering_focus: str = ""
    sources: tuple[str, ...] = ()
    # Found by a search that read about this company. The encyclopedia, which answers without a
    # model, takes the first page with a similar name, and can mean another one.
    is_searched: bool = False


def names_a_company(name: str) -> bool:
    """Whether there is a company to look up under this name."""
    return " ".join(name.lower().replace("-", " ").split()) not in _PLACEHOLDER_COMPANIES


def origin_label(country: str) -> str:
    """A country as `strategy_resolution.py` names it: "US", "UK", or its English name."""
    return {"US": "US", "GB": "UK"}.get(find_country(country) or "", country_name(country))
