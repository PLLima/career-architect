"""
FastAPI application factory exposing the Document Studio REST and SSE endpoints.
"""

import logging
import os

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response

from src.api.application_routes import register_application_routes
from src.api.company_routes import register_company_routes
from src.api.digest_routes import register_digest_routes
from src.api.github_routes import register_github_routes
from src.api.http_errors import call_with_upstream_error_mapping, describe_error
from src.api.intake_routes import register_intake_routes
from src.api.link_routes import register_link_routes
from src.api.linkedin_routes import register_linkedin_routes
from src.api.local_access import LOCAL_ALLOWED_ORIGINS, LocalAccessMiddleware
from src.api.local_downloads import local_save_errors
from src.api.media_routes import register_media_manager_routes
from src.api.overview_routes import register_overview_routes
from src.api.pipeline_helpers import export_pdf_paths_to_directory
from src.api.profile_routes import register_profile_routes
from src.api.question_suggestions import suggest_earlier_answers
from src.api.safe_to_stop import SafeToStopMiddleware
from src.api.schemas import (
    BlueprintResponse,
    ClarificationCheckRequest,
    ClarificationCheckResponse,
    ClarificationQuestionSchema,
    CompileLatexRequest,
    CompileResponse,
    ExportLocalPdfRequest,
    ExportLocalPdfResponse,
    ExtractFileRequest,
    ExtractFileResponse,
    ExtractJdImageRequest,
    ExtractJdImageResponse,
    FixLatexRequest,
    GenerateLatexRequest,
    GenerateRequest,
    HealthResponse,
    LatexGenerationResponse,
    ResolveStrategyRequest,
    SaveDocumentRequest,
    SaveDocumentResponse,
    StrategyResolutionSchema,
)
from src.api.service import (
    ArtifactNotFoundError,
    DocumentStudioService,
    ProfessionalNotFoundError,
)
from src.api.sse import EventStreamResponse
from src.api.starting_resume_routes import register_starting_resume_routes
from src.utils.attached_files import extract_text_from_uploaded_file
from src.utils.clarification_detector import detect_clarification_questions
from src.utils.github_profile import GitHubProfileClient
from src.utils.pdf_compiler import render_pdf_page_png

logger = logging.getLogger(__name__)


