"""
Coder Agent module for generating LaTeX code.
"""

from src.agents.base import StageAgent
from src.config import Config, StageName
from src.prompts.coder_prompts import get_coder_prompt, get_coder_retry_prompt
from src.prompts.letter_editor_prompt import get_letter_editor_prompt
from src.prompts.local_prompts import (
    get_local_coder_prompt,
    get_local_coder_retry_prompt,
)


class CoderAgent(StageAgent):
    """
    Agent responsible for generating and repairing LaTeX code based on filtered data.
    """

    stage: StageName = "coder"

    def generate_latex(
        self,
        filtered_content: str,
        document_type: str = "resume",
        strategy: str = "targeted_resume",
        profile_photo_filename: str | None = None,
        target_language: str = "en",
        keep_alive: float | str | None = 0,
        *,
        cultural_standard: str | None = None,
        use_local_scaffold: bool = False,
    ) -> str:
        """
        Generates LaTeX code based on the filtered professional data.
        """
        print(
            f"👨‍💻 STARTING STAGE 2: {self.model_name} "
            f"({self.provider_label} | LaTeX Generation | {self.mode_label})"
        )
        print(f"Preparing {self.model_name} for LaTeX generation...")

        if self.provider == "ollama":
            prompt = get_local_coder_prompt(
                filtered_content=filtered_content,
                document_type=document_type,
                strategy=strategy,
                target_language=target_language,
                cultural_standard=cultural_standard,
                use_scaffold=use_local_scaffold,
            )
        elif use_local_scaffold or Config.COMPACT_CLOUD_PROMPTS:
            prompt = get_local_coder_prompt(
                filtered_content=filtered_content,
                document_type=document_type,
                strategy=strategy,
                target_language=target_language,
                cultural_standard=cultural_standard,
                use_scaffold=use_local_scaffold,
                cloud_quality=True,
                free_tier_guardrails=self.gemini_tier == "free",
            )
        else:
            prompt = get_coder_prompt(
                filtered_content=filtered_content,
                document_type=document_type,
                strategy=strategy,
                profile_photo_filename=profile_photo_filename,
                target_language=target_language,
            )

        final_latex = self.llm.generate(
            prompt=prompt,
            model_name=self.model_name,
            think=self.think,
            keep_alive=keep_alive,
        )

        print(f"\n✅ {self.model_name} LaTeX generation completed.")
        if self.provider == "ollama":
            if keep_alive in (0, 0.0, "0", "0s"):
                print(f"\n🧹 {self.model_name} removed from RAM. Process Finished.")
            else:
                print(
                    f"\n♨️ {self.model_name} kept warm in RAM "
                    f"(keep_alive={keep_alive}). Process Finished."
                )

        return final_latex

    def fix_latex(
        self,
        broken_latex: str,
        error_feedback: str,
        document_type: str = "resume",
        strategy: str = "targeted_resume",
        profile_photo_filename: str | None = None,
        target_language: str = "en",
        page_count: int | None = None,
        keep_alive: float | str | None = 0,
    ) -> str:
        """
        Repairs LaTeX compilation errors or page-overflow issues using compiler feedback.
        """
        print(
            f"🛠️ STARTING LATEX REPAIR: {self.model_name} "
            f"({self.provider_label} | {self.mode_label})"
        )

        if self.provider == "ollama" or Config.COMPACT_CLOUD_PROMPTS:
            prompt = get_local_coder_retry_prompt(
                broken_latex=broken_latex,
                error_feedback=error_feedback,
                document_type=document_type,
                strategy=strategy,
                target_language=target_language,
                page_count=page_count,
            )
        else:
            prompt = get_coder_retry_prompt(
                broken_latex=broken_latex,
                error_feedback=error_feedback,
                document_type=document_type,
                strategy=strategy,
                profile_photo_filename=profile_photo_filename,
                target_language=target_language,
                page_count=page_count,
            )

        repaired_latex = self.llm.generate(
            prompt=prompt,
            model_name=self.model_name,
            think=self.think,
            keep_alive=keep_alive,
        )

        print(f"\n✅ {self.model_name} LaTeX repair completed.")
        return repaired_latex

    def edit_letter(self, paragraphs: str, target_language: str = "en", records: str = "") -> str:
        """
        Corrects the wording of a finished letter's numbered paragraphs, and the facts that
        it ties together and the `records` keep apart.
        """
        print(f"✏️ STARTING LETTER EDIT: {self.model_name}")
        return self.llm.generate(
            prompt=get_letter_editor_prompt(paragraphs, target_language, records),
            model_name=self.model_name,
            thinking_level="medium",
        )
