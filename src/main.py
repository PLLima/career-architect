"""
Main CLI orchestration script for generating professional documents.
"""

# pylint: disable=wrong-import-position,import-error

import argparse
import datetime
import os
import sys
from dataclasses import dataclass
from typing import Any

# Ensure the root project directory is in the PYTHONPATH so we can import src.* modules
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from src.agents.coder import CoderAgent
from src.agents.reasoner import ReasonerAgent
from src.api.application_record import record_application
from src.api.application_schemas import ApplicationContext
from src.api.blueprint_stage import BlueprintJob, write_blueprint
from src.api.latex_stage import RepairTarget, Stage2RenderSpec, generate_stage2_latex
from src.api.pipeline_helpers import (
    format_verified_header_block,
    prepare_llm_candidate_data,
    resolve_role,
)
from src.api.schemas import DocumentType
from src.config import Config
from src.db.client import DatabaseClient
from src.prompts.strategy_rules import is_one_page_resume
from src.utils.cloudinary_client import CloudinaryClient, build_baseline_filename
from src.utils.countries import check_job_country
from src.utils.data_sanitizer import sanitize_professional_data
from src.utils.document_types import read_type, stored_type
from src.utils.entry_choice import EntryChoiceError
from src.utils.github_deploy import GitHubDeployClient
from src.utils.kept_entries import WrittenResume, choice_to_store
from src.utils.latex_scaffold import sanitize_repaired_latex_body
from src.utils.pdf_compiler import CompileResult, PDFCompiler
from src.utils.pii_shield import PIIShield
from src.utils.shared_selection import SharedSelection
from src.utils.target_context import describe_target, readable_name

_STRATEGY_ALIASES: dict[str, str] = {
    "online_ats": "targeted_resume",
    "in_person": "networking_resume",
    "general": "targeted_resume",
}


@dataclass(frozen=True)
class _DocumentTarget:
    """Target document identity and localization settings for a CLI run."""

    document_type: str
    language: str
    strategy: str
    role: str
    company: str
    country: str


@dataclass(frozen=True)
class _CliRunConfig:
    """Normalized CLI parameters for a single document generation run."""

    target: _DocumentTarget
    profile_photo: str | None
    job_description: str
    provider: str
    gemini_tier: str


@dataclass(frozen=True)
class _CliDocument:
    """What a run wrote, and the `_id` of each entry that a one-page resume shows."""

    blueprint: str
    latex: str
    entry_ids: tuple[str, ...]


def _build_cli_parser() -> argparse.ArgumentParser:
    """Construct the CLI argument parser for Career Architect."""
    parser = argparse.ArgumentParser(description="AI Resume & Cover Letter Architect")
    parser.add_argument(
        "document_type",
        nargs="?",
        default="resume",
        choices=["resume", "cover_letter"],
        help="The type of document to generate (resume or cover_letter)",
    )
    parser.add_argument(
        "language",
        nargs="?",
        default="en",
        help="The target language code (e.g., en, fr, pt-br)",
    )
    parser.add_argument("--role", default=None, help="Target role for the document")
    parser.add_argument("--company", default="unknown-company", help="Target company")
    parser.add_argument(
        "--country",
        type=check_job_country,
        default="unknown-country",
        help="Target country, by any of its names",
    )
    parser.add_argument(
        "--strategy",
        default="targeted_resume",
        choices=[
            "targeted_resume",
            "networking_resume",
            "master_cv",
            "generalist_online_resume",
            "online_ats",
            "in_person",
            "general",
        ],
        help=(
            "Strategy rules to apply "
            "(targeted_resume, networking_resume, master_cv, generalist_online_resume)"
        ),
    )
    parser.add_argument(
        "--profile-photo",
        choices=["ProfilePhoto.jpg", "ProfilePhoto_light.jpg"],
        default=Config.DEFAULT_PROFILE_PHOTO,
        help="Profile photo asset filename (ProfilePhoto.jpg or ProfilePhoto_light.jpg)",
    )
    parser.add_argument(
        "--job-description",
        default=None,
        help="Full job description text to tailor the document against",
    )
    parser.add_argument(
        "--jd-file",
        default=None,
        help="Path to a UTF-8 text or markdown file containing the job description",
    )
    parser.add_argument(
        "--provider",
        choices=["gemini", "ollama"],
        default=None,
        help="Override LLM provider (defaults to LLM_PROVIDER from .env)",
    )
    parser.add_argument(
        "--gemini-tier",
        choices=["paid", "free"],
        default="paid",
        help="Gemini billing tier when --provider gemini is active (paid or opt-in free)",
    )
    return parser


def _resolve_job_description(
    target_role: str,
    raw_jd: str | None,
    jd_file: str | None,
) -> str:
    """Resolve full job description text from file/argument or fall back to target_role."""
    jd_text = raw_jd
    if jd_file:
        with open(jd_file, encoding="utf-8") as jd_handle:
            jd_text = jd_handle.read().strip()
    return f"Target Context: {target_role}\n\n{jd_text}" if jd_text else target_role