def _register_media_and_save_routes(
    api: FastAPI, studio: DocumentStudioService
) -> None:
    """Register JD extraction, PDF artifact streaming, and persistence routes."""

    @api.post("/api/jd/extract-image", response_model=ExtractJdImageResponse)
    def extract_jd_image(req: ExtractJdImageRequest) -> ExtractJdImageResponse:
        try:
            return call_with_upstream_error_mapping(
                "POST /api/jd/extract-image",
                lambda: studio.extract_jd_from_images(req),
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.post("/api/jd/extract-file", response_model=ExtractFileResponse)
    def extract_jd_file(req: ExtractFileRequest) -> ExtractFileResponse:
        try:
            file = extract_text_from_uploaded_file(req.filename, req.content_base64)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return ExtractFileResponse(
            filename=req.filename,
            text=file.text,
            char_count=len(file.text),
            total_chars=file.total_chars,
        )

    @api.get("/api/artifacts/{artifact_id}/pdf")
    def get_artifact_pdf(
        artifact_id: str, download: bool = False
    ) -> FileResponse:
        try:
            pdf_path = studio.get_artifact_pdf_path(artifact_id)
        except ArtifactNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        if download:
            return FileResponse(
                path=pdf_path,
                media_type="application/pdf",
                filename=os.path.basename(pdf_path),
            )
        return FileResponse(path=pdf_path, media_type="application/pdf")

    @api.post("/api/artifacts/export-local", response_model=ExportLocalPdfResponse)
    def export_artifacts_local(
        req: ExportLocalPdfRequest,
    ) -> ExportLocalPdfResponse:
        try:
            pdf_paths = [
                studio.get_artifact_pdf_path(aid) for aid in req.artifact_ids
            ]
        except ArtifactNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        with local_save_errors():
            dest_dir, saved_files = export_pdf_paths_to_directory(
                pdf_paths, req.destination_dir
            )
        return ExportLocalPdfResponse(
            destination_dir=dest_dir,
            saved_files=saved_files,
            count=len(saved_files),
        )

    @api.get("/api/artifacts/{artifact_id}/pages/{page_number}.png")
    def get_artifact_page_png(
        artifact_id: str, page_number: int, dpi: int = 150
    ) -> Response:
        try:
            pdf_path = studio.get_artifact_pdf_path(artifact_id)
        except ArtifactNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        try:
            png_bytes = render_pdf_page_png(pdf_path, page_number, dpi=dpi)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except (IndexError, FileNotFoundError) as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except RuntimeError as exc:
            raise HTTPException(status_code=501, detail=str(exc)) from exc
        return Response(
            content=png_bytes,
            media_type="image/png",
            headers={"Cache-Control": "no-store"},
        )

    @api.post("/api/documents/save", response_model=SaveDocumentResponse)
    def save_document(req: SaveDocumentRequest) -> SaveDocumentResponse:
        try:
            return studio.save_document(req)
        except ArtifactNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc


def create_app(
    service: DocumentStudioService | None = None,
    github_client: GitHubProfileClient | None = None,
) -> FastAPI:
    """Create and configure a FastAPI instance wired to DocumentStudioService."""
    studio = service if service is not None else DocumentStudioService()

    api = FastAPI(
        title="Career Architect API",
        version="3.3.1",
        description=(
            "Local FastAPI backend providing two-stage LLM generation, LaTeX "
            "compilation diagnostics, PDF preview streaming, and MongoDB/Cloudinary persistence."
        ),
    )

    api.add_middleware(SafeToStopMiddleware)
    api.add_middleware(
        CORSMiddleware,
        allow_origins=LOCAL_ALLOWED_ORIGINS,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    # Added last, so it runs first.
    api.add_middleware(LocalAccessMiddleware)

    @api.exception_handler(Exception)
    async def unhandled_exception_handler(
        request: Request, exc: Exception
    ) -> JSONResponse:
        logger.exception(
            "Unhandled API error on %s %s", request.method, request.url.path
        )
        headers: dict[str, str] = {}
        origin = request.headers.get("origin")
        if origin and origin in LOCAL_ALLOWED_ORIGINS:
            headers["Access-Control-Allow-Origin"] = origin
            headers["Vary"] = "Origin"
        return JSONResponse(
            status_code=500,
            content={"detail": describe_error(exc)},
            headers=headers,
        )

    @api.get("/api/health", response_model=HealthResponse)
    def health_check(probe: bool = False) -> HealthResponse:
        return studio.get_health(live_probe=probe)

    @api.post("/api/strategy/resolve", response_model=StrategyResolutionSchema)
    def resolve_strategy(req: ResolveStrategyRequest) -> StrategyResolutionSchema:
        return call_with_upstream_error_mapping(
            "POST /api/strategy/resolve", lambda: studio.resolve_strategy(req)
        )

    @api.post("/api/pipeline/clarify", response_model=ClarificationCheckResponse)
    def check_clarifications(
        req: ClarificationCheckRequest,
    ) -> ClarificationCheckResponse:
        prof_doc = studio.get_professional_snapshot(req.professional_id)
        questions = detect_clarification_questions(
            role=req.role,
            company=req.company,
            country=req.country,
            job_description=req.job_description,
            document_type=req.document_type,
            document_mode=req.document_mode,
            strategy=req.strategy,
            professional_data=prof_doc,
        )
        questions = suggest_earlier_answers(studio, req, questions, prof_doc)
        return ClarificationCheckResponse(
            questions=[
                ClarificationQuestionSchema(
                    id=q.id,
                    label=q.label,
                    question=q.question,
                    placeholder=q.placeholder,
                    suggested_default=q.suggested_default,
                    suggestion_source=q.suggestion_source,
                    multiline=q.multiline,
                )
                for q in questions
            ]
        )

    @api.post("/api/pipeline/blueprint", response_model=BlueprintResponse)
    def generate_blueprint(req: GenerateRequest) -> BlueprintResponse:
        try:
            return call_with_upstream_error_mapping(
                "POST /api/pipeline/blueprint",
                lambda: studio.run_stage1_blueprint(req),
            )
        except ProfessionalNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.post("/api/pipeline/latex", response_model=LatexGenerationResponse)
    def generate_latex(req: GenerateLatexRequest) -> LatexGenerationResponse:
        try:
            return call_with_upstream_error_mapping(
                "POST /api/pipeline/latex",
                lambda: studio.run_stage2_latex(req),
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.post("/api/pipeline/latex/stream")
    def stream_latex(req: GenerateLatexRequest) -> EventStreamResponse:
        return EventStreamResponse(studio.stream_stage2_latex(req))

    @api.post("/api/pipeline/stream")
    def stream_pipeline(req: GenerateRequest) -> EventStreamResponse:
        return EventStreamResponse(studio.stream_full_pipeline(req))

    @api.post("/api/latex/compile", response_model=CompileResponse)
    def compile_latex(req: CompileLatexRequest) -> CompileResponse:
        return studio.compile_latex(req)

    @api.post("/api/latex/fix", response_model=LatexGenerationResponse)
    def fix_latex(req: FixLatexRequest) -> LatexGenerationResponse:
        try:
            return call_with_upstream_error_mapping(
                "POST /api/latex/fix", lambda: studio.fix_latex(req)
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    _register_media_and_save_routes(api, studio)
    register_profile_routes(api, studio)
    register_application_routes(api, studio)
    register_overview_routes(api, studio)
    register_company_routes(api, studio)
    register_digest_routes(api, studio)
    register_starting_resume_routes(api, studio)
    register_media_manager_routes(api, studio)
    register_intake_routes(api, studio)
    register_github_routes(api, studio, github_client)
    register_linkedin_routes(api, studio)
    register_link_routes(api)

    return api


app = create_app()
