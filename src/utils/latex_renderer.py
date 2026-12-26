"""
Prints a resume's content as LaTeX, without a model.

The Master CV and the one-page resumes share these sections; `_PageStyle` holds the few
things that differ, such as the space a list takes and where a page may break.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from src.utils.latex_formatting import (
    format_black_link,
    get_locale_bundle,
    markdown_to_latex_inline,
    plain_to_latex,
)
from src.utils.latex_scaffold import (
    build_local_latex_scaffold,
    escape_latex_url,
    normalize_https_url,
)
from src.utils.resume_content import (
    LabeledLine,
    ResumeContent,
    ResumeEntry,
    ResumeSection,
    build_master_content,
)
from src.utils.skill_sorter import normalize_language_code

# The summary's first line steps in, but for the networking handout, which opens flush left.
_SUMMARY_INDENT = r"\noindent\hspace*{1.2em}"
_WORK_SECTIONS = frozenset({"projects", "experiences"})
_FOOTNOTE_STRATEGIES = frozenset({"targeted_resume", "generalist_online_resume"})


@dataclass(frozen=True)
class _PageStyle:
    """How tight a document is, and whether its entries may move to a next page."""

    bullet_options: str = ""
    line_options: str = ""
    project_space: str = "0.9mm"
    has_more_pages: bool = False
    # A Master CV says its interests in one line.
    joins_interests: bool = False


_MASTER = _PageStyle(has_more_pages=True, joins_interests=True)
_ONE_PAGE = _PageStyle(
    bullet_options=(
        r"[leftmargin=0.22in, label=\textbullet, topsep=1pt, partopsep=0pt, itemsep=0.5pt, "
        "parsep=0pt]"
    ),
    line_options="[leftmargin=0pt, label={}, topsep=1.5pt, partopsep=0pt, itemsep=1pt, parsep=0pt]",
    project_space="0.7mm",
)


@dataclass(frozen=True)
class _Printer:
    """Writes the sections of one document."""

    content: ResumeContent
    style: _PageStyle
    github_url: str = ""

    def _plain(self, text: str) -> str:
        return plain_to_latex(text, language=self.content.language)

    def _prose(self, text: str) -> str:
        return markdown_to_latex_inline(text, language=self.content.language)

    def _title(self, entry: ResumeEntry) -> str:
        return format_black_link(entry.title, entry.url, language=self.content.language)

    def _needspace(self, height: str) -> list[str]:
        return [rf"\needspace{{{height}}}"] if self.style.has_more_pages else []

    def _summary(self, section: ResumeSection) -> list[str]:
        is_handout = self.content.strategy == "networking_resume"
        paragraphs = [self._prose(text) for text in section.paragraphs]
        if section.headline:
            pitch = " \\\\\n" + paragraphs[0] if paragraphs else ""
            paragraphs[:1] = [rf"\noindent\textbf{{{self._prose(section.headline)}}}{pitch}"]
        elif paragraphs:
            start = r"\noindent " if is_handout else _SUMMARY_INDENT
            paragraphs[0] = f"{start}{paragraphs[0]}"
        return ["\n\n".join(paragraphs)]

    def _bullets(self, entry: ResumeEntry) -> list[str]:
        if not entry.bullets:
            return []
        items = [f"  \\item {self._prose(bullet)}" for bullet in entry.bullets]
        return [rf"\begin{{itemize}}{self.style.bullet_options}", *items, r"\end{itemize}"]

    def _entry(self, entry: ResumeEntry) -> list[str]:
        date = self._plain(entry.date)
        title = self._title(entry)
        if entry.role or entry.place:
            heading = (
                rf"\resumeExperience{{{title}}}{{{self._plain(entry.place)}}}"
                rf"{{{self._plain(entry.role)}}}{{{date}}}"
            )
        else:
            space = self.style.project_space
            heading = rf"\par\vspace{{{space}}}\resumeDatedLine{{{title}}}{{{date}}}"
        return [*self._needspace("5em"), heading, *self._bullets(entry)]

    def _achievement(self, entry: ResumeEntry) -> str:
        parts = [self._title(entry)]
        if entry.role:
            parts.append(rf"\textit{{{self._plain(entry.role)}}}")
        if entry.place:
            parts.append(self._plain(entry.place))
        shown = r" \textbar\ ".join(parts)
        return rf"\resumeAchievement{{{shown}}}{{{self._plain(entry.date)}}}"

    def _labeled(self, line: LabeledLine) -> str:
        text = self._prose(line.text)
        if not line.label:
            return text
        colon = get_locale_bundle(self.content.language).colon if text else ""
        return rf"\textbf{{{self._plain(line.label + colon)}}} {text}".rstrip()

    def _lines(self, section: ResumeSection) -> list[str]:
        lines = [self._labeled(line) for line in section.lines]
        if section.name == "interests" and self.style.joins_interests:
            return [r" \textbar\ ".join(lines)]
        items = [f"  \\item {line}" for line in lines]
        return [rf"\begin{{itemize}}{self.style.line_options}", *items, r"\end{itemize}"]

    def _footnote(self) -> list[str]:
        """Where the other projects are, under those of a resume that people read online."""
        if self.content.strategy not in _FOOTNOTE_STRATEGIES or not self.github_url:
            return []
        prefix, link = get_locale_bundle(self.content.language).footnote
        address = escape_latex_url(self.github_url)
        text = rf"{prefix}\href{{{address}}}{{{link}}}."
        styled = rf"\textit{{\footnotesize {text}}}\par\vspace{{-1mm}}"
        return [r"\par\vspace{0.5mm}\noindent\hfill" + styled]

    def section(self, section: ResumeSection) -> str:
        """One section under its title."""
        if section.name == "summary":
            body = self._summary(section)
        elif section.lines:
            body = self._lines(section)
        elif section.name == "achievements":
            body = [self._achievement(entry) for entry in section.entries]
        else:
            body = [line for entry in section.entries for line in self._entry(entry)]
            body += self._footnote() if section.name == "projects" else []
        height = "6em" if section.name in {"summary", "interests"} else "8em"
        title = rf"\section{{{self._plain(section.title)}}}"
        return "\n".join([*self._needspace(height), title, *body])


def _github_url(sanitized: dict[str, Any]) -> str:
    contact = sanitized.get("contact")
    address = contact.get("github") if isinstance(contact, dict) else ""
    return normalize_https_url(str(address or ""))[0]


def render_resume(
    content: ResumeContent,
    sanitized: dict[str, Any],
    *,
    cultural_standard: str | None = None,
    profile_photo_filename: str | None = None,
) -> str:
    """
    The whole LaTeX document of a resume: its content under the profile's own name and
    contact details.
    """
    scaffold = build_local_latex_scaffold(
        sanitized,
        strategy=content.strategy,
        document_type="resume",
        target_language=content.language,
        cultural_standard=cultural_standard,
        profile_photo_filename=profile_photo_filename,
    )
    style = _MASTER if content.strategy == "master_cv" else _ONE_PAGE
    printer = _Printer(content, style, _github_url(sanitized))
    body = "\n\n".join(printer.section(section) for section in content.sections)
    return f"{scaffold.prefix}\n\n{body}\n\n{scaffold.suffix}\n"


def render_deterministic_master_cv(
    sanitized_data: dict[str, Any],
    language: str = "en",
    *,
    profile_photo_filename: str | None = None,
) -> str:
    """The complete, multi-page Master CV, straight from the Career Database."""
    return render_resume(
        build_master_content(sanitized_data, language),
        sanitized_data,
        profile_photo_filename=profile_photo_filename,
    )


def build_deterministic_master_cv_blueprint(sanitized_data: dict[str, Any], language: str) -> str:
    """Build a concise manifest shown in Stage 1 tab for deterministic Master CVs."""
    norm_lang = normalize_language_code(language).upper()
    counts = {
        "Education": len(sanitized_data.get("education") or []),
        "Projects": len(sanitized_data.get("projects") or []),
        "Experiences": len(sanitized_data.get("experiences") or []),
        "Volunteering": len(sanitized_data.get("volunteering") or []),
        "Achievements": len(sanitized_data.get("achievements") or []),
        "Interests": len(sanitized_data.get("interests") or []),
    }
    summary_items = ", ".join(f"{k}: {v}" for k, v in counts.items())
    return (
        f"### Deterministic Master CV ({norm_lang})\n\n"
        "Assembled directly from sanitized MongoDB records using the deterministic "
        "JSON-to-LaTeX template engine (**0 AI tokens**, zero content filtering).\n\n"
        f"- **Included records:** {summary_items}\n"
        "- **Ordering:** Anti-chronological entries, NFKD-sorted skills (Hard + Soft separated)\n"
        "- **Typography:** Verified contact links, localized dates, and "
        "`\\needspace` page-break protection"
    )
