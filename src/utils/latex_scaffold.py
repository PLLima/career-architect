"""
Deterministic LaTeX preamble, verified candidate header scaffold, and assembly
helpers used by Stage 2 generation (always for Local Ollama, and by default for
Cloud Gemini when `USE_LATEX_SCAFFOLD=True`).

Offloads boilerplate preamble, crimson visual identity, TikZ circular photo
layout, PDF metadata hygiene, and verified contact headers from LLMs so Stage 2
focuses exclusively on structured body sections — saving expensive Cloud output
tokens while keeping small local models well within bounded context windows.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date
from typing import Any

from src.agents.base import strip_thinking_blocks
from src.prompts.strategy_rules import (
    get_default_profile_photo,
    resolve_cultural_standard,
)
from src.utils.local_time import ENGLISH_MONTHS, local_now
from src.utils.skill_sorter import normalize_language_code

_FR_MONTHS: tuple[str, ...] = (
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
)
_PT_MONTHS: tuple[str, ...] = (
    "janeiro",
    "fevereiro",
    "março",
    "abril",
    "maio",
    "junho",
    "julho",
    "agosto",
    "setembro",
    "outubro",
    "novembro",
    "dezembro",
)

_MONTH_NAMES = "|".join((*ENGLISH_MONTHS, *_FR_MONTHS, *_PT_MONTHS))
# A line that holds only a letter's date, with or without a city: "Paris, le 22 décembre 2026"
_LETTER_DATE_RE = re.compile(
    r"(?:[^\W\d][^\d,]{0,40},\s*)?(?:le\s+)?"
    rf"(?:\\today|(?:{_MONTH_NAMES})\s+\d{{1,2}}(?:st|nd|rd|th)?,?\s+\d{{4}}"
    rf"|\d{{1,2}}(?:er|º)?\s+(?:de\s+)?(?:{_MONTH_NAMES})\s+(?:de\s+)?\d{{4}})\.?",
    re.IGNORECASE,
)
_LAYOUT_COMMAND_RE = re.compile(
    r"\\(?:begin|end|vspace\*?|hspace\*?|textcolor)\{[^}]*\}"
    r"|\\\\(?:\[[^\]]*\])?|\\(?!today)[a-zA-Z]+\*?|[{}]"
)
_VERTICAL_SPACE_RE = re.compile(r"\s*(?:\\vspace\*?\{[^}]*\}\s*)?")
_LETTER_OPENING_MAX_LINE = 60

_CODE_FENCE_RE = re.compile(
    r"^```(?:latex|tex)?\s*\n(.*?)\n?```$", re.IGNORECASE | re.DOTALL
)
_BEGIN_DOC_RE = re.compile(r"\\begin\{document\}", re.IGNORECASE)
_END_DOC_RE = re.compile(r"\\end\{document\}.*$", re.IGNORECASE | re.DOTALL)
_LEADING_DOC_DIRECTIVES_RE = re.compile(
    r"^(?:\s*(?:\\pagestyle\{[^}]*\}|\\footnotesize|\\small|\\normalsize|\\noindent)\s*)+",
    re.MULTILINE,
)
_INTERNAL_TAG_RE = re.compile(
    r"\s*\[(?:TARGET MATCH|SECONDARY ENTRY)\]\s*", re.IGNORECASE
)
_WHY_TOOLTIP_RE = re.compile(
    r'\s*\[Why\?\]\(#why(?:\s+"[^"]*")?\)', re.IGNORECASE
)
_MD_SECTION_LINE_RE = re.compile(
    r"^\s*(?:#{1,3}\s+|\*\*)([A-Za-zÀ-ÿ][^*\n{}]{2,60}?)(?:\*\*)?\s*$"
)
_MD_BOLD_RE = re.compile(r"\*\*([^*\n]+?)\*\*")
_UNESCAPED_AMP_RE = re.compile(r"(?<!\\)&")
_UNESCAPED_HASH_RE = re.compile(r"(?<!\\)#(?![1-9])")
_ACHIEVEMENT_HFILL_DATE_RE = re.compile(
    r"\\hfill\s*\\textcolor\{darkgray\}\{\\mbox\{([^}]+)\}\}(?:\s*\\par)?"
)
_BLOCK_BOUNDARY_RE = re.compile(
    r"^\s*(?:\\section\b|\\needspace\b|\\resumeExperience\b|\\resumeAchievement\b|\\par\\vspace\b)"
)
_LATEX_ESCAPE_MAP: dict[str, str] = {
    "\\": r"\textbackslash{}",
    "&": r"\&",
    "%": r"\%",
    "$": r"\$",
    "#": r"\#",
    "_": r"\_",
    "{": r"\{",
    "}": r"\}",
    "~": r"\textasciitilde{}",
    "^": r"\textasciicircum{}",
}
# Typed characters with a plain equal: no pdflatex font has them, or they break its lines.
TYPED_CHARACTERS = str.maketrans(
    {
        "\u2011": "-", "\u00a0": "~", "\u202f": "~", "\u200b": "", "\ufeff": "",
        "\u2002": " ", "\u2003": " ", "\u2009": r"\,",
    }
)
# Signs that only math fonts have.
_MATH_SIGNS: dict[str, str] = {
    "→": "rightarrow", "←": "leftarrow", "↔": "leftrightarrow", "⇒": "Rightarrow",
    "⇐": "Leftarrow", "⇔": "Leftrightarrow", "≥": "geq", "≤": "leq", "≠": "neq", "≈": "approx",
    "∞": "infty", "√": "surd", "∑": "sum", "Δ": "Delta", "∆": "Delta", "Σ": "Sigma", "Ω": "Omega",
    "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "ε": "varepsilon", "θ": "theta",
    "λ": "lambda", "μ": "mu", "π": "pi", "σ": "sigma", "φ": "varphi", "ω": "omega",
}
_PRINTABLE_CHARACTERS = {
    **TYPED_CHARACTERS,
    **str.maketrans({sign: rf"$\{name}$" for sign, name in _MATH_SIGNS.items()} | {"−": "$-$"}),
}
_LATEX_ESCAPE_RE = re.compile(
    "|".join(re.escape(ch) for ch in _LATEX_ESCAPE_MAP)
)


def format_localized_full_date(language: str, target_date: date | None = None) -> str:
    """Format a full localized letter date (e.g. `December 10, 2026`)."""
    today = (
        target_date
        if target_date is not None
        else local_now().date()
    )
    norm = normalize_language_code(language)
    if norm == "fr":
        day_str = "1er" if today.day == 1 else str(today.day)
        return f"{day_str} {_FR_MONTHS[today.month - 1]} {today.year}"
    if norm == "pt-br":
        return f"{today.day} de {_PT_MONTHS[today.month - 1]} de {today.year}"
    return f"{ENGLISH_MONTHS[today.month - 1]} {today.day}, {today.year}"


def normalize_https_url(raw: str) -> tuple[str, str]:
    """Return `(full_https_url, clean_display_label)` for header hyperlinks."""
    cleaned = raw.strip()
    if not cleaned:
        return ("", "")
    full_url = (
        cleaned
        if cleaned.startswith(("https://", "http://"))
        else f"https://{cleaned.lstrip('/')}"
    )
    display = full_url
    for prefix in ("https://www.", "http://www.", "https://", "http://"):
        if display.lower().startswith(prefix):
            prefix_len = len(prefix)
            display = display[prefix_len:]
            break
    display = display.rstrip("/")
    return (full_url, display)


def extract_localized_str(value: Any, language: str) -> str:
    """Extract a single trimmed localized string matching `language` with EN fallback."""
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, dict):
        norm = normalize_language_code(language)
        for key in (norm, norm.split("-", 1)[0], "en"):
            candidate = value.get(key)
            if isinstance(candidate, str) and candidate.strip():
                return candidate.strip()
        for candidate in value.values():
            if isinstance(candidate, str) and candidate.strip():
                return candidate.strip()
    return ""


def escape_latex_text(text: str) -> str:
    """
    Escape LaTeX special characters in verified plain text, and write the characters that
    pdflatex cannot print (a non-breaking hyphen, an arrow) as commands that it can.
    """
    escaped = _LATEX_ESCAPE_RE.sub(lambda m: _LATEX_ESCAPE_MAP[m.group(0)], text)
    return escaped.translate(_PRINTABLE_CHARACTERS)


def escape_latex_url(url: str) -> str:
    """Escape characters (`%`, `#`) that break `\\href` URL arguments in LaTeX."""
    return url.replace("%", r"\%").replace("#", r"\#")


# A record: the frame of a document and what it was built for.
@dataclass(frozen=True)
class LocalLatexScaffold:  # pylint: disable=too-many-instance-attributes
    """Deterministic gold-standard LaTeX document wrapper for Local Mode Coder output."""

    prefix: str
    suffix: str
    document_type: str
    strategy: str
    language: str
    cultural_standard: str
    includes_photo: bool
    candidate_name: str


def _resolve_scaffold_photo(
    *,
    document_type: str,
    strategy: str,
    cultural_standard: str | None,
    profile_photo_filename: str | None,
) -> str | None:
    if document_type == "cover_letter":
        return None
    if profile_photo_filename is not None:
        cleaned = profile_photo_filename.strip()
        if not cleaned or cleaned.upper().startswith("NONE"):
            return None
        return cleaned
    if strategy == "master_cv":
        return get_default_profile_photo("master_cv", "resume") or "ProfilePhoto.jpg"
    if cultural_standard == "anglo_saxon":
        return None
    return get_default_profile_photo(strategy, document_type)


def _build_babel_block(language: str) -> str:
    norm = normalize_language_code(language)
    if norm == "fr":
        return (
            r"\IfFileExists{french.ldf}{%" + "\n"
            r"  \usepackage[french]{babel}%" + "\n"
            r"  \frenchbsetup{StandardItemLabels=true}%" + "\n"
            r"}{}"
        )
    if norm == "pt-br":
        return (
            r"\IfFileExists{brazil.ldf}{%" + "\n"
            r"  \usepackage[brazil]{babel}%" + "\n"
            r"}{}"
        )
    return ""


def _build_fontawesome_block() -> str:
    return (
        r"\IfFileExists{fontawesome5.sty}{%" + "\n"
        r"  \usepackage{fontawesome5}%" + "\n"
        r"}{%" + "\n"
        r"  \makeatletter" + "\n"
        r"  \newcommand{\faMapMarker}{\@ifstar{}{}}" + "\n"
        r"  \makeatother" + "\n"
        r"  \newcommand{\faPhone}{}" + "\n"
        r"  \newcommand{\faEnvelope}{}" + "\n"
        r"  \newcommand{\faGlobe}{}" + "\n"
        r"  \newcommand{\faLinkedin}{}" + "\n"
        r"  \newcommand{\faGithub}{}" + "\n"
        r"}"
    )


def _extract_contact_lines(
    sanitized_data: dict[str, Any] | None,
    *,
    strategy: str,
    language: str,
    use_icons: bool,
) -> tuple[str, list[str], list[str]]:
    if not isinstance(sanitized_data, dict):
        return ("", [], [])

    name = str(sanitized_data.get("name") or "").strip()
    location = extract_localized_str(sanitized_data.get("location"), language)
    raw_contact = sanitized_data.get("contact")
    contact = raw_contact if isinstance(raw_contact, dict) else {}

    line1: list[str] = []
    if location:
        loc_tex = escape_latex_text(location)
        line1.append(rf"\faMapMarker*\ {loc_tex}" if use_icons else loc_tex)

    raw_phone = str(contact.get("phone") or "").strip()
    if raw_phone and strategy != "generalist_online_resume":
        phone_tex = escape_latex_text(raw_phone)
        line1.append(rf"\faPhone\ {phone_tex}" if use_icons else phone_tex)

    raw_email = str(contact.get("email") or "").strip()
    if raw_email:
        email_url = escape_latex_url(raw_email)
        email_tex = escape_latex_text(raw_email)
        href = rf"\href{{mailto:{email_url}}}{{{email_tex}}}"
        line1.append(rf"\faEnvelope\ {href}" if use_icons else href)

    line2: list[str] = []
    icon_by_key = {
        "linkedin": r"\faLinkedin",
        "github": r"\faGithub",
        "website": r"\faGlobe",
    }
    for key in ("linkedin", "github", "website"):
        raw_url = str(contact.get(key) or "").strip()
        if not raw_url:
            continue
        full_url, display = normalize_https_url(raw_url)
        if not full_url:
            continue
        href = rf"\href{{{escape_latex_url(full_url)}}}{{{escape_latex_text(display)}}}"
        line2.append(rf"{icon_by_key[key]}\ {href}" if use_icons else href)

    return (name, line1, line2)


def _build_centered_header(
    name: str, line1: list[str], line2: list[str], *, cover_letter: bool
) -> str:
    if not name:
        return ""
    sep = r" \quad \textbar \quad "
    rows = [rf"{{\huge \textbf{{{escape_latex_text(name)}}}}}"]
    if line1:
        rows.append(rf"\vspace{{1mm}}\textcolor{{darkgray}}{{{sep.join(line1)}}}")
    if line2:
        rows.append(rf"\textcolor{{darkgray}}{{{sep.join(line2)}}}")
    header = "{\\centering " + " \\\\\n".join(rows) + "\\par}"
    if cover_letter:
        header += "\n\\vspace{-2mm}\\textcolor{primary}{\\hrule}\\vspace{6mm}"
    return header


def _build_photo_header(
    name: str,
    line1: list[str],
    line2: list[str],
    *,
    photo_filename: str,
    strategy: str,
) -> str:
    if not name:
        return ""
    sep = r" \quad \textbar \quad "
    is_compact = strategy in {"targeted_resume", "generalist_online_resume"}
    left_w = "0.78" if is_compact else "0.75"
    right_w = "0.22" if is_compact else "0.25"
    photo_cm = "2.1cm" if is_compact else "2.4cm"
    name_size = r"\huge" if is_compact else r"\Huge"
    safe_photo = escape_latex_url(photo_filename)

    left_lines = [rf"{{{name_size} \textbf{{{escape_latex_text(name)}}}}}"]
    if line1:
        left_lines.append(
            rf"\vspace{{1.2mm}}\textcolor{{darkgray}}{{{sep.join(line1)}}}"
        )
    if line2:
        left_lines.append(rf"\textcolor{{darkgray}}{{{sep.join(line2)}}}")
    left_body = " \\\\\n  ".join(left_lines)

    tikz_node = (
        rf"      \node[circle, draw=primary, line width=1.5pt, minimum size={photo_cm}, "
        rf"path picture={{\node at (path picture bounding box.center) "
        rf"{{\includegraphics[width={photo_cm}, keepaspectratio]{{{safe_photo}}}}};}}] {{}};"
    )
    return "\n".join(
        [
            rf"\noindent\begin{{minipage}}[c]{{{left_w}\textwidth}}",
            f"  {left_body}",
            r"\end{minipage}%",
            r"\hfill",
            rf"\begin{{minipage}}[c]{{{right_w}\textwidth}}",
            r"  \raggedleft",
            rf"  \IfFileExists{{{safe_photo}}}{{%",
            r"    \begin{tikzpicture}",
            tikz_node,
            r"    \end{tikzpicture}%",
            r"  }{}",
            r"\end{minipage}\par\vspace{1.5mm}",
        ]
    )


# A record: each field is one measure of the page.
@dataclass(frozen=True)
class _ResumeLayoutSpec:  # pylint: disable=too-many-instance-attributes
    """Premade geometry, spacing, and typography profile for a resume tier."""

    geometry_opts: str
    section_spacing: str
    exp_vspace: str
    emergency_stretch: str
    font_cmd: str
    linespread: str = ""
    item_topsep: str = "1.5pt"
    item_sep: str = "1pt"


def _resolve_resume_geometry_and_spacing(
    strategy: str, cultural_standard: str
) -> _ResumeLayoutSpec:
    """Return balanced geometry, typography, and vertical rhythm for a resume tier."""
    if strategy == "master_cv":
        return _ResumeLayoutSpec(
            geometry_opts="left=0.50in, top=0.44in, right=0.50in, bottom=0.44in",
            section_spacing=r"\titlespacing{\section}{0pt}{0.95ex}{0.45ex}",
            exp_vspace="1.15mm",
            emergency_stretch="2em",
            font_cmd="",
            item_topsep="1.5pt",
            item_sep="1pt",
        )
    if strategy == "networking_resume":
        if cultural_standard == "continental":
            return _ResumeLayoutSpec(
                geometry_opts="left=0.48in, top=0.38in, right=0.48in, bottom=0.38in",
                section_spacing=r"\titlespacing{\section}{0pt}{0.75ex}{0.5ex}",
                exp_vspace="0.7mm",
                emergency_stretch="1.5em",
                font_cmd=r"\footnotesize",
                item_topsep="1pt",
                item_sep="0.6pt",
            )
        return _ResumeLayoutSpec(
            geometry_opts="left=0.60in, top=0.45in, right=0.60in, bottom=0.42in",
            section_spacing=r"\titlespacing{\section}{0pt}{0.85ex}{0.5ex}",
            exp_vspace="0.9mm",
            emergency_stretch="1.5em",
            font_cmd=r"\small",
            linespread=r"\linespread{1.03}\selectfont",
            item_topsep="1.2pt",
            item_sep="0.8pt",
        )
    # targeted_resume & generalist_online_resume
    if cultural_standard == "continental":
        return _ResumeLayoutSpec(
            geometry_opts="left=0.48in, top=0.38in, right=0.48in, bottom=0.38in",
            section_spacing=r"\titlespacing{\section}{0pt}{0.8ex}{0.5ex}",
            exp_vspace="0.8mm",
            emergency_stretch="1.5em",
            font_cmd=r"\footnotesize",
            linespread=r"\linespread{1.03}\selectfont",
            item_topsep="1.2pt",
            item_sep="0.8pt",
        )
    return _ResumeLayoutSpec(
        geometry_opts="left=0.52in, top=0.45in, right=0.52in, bottom=0.42in",
        section_spacing=r"\titlespacing{\section}{0pt}{1.05ex}{0.55ex}",
        exp_vspace="1.2mm",
        emergency_stretch="1.5em",
        font_cmd=r"\small",
        linespread=r"\linespread{1.05}\selectfont",
        item_topsep="1.8pt",
        item_sep="1.5pt",
    )


def build_local_latex_scaffold(
    sanitized_data: dict[str, Any] | None,
    *,
    strategy: str,
    document_type: str = "resume",
    target_language: str = "en",
    cultural_standard: str | None = None,
    profile_photo_filename: str | None = None,
    current_date: date | None = None,
) -> LocalLatexScaffold:
    """
    Build the deterministic LaTeX preamble and verified candidate header for a
    local Ollama generation run.
    """
    norm_lang = normalize_language_code(target_language)
    resolved_standard = resolve_cultural_standard(cultural_standard, strategy, norm_lang)
    resolved_photo = _resolve_scaffold_photo(
        document_type=document_type,
        strategy=strategy,
        cultural_standard=resolved_standard,
        profile_photo_filename=profile_photo_filename,
    )
    includes_photo = resolved_photo is not None
    babel_block = _build_babel_block(norm_lang)

    name, line1, line2 = _extract_contact_lines(
        sanitized_data,
        strategy=strategy,
        language=norm_lang,
        use_icons=includes_photo,
    )
    safe_author = escape_latex_text(name) if name else ""
    doc_title = (
        f"{safe_author} -- Cover Letter"
        if document_type == "cover_letter" and safe_author
        else (
            f"{safe_author} -- Resume"
            if safe_author
            else ("Cover Letter" if document_type == "cover_letter" else "Resume")
        )
    )

    if document_type == "cover_letter":
        lines = [
            r"\documentclass[10pt, letterpaper]{article}",
            r"\usepackage[utf8]{inputenc}",
            r"\usepackage[T1]{fontenc}",
            r"\usepackage{lmodern}",
        ]
        if babel_block:
            lines.append(babel_block)
        lines.extend(
            [
                r"\usepackage[left=0.90in, top=0.66in, right=0.90in, bottom=0.60in]{geometry}",
                r"\usepackage{graphicx}",
                r"\usepackage{xcolor}",
                r"\definecolor{primary}{RGB}{165, 39, 51}",
                r"\definecolor{secondary}{RGB}{211, 69, 83}",
                r"\definecolor{darkgray}{RGB}{85, 85, 85}",
                r"\usepackage[colorlinks=true, urlcolor=secondary, pdfborder={0 0 0}]{hyperref}",
                r"\pdfinfoomitdate=1",
                r"\pdfsuppressptexinfo=-1",
                r"\ifdefined\pdftrailerid\pdftrailerid{}\fi",
                (
                    rf"\hypersetup{{pdftitle={{{doc_title}}}, pdfauthor={{{safe_author}}}, "
                    r"pdfcreator={}, pdfproducer={}}"
                ),
                r"\setlength{\parindent}{0pt}",
                r"\setlength{\parskip}{0.92em}",
                r"\setlength{\emergencystretch}{1.5em}",
                r"\begin{document}",
                r"\pagestyle{empty}",
                r"\linespread{1.09}\selectfont",
            ]
        )
        header = _build_centered_header(name, line1, line2, cover_letter=True)
        if header:
            lines.append(header)
        formatted_date = escape_latex_text(
            format_localized_full_date(norm_lang, current_date)
        )
        lines.append(f"{formatted_date}\n\\vspace{{3mm}}")
        return LocalLatexScaffold(
            prefix="\n".join(lines),
            suffix=r"\end{document}",
            document_type="cover_letter",
            strategy=strategy,
            language=norm_lang,
            cultural_standard=resolved_standard,
            includes_photo=False,
            candidate_name=name,
        )

    layout = _resolve_resume_geometry_and_spacing(strategy, resolved_standard)
    lines = [
        r"\documentclass[10pt, letterpaper]{article}",
        r"\usepackage[utf8]{inputenc}",
        r"\usepackage[T1]{fontenc}",
        r"\usepackage{lmodern}",
    ]
    if babel_block:
        lines.append(babel_block)
    lines.extend(
        [
            rf"\usepackage[{layout.geometry_opts}]{{geometry}}",
            r"\usepackage{enumitem}",
            r"\usepackage{titlesec}",
            r"\usepackage{xcolor}",
            r"\definecolor{primary}{RGB}{165, 39, 51}",
            r"\definecolor{secondary}{RGB}{211, 69, 83}",
            r"\definecolor{darkgray}{RGB}{85, 85, 85}",
        ]
    )
    if strategy == "master_cv":
        lines.extend(
            [
                r"\usepackage{needspace}",
                # The plain command also breaks well before the space runs out, which left
                # pages short. This form breaks only when the entry does not fit.
                r"\let\needspace\Needspace",
                r"\widowpenalty=10000",
                r"\clubpenalty=10000",
            ]
        )
    if includes_photo:
        lines.extend(
            [
                r"\usepackage{graphicx}",
                r"\usepackage{tikz}",
                _build_fontawesome_block(),
            ]
        )
    lines.extend(
        [
            r"\usepackage[colorlinks=true, urlcolor=secondary, pdfborder={0 0 0}]{hyperref}",
            r"\pdfinfoomitdate=1",
            r"\pdfsuppressptexinfo=-1",
            r"\ifdefined\pdftrailerid\pdftrailerid{}\fi",
            (
                rf"\hypersetup{{pdftitle={{{doc_title}}}, pdfauthor={{{safe_author}}}, "
                r"pdfcreator={}, pdfproducer={}}"
            ),
            r"\setlength{\parindent}{0pt}",
            rf"\setlength{{\emergencystretch}}{{{layout.emergency_stretch}}}",
            (
                r"\setlist[itemize]{leftmargin=0.22in, label=\textbullet, "
                rf"topsep={layout.item_topsep}, partopsep=0pt, "
                rf"itemsep={layout.item_sep}, parsep=0pt}}"
            ),
            (
                r"\titleformat{\section}{\large\bfseries\color{primary}}{}{0em}{\MakeUppercase}"
                r"[\color{primary}\titlerule]"
            ),
            layout.section_spacing,
            # A line with its date or place at the right edge; a long text wraps, and the date
            # moves to a line of its own when it no longer fits next to it.
            (
                r"\newcommand{\resumeDatedLine}[2]{"
                r"\par\noindent #1"
                r"{\unskip\nobreak\hfil\penalty50\hskip1em\hbox{}\nobreak\hfil"
                r"\textcolor{darkgray}{\mbox{#2}}\parfillskip=0pt\finalhyphendemerits=0\par}}"
            ),
            (
                rf"\newcommand{{\resumeExperience}}[4]{{\par\vspace{{{layout.exp_vspace}}}"
                r"\resumeDatedLine{\textbf{#1}}{#2}\resumeDatedLine{\textit{#3}}{#4}}"
            ),
            r"\newcommand{\resumeAchievement}[2]{\par\vspace{0.6mm}\resumeDatedLine{#1}{#2}}",
            r"\begin{document}",
            r"\pagestyle{empty}",
        ]
    )
    if layout.font_cmd:
        lines.append(layout.font_cmd)
    if layout.linespread:
        lines.append(layout.linespread)

    if includes_photo and resolved_photo:
        header = _build_photo_header(
            name, line1, line2, photo_filename=resolved_photo, strategy=strategy
        )
    else:
        header = _build_centered_header(name, line1, line2, cover_letter=False)
    if header:
        lines.append(header)

    return LocalLatexScaffold(
        prefix="\n".join(lines),
        suffix=r"\end{document}",
        document_type="resume",
        strategy=strategy,
        language=norm_lang,
        cultural_standard=resolved_standard,
        includes_photo=includes_photo,
        candidate_name=name,
    )


def _strip_duplicate_resume_header(body: str) -> str:
    """Drop any duplicated header emitted before the first `\\section{` command."""
    section_idx = body.find(r"\section")
    needspace_idx = body.find(r"\needspace")
    candidates = [idx for idx in (section_idx, needspace_idx) if idx != -1]
    if not candidates:
        return body
    first_content = min(candidates)
    if first_content == 0:
        return body
    preamble_chunk = body[:first_content]
    # Keep SEEKING headline if the model emitted it before the first section
    if "SEEKING" in preamble_chunk and r"\textbf" in preamble_chunk:
        return body
    return body[first_content:].lstrip()


def _normalize_local_markdown_and_escapes(
    body: str, *, document_type: str
) -> str:
    """
    Deterministically repair common small-model LaTeX slips:
    - Standalone Markdown headings (`**Education**`, `## Experience`) -> `\\section{...}`
    - Leftover inline Markdown `**bold**` -> `\\textbf{bold}`
    - Unescaped `&` outside tabular/align blocks -> `\\&`
    """
    in_tabular = False
    fixed_lines: list[str] = []
    for line in body.splitlines():
        if re.search(r"\\begin\{(?:tabular|tabularx|align\*?|array)\}", line):
            in_tabular = True
        if re.search(r"\\end\{(?:tabular|tabularx|align\*?|array)\}", line):
            in_tabular = False

        updated = line
        if document_type == "resume":
            stripped = updated.strip()
            is_md_heading = stripped.startswith(("#", "**")) and (
                stripped.startswith("#") or stripped.endswith("**")
            )
            if is_md_heading and r"\item" not in stripped:
                match = _MD_SECTION_LINE_RE.match(updated)
                if match:
                    heading = match.group(1).strip().rstrip(":")
                    updated = rf"\section{{{heading}}}"

        updated = _MD_BOLD_RE.sub(r"\\textbf{\1}", updated)
        if not in_tabular:
            updated = _UNESCAPED_AMP_RE.sub(r"\\&", updated)
        if not updated.lstrip().startswith((r"\newcommand", r"\renewcommand", r"\def")):
            updated = _UNESCAPED_HASH_RE.sub(r"\\#", updated)
        is_ach_hfill = all(
            token in updated
            for token in (r"\textbar", r"\hfill", r"\textcolor{darkgray}{\mbox{")
        )
        if document_type == "resume" and is_ach_hfill:
            updated = _ACHIEVEMENT_HFILL_DATE_RE.sub(
                r"{\\unskip\\nobreak\\hfil\\penalty50\\hskip1em\\hbox{}\\nobreak\\hfil"
                r"\\textcolor{darkgray}{\\mbox{\1}}\\parfillskip=0pt\\finalhyphendemerits=0\\par}",
                updated,
            )
        fixed_lines.append(updated)
    return "\n".join(fixed_lines)


def _deduplicate_cover_letter_signature(body: str, candidate_name: str) -> str:
    """Remove accidental candidate name printed directly above `Signature.pdf`."""
    if not candidate_name or "Signature.pdf" not in body:
        return body
    escaped_name = re.escape(escape_latex_text(candidate_name))
    pattern = re.compile(
        rf"(?:\\textbf\{{{escaped_name}\}}|{escaped_name})\s*(?:\\\\)?\s*\n"
        r"(\s*(?:\\vspace\{[^}]*\}\s*)?\\includegraphics[^\n]*Signature\.pdf[^\n]*)",
        re.IGNORECASE,
    )
    return pattern.sub(r"\1", body)


def _drop_repeated_letter_date(body: str) -> str:
    """
    Remove a date the model wrote above the letter: the scaffold already prints it.

    Only lines before the first paragraph are read, so a date in the text stays.
    """
    lines = body.splitlines()
    for index, line in enumerate(lines):
        visible = _LAYOUT_COMMAND_RE.sub("", line).strip()
        if len(visible) > _LETTER_OPENING_MAX_LINE:
            break
        if _LETTER_DATE_RE.fullmatch(visible):
            following = index + 1
            while following < len(lines) and _VERTICAL_SPACE_RE.fullmatch(lines[following]):
                following += 1
            kept_break = [""] if index else []
            return "\n".join([*lines[:index], *kept_break, *lines[following:]])
    return body


_COVER_LETTER_SIGNATURE = r"\includegraphics[height=1.4cm]{Signature.pdf}"


def _restore_cover_letter_signature(body: str, candidate_name: str) -> str:
    r"""
    Put the signature back above the printed name when the model left it out.

    Only a letter that ends with the candidate's name is changed. After a line
    break (`Sincerely,\\[5mm]`) the signature takes the prompt's own layout;
    otherwise it gets paragraph breaks, which are valid wherever the name is.
    """
    if not candidate_name or "Signature.pdf" in body:
        return body
    escaped_name = re.escape(escape_latex_text(candidate_name))
    ending = re.compile(
        r"(?P<line_break>\\\\(?:\[[^\]]*\])?)?(?P<gap>\s*)"
        rf"(?P<name>\\textbf\{{{escaped_name}\}}|{escaped_name})(?:\s*\\\\)?\s*\Z"
    )
    match = ending.search(body)
    if match is None:
        return body
    if match.group("line_break"):
        signature = f"\\\\[1.5mm]\n{_COVER_LETTER_SIGNATURE}\\\\\n"
    else:
        signature = f"{match.group('gap')}\\par\\noindent{_COVER_LETTER_SIGNATURE}\\par\\noindent "
    return f"{body[:match.start()]}{signature}{match.group('name')}"


def _close_unbalanced_environments(body: str) -> str:
    """
    Close unclosed `itemize` environments before top-level section/entry
    boundaries and at EOF so small local models never trigger `Too deeply nested`.
    """
    output_lines: list[str] = []
    itemize_depth = 0
    for line in body.splitlines():
        if itemize_depth > 0 and _BLOCK_BOUNDARY_RE.match(line):
            for _ in range(itemize_depth):
                output_lines.append(r"\end{itemize}")
            itemize_depth = 0

        opens = len(re.findall(r"\\begin\{itemize\}", line))
        closes = len(re.findall(r"\\end\{itemize\}", line))
        if opens > 0 and itemize_depth > 0 and closes == 0:
            for _ in range(itemize_depth):
                output_lines.append(r"\end{itemize}")
            itemize_depth = 0

        output_lines.append(line)
        itemize_depth = max(0, itemize_depth + opens - closes)

    for _ in range(itemize_depth):
        output_lines.append(r"\end{itemize}")
    return "\n".join(output_lines)


def assemble_local_latex_document(
    scaffold: LocalLatexScaffold,
    raw_model_output: str,
) -> str:
    """
    Combine the deterministic `scaffold` with the body emitted by a local model.

    Handles both body-only responses (preferred) and full-document responses
    gracefully while stripping code fences, `<think>` blocks, leaked internal
    Reasoner markers, duplicate candidate headers, leftover Markdown bold/headings,
    unescaped ampersands, and unclosed `itemize` environments.
    """
    cleaned = strip_thinking_blocks(raw_model_output).strip()
    fence_match = _CODE_FENCE_RE.match(cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    begin_match = _BEGIN_DOC_RE.search(cleaned)
    if begin_match is not None:
        end_pos = begin_match.end()
        cleaned = cleaned[end_pos:].strip()
    elif r"\documentclass" in cleaned:
        # Model started writing a preamble without reaching \begin{document};
        # try to salvage from the first \section or recipient block if present.
        sec_idx = cleaned.find(r"\section")
        if sec_idx != -1:
            cleaned = cleaned[sec_idx:].strip()

    cleaned = _END_DOC_RE.sub("", cleaned).strip()
    cleaned = _LEADING_DOC_DIRECTIVES_RE.sub("", cleaned).strip()

    if scaffold.document_type == "resume" and scaffold.candidate_name:
        cleaned = _strip_duplicate_resume_header(cleaned)

    cleaned = _WHY_TOOLTIP_RE.sub("", cleaned)
    cleaned = _INTERNAL_TAG_RE.sub(" ", cleaned)
    cleaned = _normalize_local_markdown_and_escapes(
        cleaned, document_type=scaffold.document_type
    )
    if scaffold.document_type == "cover_letter":
        cleaned = _drop_repeated_letter_date(cleaned)
        cleaned = _deduplicate_cover_letter_signature(cleaned, scaffold.candidate_name)
        cleaned = _restore_cover_letter_signature(cleaned, scaffold.candidate_name)
    cleaned = _close_unbalanced_environments(cleaned)

    if not cleaned:
        return f"{scaffold.prefix}\n{scaffold.suffix}\n"
    return f"{scaffold.prefix}\n\n{cleaned}\n\n{scaffold.suffix}\n"


_ALIGNED_ENV_BEGIN_RE = re.compile(
    r"\\begin\{(?:tabular[*x]?|array|align\*?|matrix|pmatrix|bmatrix|cases)\}"
)
_ALIGNED_ENV_END_RE = re.compile(
    r"\\end\{(?:tabular[*x]?|array|align\*?|matrix|pmatrix|bmatrix|cases)\}"
)


def sanitize_repaired_latex_body(latex_code: str) -> str:
    """
    Escape unescaped `#` (and `&` outside tabular/align environments) strictly
    inside the document body after `\\begin{document}`, leaving preamble macro
    definitions (`#1`..`#4`) and `%` comment lines untouched.
    """
    begin_match = _BEGIN_DOC_RE.search(latex_code)
    if begin_match is None:
        return latex_code

    prefix = latex_code[: begin_match.end()]
    body = latex_code[begin_match.end():]
    in_aligned = False
    fixed_lines: list[str] = []
    for line in body.splitlines():
        starts_aligned = bool(_ALIGNED_ENV_BEGIN_RE.search(line))
        ends_aligned = bool(_ALIGNED_ENV_END_RE.search(line))
        line_in_aligned = in_aligned or starts_aligned

        stripped = line.lstrip()
        if stripped.startswith("%"):
            updated = line
        else:
            updated = line
            if not line_in_aligned:
                updated = _UNESCAPED_AMP_RE.sub(r"\\&", updated)
            if not stripped.startswith((r"\newcommand", r"\renewcommand", r"\def")):
                updated = _UNESCAPED_HASH_RE.sub(r"\\#", updated)

        fixed_lines.append(updated)
        if starts_aligned and not ends_aligned:
            in_aligned = True
        elif ends_aligned:
            in_aligned = False

    rejoined = "\n".join(fixed_lines)
    if body.endswith("\n") and not rejoined.endswith("\n"):
        rejoined += "\n"
    return f"{prefix}{rejoined}"
