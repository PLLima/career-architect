"""
Reasoner Agent module for selecting relevant professional data.
"""

from typing import Any

from src.agents.base import AgentFactory
from src.config import Config, GeminiTierName
from src.prompts.local_prompts import get_local_reasoner_prompt
from src.prompts.reasoner_prompts import get_reasoner_prompt


class ReasonerAgent:
    """
    Agent responsible for reasoning and filtering professional data based on a job description.
    """

    def __init__(
        self,
        model_name: str | None = None,
        think: bool | None = None,
        provider: str | None = None,
        gemini_tier: str | None = None,
    ) -> None:
        self.provider = Config.resolve_provider(provider)
        self.gemini_tier: GeminiTierName = (
            Config.resolve_gemini_tier(gemini_tier)
            if self.provider == "gemini"
            else "paid"
        )
        self.model_name = model_name or Config.get_stage_model(
            self.provider, "reasoner", gemini_tier=self.gemini_tier
        )
        self.think = (
            Config.get_stage_think(self.provider, "reasoner")
            if think is None
            else think
        )
        self.llm = (
            AgentFactory.create_agent(self.provider, gemini_tier=self.gemini_tier)
            if self.provider == "gemini" and self.gemini_tier == "free"
            else AgentFactory.create_agent(self.provider)
        )

    def analyze_and_filter(
        self,
        job_description: str,
        professional_data: dict[str, Any],
        strategy: str = "targeted_resume",
        document_type: str = "resume",
        target_language: str = "en",
        keep_alive: float | str | None = 0,
    ) -> str:
        """
        Analyzes the job description and professional data to filter relevant experiences.
        """
        mode_label = "thinking ON" if self.think else "thinking OFF"
        provider_label = (
            f"{self.provider}:{self.gemini_tier}"
            if self.provider == "gemini" and self.gemini_tier == "free"
            else self.provider
        )
        print(
            f"🧠 STARTING STAGE 1: {self.model_name} "
            f"({provider_label} | Reasoning and Selection | {mode_label})"
        )
        if self.provider == "ollama":
            print(f"Loading {self.model_name} into RAM (This might take a few seconds)...")
            prompt = get_local_reasoner_prompt(
                job_description=job_description,
                professional_data=professional_data,
                strategy=strategy,
                document_type=document_type,
                target_language=target_language,
            )
            filtered_content = self.llm.generate(
                prompt=prompt,
                model_name=self.model_name,
                think=self.think,
                keep_alive=keep_alive,
            )
        else:
            print(f"Sending PII-shielded prompt to {self.model_name} ({provider_label})...")
            prompt = (
                get_local_reasoner_prompt(
                    job_description=job_description,
                    professional_data=professional_data,
                    strategy=strategy,
                    document_type=document_type,
                    target_language=target_language,
                    cloud_quality=True,
                    free_tier_guardrails=self.gemini_tier == "free",
                )
                if Config.COMPACT_CLOUD_PROMPTS
                else get_reasoner_prompt(
                    job_description=job_description,
                    professional_data=professional_data,
                    strategy=strategy,
                    document_type=document_type,
                    target_language=target_language,
                )
            )
            thinking_level = (
                Config.get_reasoner_thinking_level(strategy)
                if self.think
                else None
            )
            filtered_content = self.llm.generate(
                prompt=prompt,
                model_name=self.model_name,
                think=self.think,
                thinking_level=thinking_level,
                keep_alive=keep_alive,
            )

        print(f"\n✅ {self.model_name} summary completed:\n", filtered_content)
        if self.provider == "ollama":
            if keep_alive in (0, 0.0, "0", "0s"):
                print(f"\n🧹 {self.model_name} removed from RAM.\n")
            else:
                print(
                    f"\n♨️ {self.model_name} kept warm in RAM for Stage 2 "
                    f"(keep_alive={keep_alive}).\n"
                )

        return filtered_content

    def translate_blueprint(self, prompt: str, keep_alive: float | str | None = 0) -> str:
        """
        Translate the written parts of a blueprint whose entries are already chosen.

        A short call without extended thinking: it selects nothing.
        """
        print(f"🌍 Translating the blueprint's written parts with {self.model_name}...")
        return self.llm.generate(
            prompt=prompt,
            model_name=self.model_name,
            think=False,
            keep_alive=keep_alive,
        )
