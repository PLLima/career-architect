"""Counts in the sentences users read."""


def count_of(count: int, singular: str, plural: str | None = None) -> str:
    """A count with its noun in agreement: "1 error", "3 errors", "3,600 entries"."""
    return f"{count:,} {singular if count == 1 else plural or singular + 's'}"
