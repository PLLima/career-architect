"""
The language and the standard of a document, decided from its company, its country and its posting.
"""

from dataclasses import dataclass

from src.prompts.strategy_rules import CulturalStandard
from src.utils.company_classification import is_strategy_consultancy
from src.utils.company_profile import CompanyProfile, CompanyType
from src.utils.strategy_tier import ResolvedStrategy, resolve_application_tier
from src.utils.target_language import (
    ResolvedLanguage,
    detect_text_language,
    normalize_explicit_language,
)

ANGLO_SAXON_COUNTRIES: frozenset[str] = frozenset(
    {
        "us",
        "usa",
        "united states",
        "united states of america",
        "uk",
        "united kingdom",
        "england",
        "scotland",
        "london",
        "canada",
        "australia",
        "new zealand",
        "ireland",
        "singapore",
        "hong kong",
    }
)

_FRANCOPHONE_COUNTRIES: frozenset[str] = frozenset(
    {
        "france",
        "belgium",
        "belgique",
        "luxembourg",
        "monaco",
        "paris",
        "lyon",
        "toulouse",
    }
)

_LUSOPHONE_COUNTRIES: frozenset[str] = frozenset(
    {
        "brazil",
        "brasil",
        "portugal",
        "são paulo",
        "sao paulo",
        "porto alegre",
        "rio de janeiro",
        "lisbon",
        "lisboa",
    }
)

_ANGLO_ORIGINS: frozenset[str] = frozenset({"US", "UK", "Ireland", "Canada", "Australia"})
_CONTINENTAL_ORIGINS: frozenset[str] = frozenset(
    {
        "France",
        "Germany",
        "Switzerland",
        "Netherlands",
        "Belgium",
        "Luxembourg",
        "Italy",
        "Spain",
        "Sweden",
        "Brazil",
    }
)


@dataclass(frozen=True)
class StrategyResolution:
    """Resolved document tier, language, cultural standard, and web/corpus context."""

    strategy: ResolvedStrategy
    cultural_standard: CulturalStandard
    resolved_language: ResolvedLanguage
    rationale: str
    company_profile: CompanyProfile
    corpus_precedent: str = ""
    # The day (YYYY-MM-DD) of the kept facts about the company, or "" when none are kept.
    researched_on: str = ""

    @property
    def company_summary(self) -> str:
        """Public web summary text for the target company."""
        return self.company_profile.summary

    @property
    def engineering_focus(self) -> str:
        """Targeted web snippets covering employer products, stack, or recent engineering work."""
        return self.company_profile.engineering_focus

    @property
    def sources(self) -> tuple[str, ...]:
        """Reference URLs backing the company brief."""
        return self.company_profile.sources

    @property
    def company_type(self) -> CompanyType:
        """Classified employer archetype."""
        return self.company_profile.company_type

    @property
    def origin_country(self) -> str:
        """Detected headquarters/origin country of the employer."""
        return self.company_profile.origin_country


def _infer_target_language(
    *,
    explicit_lang: ResolvedLanguage | None,
    country: str,
    profile: CompanyProfile,
    job_description: str,
) -> tuple[ResolvedLanguage, str]:
    # The first rule that applies decides, and says why.
    # pylint: disable=too-many-return-statements
    if explicit_lang is not None:
        return (explicit_lang, "")

    jd_lang = detect_text_language(job_description)
    if jd_lang is not None:
        return (
            jd_lang,
            f"Language inferred as '{jd_lang.upper()}' from the job description.",
        )

    country_lower = country.strip().lower()
    if country_lower in ANGLO_SAXON_COUNTRIES:
        return (
            "en",
            f"Language inferred as 'EN' for Anglo-Saxon market '{country.strip()}'.",
        )

    if profile.company_type == "quant_ib" or profile.origin_country in _ANGLO_ORIGINS:
        return (
            "en",
            (
                f"Language inferred as 'EN' for international/Anglo-origin "
                f"{profile.company_type} employer."
            ),
        )

    if country_lower in _FRANCOPHONE_COUNTRIES:
        return (
            "fr",
            (
                f"Language inferred as 'FR' for {profile.company_type} employer in "
                f"'{country.strip()}'."
            ),
        )

    if country_lower in _LUSOPHONE_COUNTRIES:
        return (
            "pt-br",
            (
                f"Language inferred as 'PT-BR' for {profile.company_type} employer in "
                f"'{country.strip()}'."
            ),
        )

    return ("en", "Defaulted to 'EN' for international engineering market.")


