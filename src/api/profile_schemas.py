"""
Pydantic v2 schemas and strict validators for the Career Database & Portfolio
Manager CRUD API, mirroring `def-database-structure.md` verbatim.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

from src.api.entered_values import checked, entered_value
from src.db.website_slots import (
    DEFAULT_WEBSITE_MAX_PROJECTS,
    WEBSITE_MAX_PROJECTS_LIMIT,
)
from src.utils.contact_checks import (
    MAX_EMAIL_CHARS,
    MAX_LINK_CHARS,
    check_email,
    check_github,
    check_link,
    check_linkedin,
    check_phone,
    check_picture_link,
    check_website,
)
from src.utils.countries import check_country_names
from src.utils.entry_checks import (
    COURSEWORK_HINT,
    END_HINT,
    ISSUED_HINT,
    MAX_POSITION,
    START_HINT,
    check_month,
    check_period,
    check_whole_number,
)

ProfileSectionName = Literal[
    "focusAreas",
    "skills",
    "languages",
    "experiences",
    "education",
    "projects",
    "volunteering",
    "achievements",
    "interests",
]
DocumentArchiveCollection = Literal["resumes", "coverLetters"]

EMBEDDED_SECTION_NAMES: tuple[ProfileSectionName, ...] = (
    "focusAreas",
    "skills",
    "languages",
    "experiences",
    "education",
    "projects",
    "volunteering",
    "achievements",
    "interests",
)

# The field that holds an entry's web address, in the sections that have one.
LINK_FIELDS: dict[ProfileSectionName, str] = {
    "experiences": "companyUrl",
    "education": "institutionUrl",
    "projects": "url",
    "volunteering": "organizationUrl",
    "achievements": "link",
}


def _month(hint: str, *, required: bool = False) -> AfterValidator:
    def check(value: str) -> str:
        month = check_month(value, hint)
        if required and not month:
            raise ValueError(hint)
        return month

    return checked(check)


def _whole_number(name: str, minimum: int, maximum: int) -> BeforeValidator:
    def validate(value: object) -> int:
        with entered_value():
            try:
                return check_whole_number(value, minimum, maximum)
            except ValueError as exc:
                raise ValueError(f"{name}: {exc}") from exc

    return BeforeValidator(validate)


_DisplayOrder = Annotated[int, _whole_number("Display Order", 0, MAX_POSITION)]
_PriorityScore = Annotated[int, _whole_number("Priority Score", 0, MAX_POSITION)]
_ProficiencyLevel = Annotated[int, _whole_number("Proficiency Level", 1, 5)]
_WebsiteProjects = Annotated[
    int, _whole_number("Projects Shown on Website", 1, WEBSITE_MAX_PROJECTS_LIMIT)
]
_Link = Annotated[str, Field(max_length=MAX_LINK_CHARS), checked(check_link)]


def _clean_localized_str(raw: Any) -> dict[str, str]:
    if not isinstance(raw, dict):
        raise ValueError(  # noqa: TRY004
            "Expected a localized object mapping language codes to strings."
        )
    cleaned: dict[str, str] = {}
    for key, val in raw.items():
        lang = str(key).strip().lower()
        if not lang:
            continue
        cleaned[lang] = "" if val is None else str(val).strip()
    return cleaned


def _clean_localized_arr(raw: Any) -> dict[str, list[str]]:
    if not isinstance(raw, dict):
        raise ValueError(  # noqa: TRY004
            "Expected a localized object mapping language codes to string lists."
        )
    cleaned: dict[str, list[str]] = {}
    for key, val in raw.items():
        lang = str(key).strip().lower()
        if not lang:
            continue
        if isinstance(val, list):
            cleaned[lang] = [str(item).strip() for item in val if str(item).strip()]
        elif isinstance(val, str) and val.strip():
            cleaned[lang] = [val.strip()]
        else:
            cleaned[lang] = []
    return cleaned


def _clean_str_list(raw: Any) -> list[str]:
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise ValueError(  # noqa: TRY004
            "Expected a list of string identifiers."
        )
    seen: list[str] = []
    for item in raw:
        token = str(item).strip()
        if token and token not in seen:
            seen.append(token)
    return seen


def _required_email(raw: str) -> str:
    email = check_email(raw)
    if not email:
        raise ValueError("Enter your email address.")
    return email


def _country_names(names: dict[str, str]) -> dict[str, str]:
    with entered_value():
        return check_country_names(names)


_CountryNames = Annotated[dict[str, str], AfterValidator(_country_names)]


class ContactInput(BaseModel):
    """Candidate contact block matching `professionals.contact`."""

    email: Annotated[str, Field(max_length=MAX_EMAIL_CHARS), checked(_required_email)]
    phone: Annotated[str, Field(max_length=64), checked(check_phone)] | None = None
    website: Annotated[str, Field(max_length=MAX_LINK_CHARS), checked(check_website)] = ""
    linkedin: Annotated[str, Field(max_length=MAX_LINK_CHARS), checked(check_linkedin)] = ""
    github: Annotated[str, Field(max_length=MAX_LINK_CHARS), checked(check_github)] = ""

    @field_validator("phone")
    @classmethod
    def _no_blank_phone(cls, val: str | None) -> str | None:
        return val or None


class ProfessionalMetadataInput(BaseModel):
    """Profile metadata matching `professionals.metadata` while preserving custom keys."""

    model_config = ConfigDict(extra="allow")

    profilePicturePath: Annotated[
        str, Field(max_length=MAX_LINK_CHARS), checked(check_picture_link)
    ] = ""
    defaultLanguage: str = Field(default="en", min_length=2, max_length=16)
    resumeMaxPages: int | None = Field(default=None, ge=1, le=2)
    # Most projects the portfolio website shows (see `src/db/website_slots.py`).
    websiteMaxProjects: _WebsiteProjects = DEFAULT_WEBSITE_MAX_PROJECTS


class I18nStringsInput(BaseModel):
    """Localized hero tagline and about narrative matching `professionals.i18n_strings`."""

    tagline: dict[str, str] = Field(default_factory=dict)
    about: dict[str, str] = Field(default_factory=dict)

    @field_validator("tagline", "about", mode="before")
    @classmethod
    def _norm_i18n(cls, val: Any) -> dict[str, str]:
        return _clean_localized_str(val or {})


class ProfessionalCoreUpdateRequest(BaseModel):
    """Payload for updating top-level profile identity, contacts, location, and bio."""

    name: str = Field(..., min_length=1, max_length=200)
    contact: ContactInput
    location: dict[str, str] = Field(default_factory=dict)
    metadata: ProfessionalMetadataInput = Field(default_factory=ProfessionalMetadataInput)
    i18n_strings: I18nStringsInput = Field(default_factory=I18nStringsInput)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, val: str) -> str:
        cleaned = val.strip()
        if not cleaned:
            raise ValueError("Professional name cannot be blank.")
        return cleaned

    @field_validator("location", mode="before")
    @classmethod
    def _norm_location(cls, val: Any) -> dict[str, str]:
        return _clean_localized_str(val or {})


class DisplayOrderActiveMetadata(BaseModel):
    """Metadata for `focusAreas` items."""

    displayOrder: _DisplayOrder = 0
    isActive: bool = True


class DisplayOrderMetadata(BaseModel):
    """Metadata for `skills` and `languages` items."""

    displayOrder: _DisplayOrder = 0


class ShowOnWebsiteMetadata(BaseModel):
    """Metadata for `experiences` and `volunteering` items."""

    showOnWebsite: bool = True


class ProjectMetadata(BaseModel):
    """Metadata for `projects` items."""

    showOnWebsite: bool = True
    priorityScore: _PriorityScore = 0


class EducationMetadata(BaseModel):
    """Metadata for `education` items."""

    ongoing: bool = False
    showOnWebsite: bool = True
    type: str = ""


class InterestMetadata(BaseModel):
    """Metadata for `interests` items."""

    showOnWebsite: bool = True
    displayOrder: _DisplayOrder = 0


class AchievementMetadata(BaseModel):
    """Metadata for `achievements` items."""

    displayTitle: dict[str, str] = Field(default_factory=dict)
    linkText: dict[str, str] = Field(default_factory=dict)
    showOnWebsite: bool = True
    # Whether it shows a result or only that the person took part; "" lets the app tell.
    outcome: Literal["", "result", "participation"] = ""

    @field_validator("displayTitle", "linkText", mode="before")
    @classmethod
    def _norm_meta_strings(cls, val: Any) -> dict[str, str]:
        return _clean_localized_str(val or {})


class TimelineInput(BaseModel):
    """Standard YearMonth timeline (`endDate=None` represents Present/Ongoing)."""

    startDate: Annotated[str, _month(START_HINT, required=True)] = Field(
        default="", validate_default=True
    )
    endDate: Annotated[str, _month(END_HINT)] | None = None

    @field_validator("endDate")
    @classmethod
    def _blank_is_present(cls, val: str | None) -> str | None:
        return val or None

    @model_validator(mode="after")
    def _ends_after_it_starts(self) -> Self:
        with entered_value():
            check_period(self.startDate, self.endDate)
        return self


class EducationTimelineInput(TimelineInput):
    """Education timeline supporting optional `courseworkEndDate`."""

    courseworkEndDate: Annotated[str, _month(COURSEWORK_HINT)] | None = None

    @field_validator("courseworkEndDate")
    @classmethod
    def _blank_is_none(cls, val: str | None) -> str | None:
        return val or None

    @model_validator(mode="after")
    def _coursework_ends_after_it_starts(self) -> Self:
        with entered_value():
            check_period(self.startDate, self.courseworkEndDate)
        return self


class FocusAreaItemInput(BaseModel):
    """Schema for `professionals.focusAreas[]`."""

    icon: str = Field(default="Code", min_length=1, max_length=64)
    title: dict[str, str] = Field(default_factory=dict)
    description: dict[str, str] = Field(default_factory=dict)
    metadata: DisplayOrderActiveMetadata = Field(
        default_factory=DisplayOrderActiveMetadata
    )

    @field_validator("title", "description", mode="before")
    @classmethod
    def _norm_strings(cls, val: Any) -> dict[str, str]:
        return _clean_localized_str(val or {})


class SkillItemInput(BaseModel):
    """Schema for `professionals.skills[]`."""

    category: str = Field(..., min_length=1, max_length=120)
    subCategory: str = Field(..., min_length=1, max_length=120)
    name: dict[str, str] = Field(default_factory=dict)
    proficiencyLevel: _ProficiencyLevel | None = None
    metadata: DisplayOrderMetadata = Field(default_factory=DisplayOrderMetadata)

    @field_validator("category", "subCategory")
    @classmethod
    def _strip_cats(cls, val: str) -> str:
        cleaned = val.strip()
        if not cleaned:
            raise ValueError("Category fields cannot be blank.")
        return cleaned

    @field_validator("name", mode="before")
    @classmethod
    def _norm_name(cls, val: Any) -> dict[str, str]:
        cleaned = _clean_localized_str(val or {})
        if not any(cleaned.values()):
            raise ValueError("Skill name must provide at least one localized label.")
        return cleaned


class LanguageItemInput(BaseModel):
    """Schema for `professionals.languages[]`."""

    language: dict[str, str] = Field(default_factory=dict)
    level: dict[str, str] = Field(default_factory=dict)
    frameworkOrStandard: str = Field(default="", max_length=64)
    metadata: DisplayOrderMetadata = Field(default_factory=DisplayOrderMetadata)

    @field_validator("language", "level", mode="before")
    @classmethod
    def _norm_strings(cls, val: Any) -> dict[str, str]:
        return _clean_localized_str(val or {})


class ExperienceItemInput(BaseModel):
    """Schema for `professionals.experiences[]`."""

    companyUrl: _Link = ""
    timeline: TimelineInput
    metadata: ShowOnWebsiteMetadata = Field(default_factory=ShowOnWebsiteMetadata)
    title: dict[str, str] = Field(default_factory=dict)
    company: dict[str, str] = Field(default_factory=dict)
    location: dict[str, str] = Field(default_factory=dict)
    briefDescription: dict[str, str] = Field(default_factory=dict)
    detailedDescription: dict[str, list[str]] = Field(default_factory=dict)
    techStackRefs: list[str] = Field(default_factory=list)

    @field_validator("title", "company", "location", "briefDescription", mode="before")
    @classmethod
    def _norm_strings(cls, val: Any) -> dict[str, str]:
        return _clean_localized_str(val or {})

    @field_validator("detailedDescription", mode="before")
    @classmethod
    def _norm_arrays(cls, val: Any) -> dict[str, list[str]]:
        return _clean_localized_arr(val or {})

    @field_validator("techStackRefs", mode="before")
    @classmethod
    def _norm_refs(cls, val: Any) -> list[str]:
        return _clean_str_list(val)


class EducationItemInput(BaseModel):
    """Schema for `professionals.education[]`."""

    institutionUrl: _Link = ""
    timeline: EducationTimelineInput
    metadata: EducationMetadata = Field(default_factory=EducationMetadata)
    degree: dict[str, str] = Field(default_factory=dict)
    institution: dict[str, str] = Field(default_factory=dict)
    country: _CountryNames = Field(default_factory=dict)
    briefDescription: dict[str, str] = Field(default_factory=dict)
    highlights: dict[str, list[str]] = Field(default_factory=dict)
    detailedDescription: dict[str, list[str]] = Field(default_factory=dict)
    resumeDescription: dict[str, str] = Field(default_factory=dict)

    @field_validator(
        "degree",
        "institution",
        "country",
        "briefDescription",
        "resumeDescription",
        mode="before",
    )
    @classmethod
    def _norm_strings(cls, val: Any) -> dict[str, str]:
        return _clean_localized_str(val or {})

    @field_validator("highlights", "detailedDescription", mode="before")
    @classmethod
    def _norm_arrays(cls, val: Any) -> dict[str, list[str]]:
        return _clean_localized_arr(val or {})


class ProjectItemInput(BaseModel):
    """Schema for `professionals.projects[]`."""

    url: _Link = ""
    timeline: TimelineInput
    metadata: ProjectMetadata = Field(default_factory=ProjectMetadata)
    name: dict[str, str] = Field(default_factory=dict)
    briefDescription: dict[str, str] = Field(default_factory=dict)
    detailedDescription: dict[str, list[str]] = Field(default_factory=dict)
    techStackRefs: list[str] = Field(default_factory=list)

    @field_validator("name", "briefDescription", mode="before")
    @classmethod
    def _norm_strings(cls, val: Any) -> dict[str, str]:
        return _clean_localized_str(val or {})

    @field_validator("detailedDescription", mode="before")
    @classmethod
    def _norm_arrays(cls, val: Any) -> dict[str, list[str]]:
        return _clean_localized_arr(val or {})

    @field_validator("techStackRefs", mode="before")
    @classmethod
    def _norm_refs(cls, val: Any) -> list[str]:
        return _clean_str_list(val)


class VolunteeringItemInput(BaseModel):
    """Schema for `professionals.volunteering[]`."""

    organizationUrl: _Link = ""
    timeline: TimelineInput
    metadata: ShowOnWebsiteMetadata = Field(default_factory=ShowOnWebsiteMetadata)
    roleTitle: dict[str, str] = Field(default_factory=dict)
    organization: dict[str, str] = Field(default_factory=dict)
    location: dict[str, str] = Field(default_factory=dict)
    briefDescription: dict[str, str] = Field(default_factory=dict)
    detailedDescription: dict[str, list[str]] = Field(default_factory=dict)

    @field_validator(
        "roleTitle", "organization", "location", "briefDescription", mode="before"
    )
    @classmethod
    def _norm_strings(cls, val: Any) -> dict[str, str]:
        return _clean_localized_str(val or {})

    @field_validator("detailedDescription", mode="before")
    @classmethod
    def _norm_arrays(cls, val: Any) -> dict[str, list[str]]:
        return _clean_localized_arr(val or {})


class AchievementItemInput(BaseModel):
    """Schema for `professionals.achievements[]`."""

    link: _Link = ""
    dateIssued: list[Annotated[str, _month(ISSUED_HINT, required=True)]] = Field(
        default_factory=list, validate_default=True
    )
    metadata: AchievementMetadata = Field(default_factory=AchievementMetadata)
    event: dict[str, str] = Field(default_factory=dict)
    eventType: dict[str, str] = Field(default_factory=dict)
    awardOrRole: dict[str, str] = Field(default_factory=dict)
    issuer: dict[str, str] = Field(default_factory=dict)

    @field_validator("dateIssued", mode="before")
    @classmethod
    def _one_or_more_dates(cls, val: Any) -> Any:
        return [val] if isinstance(val, str) else val

    @field_validator("dateIssued")
    @classmethod
    def _each_date_once(cls, val: list[str]) -> list[str]:
        with entered_value():
            if not val:
                raise ValueError(ISSUED_HINT)
        return list(dict.fromkeys(val))

    @field_validator("event", "eventType", "awardOrRole", "issuer", mode="before")
    @classmethod
    def _norm_strings(cls, val: Any) -> dict[str, str]:
        return _clean_localized_str(val or {})


class InterestItemInput(BaseModel):
    """Schema for `professionals.interests[]`."""

    title: dict[str, str] = Field(default_factory=dict)
    description: dict[str, str] = Field(default_factory=dict)
    metadata: InterestMetadata = Field(default_factory=InterestMetadata)

    @field_validator("title", "description", mode="before")
    @classmethod
    def _norm_strings(cls, val: Any) -> dict[str, str]:
        return _clean_localized_str(val or {})


SECTION_MODEL_MAP: dict[ProfileSectionName, type[BaseModel]] = {
    "focusAreas": FocusAreaItemInput,
    "skills": SkillItemInput,
    "languages": LanguageItemInput,
    "experiences": ExperienceItemInput,
    "education": EducationItemInput,
    "projects": ProjectItemInput,
    "volunteering": VolunteeringItemInput,
    "achievements": AchievementItemInput,
    "interests": InterestItemInput,
}


def validate_section_item_payload(
    section: ProfileSectionName, payload: dict[str, Any]
) -> dict[str, Any]:
    """Validate and normalize an embedded section item against `def-database-structure.md`."""
    model_cls = SECTION_MODEL_MAP[section]
    validated = model_cls.model_validate(payload)
    dumped = validated.model_dump()
    if section == "education" and dumped["timeline"].get("courseworkEndDate") is None:
        dumped["timeline"].pop("courseworkEndDate", None)
    if section == "skills" and dumped.get("proficiencyLevel") is None:
        dumped.pop("proficiencyLevel", None)
    return dumped


class ProfileSectionCounts(BaseModel):
    """Summary item counts across all 9 embedded profile sections plus archives."""

    focusAreas: int = 0
    skills: int = 0
    languages: int = 0
    experiences: int = 0
    education: int = 0
    projects: int = 0
    volunteering: int = 0
    achievements: int = 0
    interests: int = 0
    resumes: int = 0
    coverLetters: int = 0


class KeptEntrySchema(BaseModel):
    """An entry of the Career Database, by the title people know it by."""

    section: str
    title: str


class EarlierResumeResponse(BaseModel):
    """
    What the next Generalist Online Resume can keep of the last one saved; without
    `entries` there is none.
    """

    saved_at: str = ""
    entries: list[KeptEntrySchema] = Field(default_factory=list)
    # Titles of its entries deleted since, and the entries added since.
    removed: list[str] = Field(default_factory=list)
    added: list[KeptEntrySchema] = Field(default_factory=list)
    # The languages whose saved summary can stay as it is.
    summary_languages: list[str] = Field(default_factory=list)
    # False when a summary no longer says what the Career Database says.
    summary_kept: bool = False


class ProfessionalProfileResponse(BaseModel):
    """Complete serialized `professionals` profile snapshot with section counts."""

    profile: dict[str, Any]
    counts: ProfileSectionCounts


class EmbeddedItemMutationResponse(BaseModel):
    """Response after creating or updating an embedded profile section entry."""

    section: ProfileSectionName
    item_id: str
    item: dict[str, Any]
    profile: dict[str, Any]
    counts: ProfileSectionCounts


class SimilarEntryResponse(BaseModel):
    """A stored entry resembling one being added (see `src/db/entry_similarity.py`)."""

    item_id: str
    label: str
    score: float
    identical: bool


class SimilarEntriesResponse(BaseModel):
    """Stored entries identical or similar to a candidate entry, best match first."""

    section: ProfileSectionName
    matches: list[SimilarEntryResponse] = Field(default_factory=list)


class EmbeddedItemDeleteResponse(BaseModel):
    """Response after deleting an embedded profile section entry."""

    section: ProfileSectionName
    item_id: str
    deleted: bool = True
    cleaned_skill_refs: int = 0
    profile: dict[str, Any]
    counts: ProfileSectionCounts


class ArchivedDocumentSchema(BaseModel):
    """Summary representation of a saved record in `resumes` or `coverLetters`."""

    id: str
    collection: DocumentArchiveCollection
    target_language: str = ""
    target_role: str = ""
    target_company: str = ""
    target_country: str = ""
    template_used: str = ""
    generated_at: str = ""
    pdf_url: str = ""
    has_latex: bool = False


class ArchivedDocumentPagesResponse(BaseModel):
    """How many pages an archived document has."""

    page_count: int = Field(ge=1)


class ArchivedDocumentsResponse(BaseModel):
    """Archived generated resumes and cover letters linked to the active profile."""

    resumes: list[ArchivedDocumentSchema] = Field(default_factory=list)
    cover_letters: list[ArchivedDocumentSchema] = Field(default_factory=list)


class ArchivedDocumentRef(BaseModel):
    """One saved resume or cover letter."""

    collection: DocumentArchiveCollection
    doc_id: str = Field(min_length=1, max_length=64)


class SaveArchivedDocumentsRequest(BaseModel):
    """Saved documents to copy into a folder picked on this computer."""

    items: list[ArchivedDocumentRef] = Field(min_length=1, max_length=500)
    destination_dir: str = Field(min_length=1, max_length=1024)
    professional_id: str | None = None


class DeleteArchivedDocumentResponse(BaseModel):
    """Outcome of deleting an archived resume or cover letter record."""

    collection: DocumentArchiveCollection
    doc_id: str
    deleted: bool = True
    cloudinary_deleted: bool = False


class DeployPortfolioResponse(BaseModel):
    """Outcome of manually triggering a `PLL-Portfolio` GitHub Actions rebuild."""

    triggered: bool
    detail: str
