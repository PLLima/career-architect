"""
Company research without a model: Wikipedia and DuckDuckGo, and the strategy that follows from what
they say.
"""

import html
import logging
import re
from urllib.parse import quote

import httpx

from src.prompts.strategy_rules import resolve_cultural_standard
from src.utils.company_classification import classify_company_profile
from src.utils.company_profile import CompanyProfile, names_a_company
from src.utils.strategy_resolution import StrategyResolution, resolve_with_profile
from src.utils.strategy_tier import ResolvedStrategy, resolve_application_tier
from src.utils.target_language import ResolvedLanguage, normalize_explicit_language

logger = logging.getLogger(__name__)

_USER_AGENT = "AI-Resume-Architect/0.1 (local desktop studio)"

_DDG_SNIPPET_RE = re.compile(
    r"class=['\"]result-snippet['\"][^>]*>(.*?)</td>",
    re.IGNORECASE | re.DOTALL,
)
_DDG_LINK_RE = re.compile(
    r"class=['\"]result-link['\"][^>]*href=['\"](https?://[^'\"]+)['\"][^>]*>(.*?)</a>",
    re.IGNORECASE | re.DOTALL,
)
_HTML_TAG_RE = re.compile(r"<[^>]+>")


def _merge_unique_sources(primary: list[str], extra: list[str], limit: int = 3) -> list[str]:
    seen: set[str] = set()
    merged: list[str] = []
    for url in [*primary, *extra]:
        if url and url not in seen:
            seen.add(url)
            merged.append(url)
            if len(merged) >= limit:
                break
    return merged


