"""
What the models are told about the strategy and the company of a document.
"""

from src.utils.company_profile import CompanyType
from src.utils.strategy_resolution import StrategyResolution

_EVALUATION_LENS_BY_TYPE: dict[CompanyType, str] = {
    "quant_ib": (
        "Prioritize low-latency C++/Python engineering, algorithms, mathematical/statistical "
        "modeling, and hard quantitative metrics; keep cover letter concise and analytical."
    ),
    "research_lab": (
        "Prioritize research methodology, mathematical/ML modeling (multi-omic ML, ODE/Petri "
        "Net simulation), academic honors (BRAFITEC), reproducibility, and alignment with lab axes."
    ),
    "consulting": (
        "Prioritize quantified business outcomes, structured problem solving, leadership and "
        "mentoring, academic excellence, and crisp executive clarity."
    ),
    "startup": (
        "Prioritize end-to-end ownership, rapid shipping, full-stack/systems versatility, "
        "and direct enthusiasm for the startup's specific product and technical bottlenecks."
    ),
    "scaleup": (
        "Prioritize scalable architecture, product engineering velocity, cloud/AI deployment "
        "impact, and concrete alignment with the scale-up's flagship platform."
    ),
    "public_institution": (
        "Prioritize institutional mission alignment, formal register, analytical/regulatory "
        "rigor, public impact, and multilingual capability."
    ),
    "multinational": (
        "Prioritize production reliability, maintainable system architecture, cross-team "
        "collaboration, and direct stack alignment with the target business unit."
    ),
    "midsize": (
        "Prioritize pragmatic engineering impact, autonomy across the stack, client/product "
        "delivery, and cultural fit."
    ),
    "local_corporate": (
        "Prioritize domain reliability, structured engineering execution, relevant academic "
        "pedigree, and genuine motivation for the firm's core industrial or financial sector."
    ),
    "unknown": (
        "Prioritize direct JD technical stack overlap, measurable engineering outcomes, and "
        "clear role alignment."
    ),
}

_COMPANY_TYPE_LABELS: dict[CompanyType, str] = {
    "startup": "Startup",
    "scaleup": "Scale-up",
    "midsize": "Midsize Enterprise",
    "multinational": "multinational",
    "quant_ib": "Quantitative Finance / Investment Banking",
    "consulting": "Management / Strategy Consulting",
    "research_lab": "Research Laboratory / Academic Institution",
    "public_institution": "Public / Government Institution",
    "local_corporate": "Regional Corporate",
    "unknown": "General Employer",
}


def get_employer_evaluation_lens(company_type: CompanyType) -> str:
    """Return concrete selection and cover-letter framing guidance for the employer archetype."""
    return _EVALUATION_LENS_BY_TYPE.get(company_type, _EVALUATION_LENS_BY_TYPE["unknown"])


def format_strategy_context_block(
    resolution: StrategyResolution,
    *,
    document_type: str = "resume",
) -> str:
    """Build an explicit instruction header injecting standard/register, rubric, and web context."""
    origin_suffix = (
        f" (Origin: {resolution.origin_country})" if resolution.origin_country else ""
    )
    employer_profile_label = _COMPANY_TYPE_LABELS.get(
        resolution.company_type, resolution.company_type
    )
    if document_type == "cover_letter":
        register_label = (
            "ANGLO-SAXON FORMAL REGISTER (direct, metric-driven, concise business prose; "
            "strictly NO profile photo, NO resume sections, closing Signature.pdf)"
            if resolution.cultural_standard == "anglo_saxon"
            else "CONTINENTAL FORMAL REGISTER (structured European/Brazilian formal letter prose; "
            "strictly NO profile photo, NO resume sections, closing Signature.pdf)"
        )
        lines = [
            "Document Type: Cover Letter (strictly 1-page narrative letter — NEVER a resume)",
            f"Resolved Target Language: {resolution.resolved_language}",
            f"Resolved Cultural Register: {register_label}",
            f"Employer Profile: {employer_profile_label}{origin_suffix}",
            f"Employer Evaluation Lens: {get_employer_evaluation_lens(resolution.company_type)}",
            f"Strategy Rationale: {resolution.rationale}",
        ]
    else:
        standard_label = (
            "ANGLO-SAXON STANDARD (strictly NO profile photo, NO Interests section, "
            "use \\small and metric density)"
            if resolution.cultural_standard == "anglo_saxon"
            else "CONTINENTAL STANDARD (include circular profile photo on resumes, "
            "mandatory Interests section, use \\footnotesize and 1-flagship budget)"
        )
        lines = [
            f"Resolved Strategy Tier: {resolution.strategy}",
            f"Resolved Target Language: {resolution.resolved_language}",
            f"Resolved Geographical Standard: {standard_label}",
            f"Employer Profile: {employer_profile_label}{origin_suffix}",
            f"Employer Evaluation Lens: {get_employer_evaluation_lens(resolution.company_type)}",
            f"Strategy Rationale: {resolution.rationale}",
        ]
    if resolution.company_summary:
        lines.append(f"Company Web Brief: {resolution.company_summary}")
    if resolution.engineering_focus:
        lines.append(
            f"Company Products & Engineering Context: {resolution.engineering_focus}"
        )
    if resolution.corpus_precedent:
        lines.append(f"Historical Corpus Precedent: {resolution.corpus_precedent}")
    return "\n".join(lines)
