"""Describes the role, company and country a document is written for."""

from __future__ import annotations


def readable_name(value: str) -> str:
    """
    The name as people typed it ("BS/MS", "BNP Paribas"), or a readable form of an
    all-lowercase one ("software-engineer" becomes "Software Engineer").
    """
    name = value.strip()
    return name.replace("-", " ").title() if name == name.lower() else name


def describe_target(role: str, company: str, country: str) -> str:
    """One line that names the target, for the model to copy from."""
    return (
        f"{readable_name(role)} at {readable_name(company)} in {readable_name(country)}"
    )
