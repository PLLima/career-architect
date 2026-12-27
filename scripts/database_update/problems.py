"""What stops the update, in words that say what to do."""


class UpdateError(RuntimeError):
    """Nothing more is done. The message says why, and what to do about it."""
