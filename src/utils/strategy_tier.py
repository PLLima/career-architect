"""
The document a strategy stands for: tailored to one job, a handout, or for no particular job.
"""

from typing import Literal

ResolvedStrategy = Literal[
    "targeted_resume",
    "networking_resume",
    "master_cv",
    "generalist_online_resume",
]

# Resumes for no particular job: nothing is researched, and one run can write several languages.
BASELINE_STRATEGIES = frozenset({"generalist_online_resume", "master_cv"})


def resolve_application_tier(
    requested_strategy: str, role: str = ""
) -> ResolvedStrategy:
    """
    Resolve the document strategy tier without inspecting job description boilerplate.

    Explicit tiers (`targeted_resume`, `networking_resume`, `master_cv`,
    `generalist_online_resume`, and legacy aliases) are honored verbatim. When
    `requested_strategy` is `"auto"`, only an explicit career-fair / handout role
    label selects `"networking_resume"`; standard job applications always resolve
    to `"targeted_resume"` even if the posting text mentions campus events.
    """
    valid_tiers: dict[str, ResolvedStrategy] = {
        "targeted_resume": "targeted_resume",
        "online_ats": "targeted_resume",
        "general": "targeted_resume",
        "networking_resume": "networking_resume",
        "in_person": "networking_resume",
        "master_cv": "master_cv",
        "generalist_online_resume": "generalist_online_resume",
    }
    normalized = requested_strategy.strip().lower()
    if normalized in valid_tiers:
        return valid_tiers[normalized]

    role_hint = role.strip().lower()
    if any(
        phrase in role_hint
        for phrase in ("career fair", "forum entreprises", "networking handout")
    ):
        return "networking_resume"
    return "targeted_resume"