def _classify_cultural_standard(
    *,
    company: str,
    country: str,
    profile: CompanyProfile,
    resolved_language: ResolvedLanguage,
) -> tuple[CulturalStandard, str]:
    # The first rule that applies decides, and says why.
    # pylint: disable=too-many-return-statements
    company_lower = company.strip().lower()
    country_lower = country.strip().lower()
    company_label = company.strip() or "the target firm"

    if country_lower in ANGLO_SAXON_COUNTRIES:
        return (
            "anglo_saxon",
            (
                f"Target country '{country.strip()}' follows the Anglo-Saxon standard "
                "(no photo, no Interests, metric-dense layout)."
            ),
        )

    if profile.company_type == "quant_ib":
        return (
            "anglo_saxon",
            (
                f"'{company_label}' is classified as a quant fund / Tier-1 financial firm; "
                "applying Anglo-Saxon standard even in EU offices."
            ),
        )

    if profile.company_type == "consulting" and is_strategy_consultancy(company_lower):
        return (
            "anglo_saxon",
            (
                f"'{company_label}' is a global Tier-1 strategy consultancy; "
                "applying Anglo-Saxon standard (no photo, impact-dense layout)."
            ),
        )

    if profile.origin_country in _ANGLO_ORIGINS:
        return (
            "anglo_saxon",
            (
                f"'{company_label}' ({profile.origin_country}-origin {profile.company_type}) "
                "follows the Anglo-Saxon standard (no photo, no Interests)."
            ),
        )

    if profile.company_type in {"startup", "scaleup"} and resolved_language == "en":
        return (
            "anglo_saxon",
            (
                f"'{company_label}' is an English-working {profile.company_type}; "
                "applying Anglo-Saxon standard (no photo, no Interests)."
            ),
        )

    if profile.origin_country in _CONTINENTAL_ORIGINS:
        return (
            "continental",
            (
                f"'{company_label}' ({profile.origin_country}-origin {profile.company_type}) "
                "uses the Continental standard (circular photo, Interests, 1-flagship budget)."
            ),
        )

    if country_lower and country_lower not in {"unknown-country", "none"}:
        return (
            "continental",
            (
                f"Target country '{country.strip()}' with {profile.company_type} profile "
                "uses the Continental standard (circular photo, Interests, 1-flagship budget)."
            ),
        )

    return (
        "anglo_saxon",
        (
            "No Continental corporate indicator found; defaulting to ATS-safe "
            "Anglo-Saxon standard (no photo, no Interests)."
        ),
    )


def resolve_with_profile(
    profile: CompanyProfile,
    *,
    company: str,
    role: str,
    country: str,
    job_description: str = "",
    requested_strategy: str = "auto",
    language: str = "auto",
) -> StrategyResolution:
    """The language and the standard for a company that is known, decided without a model."""
    resolved_language, lang_reason = _infer_target_language(
        explicit_lang=normalize_explicit_language(language),
        country=country,
        profile=profile,
        job_description=job_description,
    )
    cultural_standard, std_reason = _classify_cultural_standard(
        company=company,
        country=country,
        profile=profile,
        resolved_language=resolved_language,
    )
    return StrategyResolution(
        strategy=resolve_application_tier(requested_strategy, role),
        cultural_standard=cultural_standard,
        resolved_language=resolved_language,
        rationale=f"{std_reason} {lang_reason}".strip(),
        company_profile=profile,
    )
