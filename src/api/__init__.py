"""
FastAPI backend package for the AI Resume & Cover Letter Architect studio.

The app lives in `src.api.app` (served as `src.api.app:app`). It is not
re-exported here, so importing a submodule such as `src.api.profile_schemas`
never builds the app (which imports every route module, and would make
importing `src.utils.career_intake` first circular).
"""