def _parse_run_config() -> _CliRunConfig:
    """Parse CLI arguments into a normalized _CliRunConfig."""
    args = _build_cli_parser().parse_args()
    active_provider = Config.resolve_provider(args.provider)
    active_gemini_tier = (
        Config.resolve_gemini_tier(args.gemini_tier)
        if active_provider == "gemini"
        else "paid"
    )
    raw_strategy: str = str(args.strategy)
    strategy: str = _STRATEGY_ALIASES.get(raw_strategy, raw_strategy)
    role = resolve_role(args.role, strategy)
    target_role = describe_target(role, args.company, args.country)
    return _CliRunConfig(
        target=_DocumentTarget(
            document_type=args.document_type,
            language=args.language,
            strategy=strategy,
            role=role,
            company=args.company,
            country=args.country,
        ),
        profile_photo=args.profile_photo,
        job_description=_resolve_job_description(
            target_role, args.job_description, args.jd_file
        ),
        provider=active_provider,
        gemini_tier=active_gemini_tier,
    )


def _print_run_banner(run_cfg: _CliRunConfig) -> None:
    """Print human-readable CLI target summary."""
    target = run_cfg.target
    print(f"📄 Target Document Type: {target.document_type.replace('_', ' ').title()}")
    print(f"🌍 Target Language: {target.language.upper()}")
    print(f"👔 Target Role: {readable_name(target.role)}")
    print(f"🏢 Target Company: {readable_name(target.company)}")
    print(f"🗺️  Target Country: {readable_name(target.country)}")
    print(f"🎯 Strategy: {target.strategy.replace('_', ' ').title()}")
    if run_cfg.profile_photo:
        print(f"🖼️  Profile Photo Asset: {run_cfg.profile_photo}")


def _create_stage_agents(run_cfg: _CliRunConfig) -> tuple[ReasonerAgent, CoderAgent]:
    """Instantiate Reasoner and Coder agents honoring the requested provider and tier."""
    use_free = run_cfg.provider == "gemini" and run_cfg.gemini_tier == "free"
    if use_free:
        return (
            ReasonerAgent(provider=run_cfg.provider, gemini_tier="free"),
            CoderAgent(provider=run_cfg.provider, gemini_tier="free"),
        )
    return (
        ReasonerAgent(provider=run_cfg.provider),
        CoderAgent(provider=run_cfg.provider),
    )


def _generate_cli_outputs(
    professional_data: dict[str, Any],
    run_cfg: _CliRunConfig,
) -> _CliDocument:
    """Plan the document and write its LaTeX, with contact data masked for a cloud model."""
    target = run_cfg.target
    sanitized_data = sanitize_professional_data(
        professional_data, target.strategy, target_language=target.language
    )
    document_type: DocumentType = (
        "cover_letter" if target.document_type == "cover_letter" else "resume"
    )
    candidate = prepare_llm_candidate_data(
        sanitized_data,
        target.strategy,
        document_type,
        local_budget_jd=(
            run_cfg.job_description if run_cfg.provider == "ollama" else None
        ),
    )
    reasoner, coder = _create_stage_agents(run_cfg)
    stays_loaded = all(
        (
            run_cfg.provider == "ollama",
            reasoner.model_name == coder.model_name,
            # Python lays a one-page resume out, so no other call needs the model.
            not is_one_page_resume(document_type, target.strategy),
        )
    )
    pii_shield = (
        PIIShield.from_professional_data(sanitized_data)
        if run_cfg.provider == "gemini"
        else PIIShield()
    )
    shared = SharedSelection()
    blueprint = write_blueprint(
        BlueprintJob(
            reasoner=reasoner,
            shield=pii_shield,
            job_description=run_cfg.job_description,
            candidate=candidate,
            sanitized=sanitized_data,
            strategy=target.strategy,
            document_type=document_type,
            language=target.language,
            keep_alive=Config.OLLAMA_KEEP_ALIVE if stays_loaded else 0,
            asked_for=run_cfg.job_description,
        ),
        shared,
    )
    verified_header = format_verified_header_block(
        sanitized_data, target.strategy, target.language, document_type=document_type
    )
    latex_output = generate_stage2_latex(
        Stage2RenderSpec(
            provider=Config.resolve_provider(run_cfg.provider),
            coder=coder,
            shield=pii_shield,
            clean_fn=sanitize_repaired_latex_body,
            target=RepairTarget(
                document_type=document_type,
                language=target.language,
                strategy=target.strategy,
                profile_photo_filename=run_cfg.profile_photo,
            ),
            sanitized_data=sanitized_data,
            plan=blueprint,
        ),
        "\n\n".join(filter(None, [verified_header, blueprint])),
    )
    return _CliDocument(blueprint, latex_output, shared.entry_ids)