class CompanyResearchClient:
    """
    Performs dual-query public web research (Wikipedia, DuckDuckGo Instant Answer,
    and DuckDuckGo Lite corporate + engineering/product snippets) and resolves
    strategy tier, employer archetype, target language, and CV cultural standard.
    """

    def __init__(
        self,
        *,
        timeout: float = 8.0,
        http_client: httpx.Client | None = None,
    ):
        self.timeout = timeout
        self._http_client = http_client

    def _get_response(self, url: str, accept: str) -> httpx.Response | None:
        headers = {"User-Agent": _USER_AGENT, "Accept": accept}
        try:
            if self._http_client is not None:
                response = self._http_client.get(url, headers=headers)
            else:
                with httpx.Client(timeout=self.timeout, follow_redirects=True) as client:
                    response = client.get(url, headers=headers)
            if response.status_code != 200:
                return None
            return response
        except Exception as exc:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            logger.debug("Company web lookup failed for %s: %s", url, exc)
            return None

    def _get_json(self, url: str) -> object | None:
        response = self._get_response(url, "application/json")
        if response is None:
            return None
        try:
            return response.json()
        except Exception:  # noqa: BLE001  # pylint: disable=broad-exception-caught
            return None

    def _query_wikipedia(self, company: str) -> tuple[str, list[str]]:
        search_url = (
            "https://en.wikipedia.org/w/api.php"
            f"?action=opensearch&search={quote(company)}&limit=3&namespace=0&format=json"
        )
        search_payload = self._get_json(search_url)
        titles = (
            search_payload[1]
            if isinstance(search_payload, list) and len(search_payload) >= 2
            else None
        )
        if not isinstance(titles, list) or not titles:
            return ("", [])

        title = str(titles[0])
        summary_url = (
            f"https://en.wikipedia.org/api/rest_v1/page/summary/{quote(title, safe='')}"
        )
        summary_payload = self._get_json(summary_url)
        if not isinstance(summary_payload, dict):
            return ("", [])

        extract = str(summary_payload.get("extract") or "").strip()
        if not extract:
            return ("", [])

        trimmed = (
            extract[:600].rsplit(" ", 1)[0] + "..." if len(extract) > 600 else extract
        )
        content_urls = summary_payload.get("content_urls")
        page_url = ""
        if isinstance(content_urls, dict):
            desktop = content_urls.get("desktop")
            if isinstance(desktop, dict):
                page_url = str(desktop.get("page") or "")
        return (trimmed, [page_url] if page_url else [])

    def _query_duckduckgo_instant(self, company: str) -> tuple[str, list[str]]:
        ddg_url = (
            f"https://api.duckduckgo.com/?q={quote(company)}"
            "&format=json&no_html=1&skip_disambig=1"
        )
        payload = self._get_json(ddg_url)
        if not isinstance(payload, dict):
            return ("", [])

        abstract = str(payload.get("AbstractText") or "").strip()
        if not abstract:
            return ("", [])
        trimmed = (
            abstract[:600].rsplit(" ", 1)[0] + "..." if len(abstract) > 600 else abstract
        )
        abstract_url = str(payload.get("AbstractURL") or "").strip()
        return (trimmed, [abstract_url] if abstract_url else [])

    def _query_duckduckgo_lite(
        self, query_text: str, *, max_chars: int = 600
    ) -> tuple[str, list[str]]:
        url = f"https://lite.duckduckgo.com/lite/?q={quote(query_text)}"
        response = self._get_response(url, "text/html")
        if response is None:
            return ("", [])

        raw_html = response.text
        snippets = [
            re.sub(r"\s+", " ", html.unescape(_HTML_TAG_RE.sub(" ", match))).strip()
            for match in _DDG_SNIPPET_RE.findall(raw_html)
        ]
        snippets = [s for s in snippets if s][:3]
        if not snippets:
            return ("", [])

        links = [
            href
            for href, _ in _DDG_LINK_RE.findall(raw_html)
            if not href.startswith("https://duckduckgo.com")
        ][:2]
        combined = " ".join(snippets)
        trimmed = (
            combined[:max_chars].rsplit(" ", 1)[0] + "..."
            if len(combined) > max_chars
            else combined
        )
        return (trimmed, links)

    def fetch_company_context(
        self, company: str, country: str = ""
    ) -> tuple[str, list[str]]:
        """Query Wikipedia, DuckDuckGo Instant Answer, and DuckDuckGo Lite for employer profile."""
        cleaned = company.strip()
        if not names_a_company(cleaned):
            return ("", [])

        summary, sources = self._query_wikipedia(cleaned)
        if summary:
            return (summary, sources)

        summary, sources = self._query_duckduckgo_instant(cleaned)
        if summary:
            return (summary, sources)

        query_parts = [cleaned, "company", "headquarters"]
        if country.strip() and country.strip().lower() not in {"unknown-country", "none"}:
            query_parts.append(country.strip())
        return self._query_duckduckgo_lite(" ".join(query_parts))

    def fetch_engineering_focus(
        self,
        company: str,
        role: str = "",
        *,
        is_networking: bool = False,
        country: str = "",
    ) -> tuple[str, list[str]]:
        """Query DuckDuckGo Lite for concrete employer products, stack, or open networking roles."""
        cleaned = company.strip()
        if not names_a_company(cleaned):
            return ("", [])
        cleaned_role = role.strip()
        if is_networking and cleaned_role.lower() in {
            "",
            "general-tech-in-person-networking",
        }:
            loc = (
                country.strip()
                if country.strip().lower() not in {"", "unknown-country", "none"}
                else ""
            )
            query_text = " ".join(
                part
                for part in (
                    cleaned,
                    loc,
                    "internships graduate software engineering careers",
                )
                if part
            )
        else:
            role_hint = cleaned_role or "engineering"
            query_text = f"{cleaned} {role_hint} products technology"
        return self._query_duckduckgo_lite(query_text, max_chars=450)

    def resolve_strategy(
        self,
        *,
        company: str,
        role: str,
        country: str,
        job_description: str = "",
        requested_strategy: str = "auto",
        language: str = "auto",
    ) -> StrategyResolution:
        """
        Resolve active strategy tier, 9-archetype employer profile, target language,
        and Anglo-Saxon vs. Continental standard using dual-query web research and JD signals.
        """
        resolved_strategy: ResolvedStrategy = resolve_application_tier(
            requested_strategy, role
        )
        explicit_lang = normalize_explicit_language(language)

        if resolved_strategy == "master_cv":
            return StrategyResolution(
                strategy="master_cv",
                cultural_standard="continental",
                resolved_language=explicit_lang or "en",
                rationale="Master CV always follows the comprehensive archival Continental format.",
                company_profile=CompanyProfile(),
            )

        if resolved_strategy == "generalist_online_resume":
            final_lang: ResolvedLanguage = explicit_lang or "en"
            standard = resolve_cultural_standard(None, resolved_strategy, final_lang)
            rationale = (
                "Generalist Online Resume defaults to Anglo-Saxon Standard for English."
                if standard == "anglo_saxon"
                else "Generalist Online Resume defaults to Continental Standard for "
                "French/Portuguese."
            )
            return StrategyResolution(
                strategy="generalist_online_resume",
                cultural_standard=standard,
                resolved_language=final_lang,
                rationale=rationale,
                company_profile=CompanyProfile(),
            )

        company_summary, profile_sources = self.fetch_company_context(company, country)
        engineering_focus, eng_sources = self.fetch_engineering_focus(
            company,
            role,
            is_networking=resolved_strategy == "networking_resume",
            country=country,
        )
        if engineering_focus and engineering_focus == company_summary:
            engineering_focus = ""

        profile = classify_company_profile(
            company=company,
            job_description=job_description,
            summary=company_summary,
            engineering_focus=engineering_focus,
            sources=_merge_unique_sources(profile_sources, eng_sources),
        )
        # The same facts under the same names, as every lookup of a company takes them.
        # pylint: disable=duplicate-code
        return resolve_with_profile(
            profile,
            company=company,
            role=role,
            country=country,
            job_description=job_description,
            requested_strategy=requested_strategy,
            language=language,
        )
