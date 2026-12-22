"""
Fits a document on its pages by tightening margins and spacing, without a model.

The words, the font and its size never change. Each step moves every value the same
share of the way to its tightest readable one, so the first step that fits is also the
most comfortable layout that fits.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol

# Shares of the way from the normal layout to the tightest one, gentlest first.
LAYOUT_STEPS = (0.25, 0.5, 0.75, 1.0)


@dataclass(frozen=True)
class _TightestLayout:
    """The least space that still reads and prints well."""

    side_margin: float
    edge_margin: float
    line_spread: float
    # Share of the normal space kept between paragraphs, entries and bullets.
    spacing: float


_RESUME = _TightestLayout(side_margin=0.42, edge_margin=0.30, line_spread=0.96, spacing=0.2)
_COVER_LETTER = _TightestLayout(side_margin=0.75, edge_margin=0.5, line_spread=1.0, spacing=0.5)

_GEOMETRY_RE = re.compile(r"(?<=\\usepackage\[)[^\]]*(?=\]\{geometry\})")
_MARGIN_RE = re.compile(r"\b(left|right|top|bottom)=(\d*\.?\d+)in")
_LINE_SPREAD_RE = re.compile(r"(\\linespread\{)(\d*\.?\d+)(?=\})")
# Positive spaces only: a negative one pulls two lines together on purpose.
_SPACE_RE = re.compile(
    r"(\\vspace\{|\b(?:topsep|itemsep)=|\\setlength\{\\parskip\}\{)(\d*\.?\d+)(?=mm|pt|em|ex)"
)
_TITLE_SPACING_RE = re.compile(r"(?<=\\titlespacing\{\\section\}\{0pt\})(?:\{\d*\.?\d+ex\}){2}")
_EX_RE = re.compile(r"(\{)(\d*\.?\d+)(?=ex)")


def _toward(value: float, tightest: float, share: float) -> str:
    """`value` moved `share` of the way down to `tightest`; never loosened."""
    return f"{value - max(0.0, value - tightest) * share:.3f}".rstrip("0").rstrip(".")


def _scaled(spacing: float, share: float) -> Callable[[re.Match[str]], str]:
    def _replace(match: re.Match[str]) -> str:
        value = float(match[2])
        return match[1] + _toward(value, value * spacing, share)

    return _replace


def tighten_layout(latex_code: str, document_type: str, share: float) -> str:
    """The same document with its margins and spacing tightened by `share` (0 to 1)."""
    tightest = _COVER_LETTER if document_type == "cover_letter" else _RESUME

    def _margin(match: re.Match[str]) -> str:
        side = match[1] in {"left", "right"}
        floor = tightest.side_margin if side else tightest.edge_margin
        return f"{match[1]}={_toward(float(match[2]), floor, share)}in"

    scale = _scaled(tightest.spacing, share)
    code = _GEOMETRY_RE.sub(lambda m: _MARGIN_RE.sub(_margin, m[0]), latex_code)
    code = _LINE_SPREAD_RE.sub(
        lambda m: m[1] + _toward(float(m[2]), tightest.line_spread, share), code
    )
    code = _TITLE_SPACING_RE.sub(lambda m: _EX_RE.sub(scale, m[0]), code)
    return _SPACE_RE.sub(scale, code)


class _Compiled(Protocol):
    """What a compile reports, as far as fitting pages is concerned."""

    success: bool
    page_overflow: bool
    sanitized_latex: str


def fit_on_pages[T: _Compiled](
    compile_fn: Callable[[str], T], compiled: T, document_type: str
) -> T:
    """
    Compile again with tighter spacing until the document fits its pages.

    Returns `compiled` itself when there is nothing to fit or to tighten, and the
    tightest version when even that one is too long: then only shorter text helps.
    """
    original = compiled.sanitized_latex
    result = compiled
    for share in LAYOUT_STEPS:
        if not (result.success and result.page_overflow):
            break
        tighter = tighten_layout(original, document_type, share)
        if tighter == original:
            break
        result = compile_fn(tighter)
    return result