def _maybe_trigger_portfolio_deploy(strategy: str, pdf_url: str) -> None:
    """Trigger PLL-Portfolio rebuild when a public generalist resume is published."""
    if strategy != "generalist_online_resume" or not pdf_url.startswith("https://"):
        return
    github_deploy = GitHubDeployClient()
    if github_deploy.is_configured():
        github_deploy.trigger_portfolio_deploy()
        print("🚀 Triggered PLL-Portfolio GitHub Actions redeploy.")


def _publish_cli_result(
    *,
    compile_result: CompileResult,
    document: _CliDocument,
    professional_data: dict[str, Any],
    run_cfg: _CliRunConfig,
    cloudinary_client: CloudinaryClient,
    db_client: DatabaseClient,
) -> None:
    """Upload compiled PDF to Cloudinary, save metadata in MongoDB, and trigger deploy."""
    target = run_cfg.target
    if not compile_result.pdf_path:
        print("\n⚠️ Pipeline executed, but PDF compilation encountered errors.")
        return

    print(
        f"\n🎉 Pipeline execution complete! Document saved at: {compile_result.pdf_path}"
    )
    if compile_result.page_overflow:
        print(
            f"⚠️ Page overflow detected: compiled {compile_result.page_count} pages "
            f"for strict 1-page strategy '{target.strategy}'."
        )

    published_pdf_url = compile_result.pdf_path
    if cloudinary_client.is_configured():
        upload_res = cloudinary_client.upload_document(
            compile_result.pdf_path,
            document_type=target.document_type,
            language=target.language,
            public_filename=build_baseline_filename(
                target.strategy, target.language, target.document_type
            ),
        )
        published_pdf_url = upload_res.secure_url
        print(f"☁️ Uploaded PDF to Cloudinary: {published_pdf_url}")

    professional_id = professional_data.get("_id")
    metadata: dict[str, Any] = {
        "professionalId": professional_id,
        "metadata": {
            "generatedAt": datetime.datetime.now(datetime.UTC).isoformat(),
            "targetLanguage": target.language,
            "targetRole": target.role,
            "targetCompany": target.company,
            "targetCountry": target.country,
            "templateUsed": stored_type(target.document_type, target.strategy),
        },
        "finalOutput": {
            "latexPromptContext": document.blueprint,
            "rawLatexCode": compile_result.sanitized_latex,
            "pdfUrl": published_pdf_url,
        },
    }
    if is_one_page_resume(target.document_type, target.strategy):
        metadata["resumeChoice"] = choice_to_store(
            professional_data,
            target.strategy,
            WrittenResume(document.blueprint, compile_result.sanitized_latex, target.language),
            document.entry_ids,
        )
    if target.document_type == "resume":
        inserted_id = db_client.save_resume(metadata)
        print(f"💾 Resume metadata saved to MongoDB with ID: {inserted_id}")
        _maybe_trigger_portfolio_deploy(target.strategy, published_pdf_url)
    else:
        inserted_id = db_client.save_cover_letter(metadata)
        print(f"💾 Cover Letter metadata saved to MongoDB with ID: {inserted_id}")
    application, problem = record_application(
        db_client,
        professional_id=professional_id,
        document_type=target.document_type,
        strategy=read_type(target.strategy),
        record_id=inserted_id,
        company=target.company,
        role=target.role,
        country=target.country,
        context=ApplicationContext(description=run_cfg.job_description),
    )
    if application:
        print(f"📌 Linked to the application with ID: {application.id}")
    elif problem:
        print(f"⚠️ The document is saved, but not its application: {problem}")


def main() -> None:
    """Orchestrate the CLI resume and cover letter generation pipeline."""
    print("🚀 Initializing AI Resume & Cover Letter Architect CLI...\n")
    run_cfg = _parse_run_config()
    _print_run_banner(run_cfg)

    cloudinary_client = CloudinaryClient()
    cleanup_callback = (
        cloudinary_client.delete_document_by_url
        if cloudinary_client.is_configured()
        else None
    )
    db_client = DatabaseClient(cloudinary_cleanup=cleanup_callback)
    professional_data = db_client.get_professional_data()
    if not professional_data:
        print("❌ Error: No professional data found in the database. Cannot proceed.")
        sys.exit(1)

    try:
        document = _generate_cli_outputs(professional_data, run_cfg)
    except EntryChoiceError as exc:
        print(f"❌ Error: {exc}")
        sys.exit(1)
    compiler = PDFCompiler(
        asset_hydrator=(
            (
                lambda names, dest: cloudinary_client.sync_latex_assets(
                    dest, filenames=names
                )
            )
            if cloudinary_client.is_configured()
            else None
        )
    )
    target = run_cfg.target
    compile_result = compiler.compile_detailed(
        document.latex,
        document_type=target.document_type,
        language=target.language,
        role=target.role,
        company=target.company,
        country=target.country,
        strategy=target.strategy,
    )
    _publish_cli_result(
        compile_result=compile_result,
        document=document,
        professional_data=professional_data,
        run_cfg=run_cfg,
        cloudinary_client=cloudinary_client,
        db_client=db_client,
    )


if __name__ == "__main__":
    main()
