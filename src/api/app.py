"""
FastAPI application factory exposing the Document Studio REST and SSE endpoints.
"""

import logging
import os
from collections.abc import Callable

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse

from src.api.deterministic_pipeline import register_deterministic_latex_routes
from src.api.media_routes import register_media_manager_routes
from src.api.pipeline_helpers import export_pdf_paths_to_directory
from src.api.profile_routes import register_profile_routes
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
from src.utils.clarification_detector import detect_clarification_questions
from src.utils.networking_context import extract_text_from_uploaded_file
from src.utils.pdf_compiler import render_pdf_page_png

logger = logging.getLogger(__name__)

LOCAL_ALLOWED_ORIGINS: list[str] = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:1420",
    "http://127.0.0.1:1420",
    "tauri://localhost",
    "http://tauri.localhost",
    "https://tauri.localhost",
]


_UPSTREAM_HTTP_STATUS_CODES = frozenset({429, 502, 503, 504})


def _call_with_upstream_error_mapping[T](
    route_label: str, fn: Callable[[], T]
) -> T:
    """Translate upstream 429/502/503/504 API errors into clean HTTPException responses."""
    try:
        return fn()
    except Exception as exc:  # pylint: disable=broad-exception-caught
        raw_code = getattr(exc, "code", None) or getattr(exc, "status_code", None)
        if isinstance(raw_code, int) and raw_code in _UPSTREAM_HTTP_STATUS_CODES:
            logger.warning(
                "Upstream provider error (%s) on %s: %s", raw_code, route_label, exc
            )
            raise HTTPException(
                status_code=raw_code, detail=f"{type(exc).__name__}: {exc}"
            ) from exc
        raise


def _register_media_and_save_routes(
    api: FastAPI, studio: DocumentStudioService
) -> None:
    """Register JD extraction, PDF artifact streaming, and persistence routes."""

    @api.post("/api/jd/extract-image", response_model=ExtractJdImageResponse)
    def extract_jd_image(req: ExtractJdImageRequest) -> ExtractJdImageResponse:
        try:
            return _call_with_upstream_error_mapping(
                "POST /api/jd/extract-image",
                lambda: studio.extract_jd_from_images(req),
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.post("/api/jd/extract-file", response_model=ExtractFileResponse)
    def extract_jd_file(req: ExtractFileRequest) -> ExtractFileResponse:
        try:
            text = extract_text_from_uploaded_file(req.filename, req.content_base64)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        return ExtractFileResponse(
            filename=req.filename,
            text=text,
            char_count=len(text),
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
        try:
            dest_dir, saved_files = export_pdf_paths_to_directory(
                pdf_paths, req.destination_dir
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except OSError as exc:
            raise HTTPException(
                status_code=500, detail=f"Failed to save PDFs locally: {exc}"
            ) from exc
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


def create_app(service: DocumentStudioService | None = None) -> FastAPI:
    """Create and configure a FastAPI instance wired to DocumentStudioService."""
    studio = service if service is not None else DocumentStudioService()

    api = FastAPI(
        title="Career Architect API",
        version="1.1.0",
        description=(
            "Local FastAPI backend providing two-stage LLM generation, LaTeX "
            "compilation diagnostics, PDF preview streaming, and MongoDB/Cloudinary persistence."
        ),
    )

    api.add_middleware(
        CORSMiddleware,
        allow_origins=LOCAL_ALLOWED_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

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
            headers["Access-Control-Allow-Credentials"] = "true"
            headers["Vary"] = "Origin"
        return JSONResponse(
            status_code=500,
            content={"detail": f"{type(exc).__name__}: {exc}"},
            headers=headers,
        )

    @api.get("/api/health", response_model=HealthResponse)
    def health_check(probe: bool = False) -> HealthResponse:
        return studio.get_health(live_probe=probe)

    @api.post("/api/strategy/resolve", response_model=StrategyResolutionSchema)
    def resolve_strategy(req: ResolveStrategyRequest) -> StrategyResolutionSchema:
        return _call_with_upstream_error_mapping(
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
        return ClarificationCheckResponse(
            questions=[
                ClarificationQuestionSchema(
                    id=q.id,
                    label=q.label,
                    question=q.question,
                    placeholder=q.placeholder,
                    suggested_default=q.suggested_default,
                    multiline=q.multiline,
                )
                for q in questions
            ]
        )

    @api.post("/api/pipeline/blueprint", response_model=BlueprintResponse)
    def generate_blueprint(req: GenerateRequest) -> BlueprintResponse:
        try:
            return _call_with_upstream_error_mapping(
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
            return _call_with_upstream_error_mapping(
                "POST /api/pipeline/latex",
                lambda: studio.run_stage2_latex(req),
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @api.post("/api/pipeline/latex/stream")
    def stream_latex(req: GenerateLatexRequest) -> StreamingResponse:
        return StreamingResponse(
            studio.stream_stage2_latex(req),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    @api.post("/api/pipeline/stream")
    def stream_pipeline(req: GenerateRequest) -> StreamingResponse:
        return StreamingResponse(
            studio.stream_full_pipeline(req),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "X-Accel-Buffering": "no",
            },
        )

    @api.post("/api/latex/compile", response_model=CompileResponse)
    def compile_latex(req: CompileLatexRequest) -> CompileResponse:
        return studio.compile_latex(req)

    @api.post("/api/latex/fix", response_model=LatexGenerationResponse)
    def fix_latex(req: FixLatexRequest) -> LatexGenerationResponse:
        try:
            return _call_with_upstream_error_mapping(
                "POST /api/latex/fix", lambda: studio.fix_latex(req)
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    _register_media_and_save_routes(api, studio)
    register_profile_routes(api, studio)
    register_deterministic_latex_routes(api, studio)
    register_media_manager_routes(api, studio)

    return api


app = create_app()


if __name__ == "__main__":
    uvicorn.run("src.api.app:app", host="127.0.0.1", port=8000, reload=False)
