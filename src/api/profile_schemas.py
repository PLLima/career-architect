"""
Pydantic v2 schemas and strict validators for the Career Database & Portfolio
Manager CRUD API, mirroring `def-database-structure.md` verbatim.
"""

from __future__ import annotations

import copy
import re
from collections.abc import Callable
from typing import Annotated, Any, ClassVar, Literal, Self

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    ValidationError,
    ValidationInfo,
    field_validator,
    model_validator,
)

from src.api.entered_values import DRAFT, checked, entered_value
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
    SKILL_GROUPS,
    START_HINT,
    check_bullets,
    check_languages,
    check_line,
    check_month,
    check_period,
    check_text,
    check_whole_number,
)
from src.utils.skill_sorter import is_soft_skill_category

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


def _field_name(info: ValidationInfo[Any]) -> str:
    """The field as people know it: "Brief Description" for `briefDescription`."""
    return re.sub(r"(?<!^)(?=[A-Z])", " ", info.field_name or "text").title()


def _named[T](check: Callable[[object], T], *, is_kept: bool = True) -> BeforeValidator:
    """
    A check whose error starts with the name of the field. A draft keeps the value that
    fails it, unless no field shows it (`is_kept`).
    """

    def validate(value: object, info: ValidationInfo[Any]) -> object:
        with entered_value(info if is_kept else None):
            try:
                return check(value)
            except ValueError as exc:
                raise ValueError(f"{_field_name(info)}: {exc}") from exc
        return value

    return BeforeValidator(validate)


def _whole_number(minimum: int, maximum: int) -> BeforeValidator:
    return _named(lambda value: check_whole_number(value, minimum, maximum), is_kept=False)


_DisplayOrder = Annotated[int, _whole_number(0, MAX_POSITION)]
_PriorityScore = Annotated[int, _whole_number(0, MAX_POSITION)]
_ProficiencyLevel = Annotated[int, _whole_number(1, 5)]
_WebsiteProjects = Annotated[int, _whole_number(1, WEBSITE_MAX_PROJECTS_LIMIT)]
_Link = Annotated[str, Field(max_length=MAX_LINK_CHARS), checked(check_link)]

# A name or a title, a description, and a list of bullets, each in every language.
_Line = Annotated[dict[str, str], _named(lambda raw: check_languages(raw or {}, check_line))]
_Text = Annotated[dict[str, str], _named(lambda raw: check_languages(raw or {}, check_text))]
_Bullets = Annotated[
    dict[str, list[str]], _named(lambda raw: check_languages(raw or {}, check_bullets))
]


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


_SkillIds = Annotated[list[str], BeforeValidator(_clean_str_list)]


def _required_line(what: str, max_chars: int) -> Callable[[object], str]:
    def check(raw: object) -> str:
        line = check_line(raw, max_chars)
        if not line:
            raise ValueError(f"Enter {what}.")
        return line

    return check


def _skill_group(raw: object) -> str:
    """The group of a skill; a usual one is written in one way, because documents look for it."""
    group = _required_line("the sub-category", 120)(raw)
    return next((usual for usual in SKILL_GROUPS if usual.lower() == group.lower()), group)


def _required_email(raw: str) -> str:
    email = check_email(raw)
    if not email:
        raise ValueError("Enter your email address.")
    return email


_CountryNames = Annotated[_Line, checked(check_country_names)]


OPTIONAL_CONTACT_FIELDS: tuple[str, ...] = ("phone", "website", "linkedin", "github")


class ContactInput(BaseModel):
    """Candidate contact block matching `professionals.contact`."""

    email: Annotated[str, Field(max_length=MAX_EMAIL_CHARS), checked(_required_email)]
    phone: Annotated[str, Field(max_length=64), checked(check_phone)] | None = None
    website: (
        Annotated[str, Field(max_length=MAX_LINK_CHARS), checked(check_website)] | None
    ) = None
    linkedin: (
        Annotated[str, Field(max_length=MAX_LINK_CHARS), checked(check_linkedin)] | None
    ) = None
    github: (
        Annotated[str, Field(max_length=MAX_LINK_CHARS), checked(check_github)] | None
    ) = None

    @field_validator(*OPTIONAL_CONTACT_FIELDS)
    @classmethod
    def _blank_is_none(cls, val: str | None) -> str | None:
        return val or None


class ProfessionalMetadataInput(BaseModel):
    """Profile metadata matching `professionals.metadata` while preserving custom keys."""

    model_config = ConfigDict(extra="allow")

    profilePicturePath: Annotated[
        str, Field(max_length=MAX_LINK_CHARS), checked(check_picture_link)
    ] = ""
    defaultLanguage: Literal["en", "fr", "pt-br"] = "en"
    resumeMaxPages: int | None = Field(default=None, ge=1, le=2)
    # Most projects the portfolio website shows (see `src/db/website_slots.py`).
    websiteMaxProjects: _WebsiteProjects = DEFAULT_WEBSITE_MAX_PROJECTS


class I18nStringsInput(BaseModel):
    """Localized hero tagline and about narrative matching `professionals.i18n_strings`."""

    tagline: _Line = Field(default_factory=dict)
    about: _Text = Field(default_factory=dict)


class ProfessionalCoreUpdateRequest(BaseModel):
    """Payload for updating top-level profile identity, contacts, location, and bio."""

    name: Annotated[str, checked(_required_line("your name", 200))]
    contact: ContactInput
    location: _Line = Field(default_factory=dict)
    metadata: ProfessionalMetadataInput = Field(default_factory=ProfessionalMetadataInput)
    i18n_strings: I18nStringsInput = Field(default_factory=I18nStringsInput)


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
    type: Literal[
        "",
        "degree",
        "language_course",
        "technical_course",
        "high_school",
        "middle_school",
        "certification",
    ] = ""


class InterestMetadata(BaseModel):
    """Metadata for `interests` items."""

    showOnWebsite: bool = True
    displayOrder: _DisplayOrder = 0


class AchievementMetadata(BaseModel):
    """Metadata for `achievements` items."""

    displayTitle: _Line = Field(default_factory=dict)
    linkText: _Line = Field(default_factory=dict)
    showOnWebsite: bool = True
    # Whether it shows a result or only that the person took part; "" lets the app tell.
    outcome: Literal["", "result", "participation"] = ""


class TimelineInput(BaseModel):
    """
    Standard YearMonth timeline. `endDate=None` represents Present/Ongoing; an empty one is
    still to be entered, which only a draft can hold.
    """

    startDate: Annotated[str, _month(START_HINT, required=True)] = Field(
        default="", validate_default=True
    )
    endDate: Annotated[str, _month(END_HINT, required=True)] | None = None

    @model_validator(mode="after")
    def _ends_after_it_starts(self, info: ValidationInfo[Any]) -> Self:
        with entered_value(info):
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
    def _coursework_ends_after_it_starts(self, info: ValidationInfo[Any]) -> Self:
        with entered_value(info):
            check_period(self.startDate, self.courseworkEndDate)
        return self


class EntryInput(BaseModel):
    """An entry of the Career Database, which is known by the texts it needs."""

    # Each text an entry needs in at least one language, and how the error calls it.
    REQUIRED_TEXTS: ClassVar[dict[str, str]]

    @model_validator(mode="after")
    def _says_what_it_is(self, info: ValidationInfo[Any]) -> Self:
        with entered_value(info):
            for field, what in self.REQUIRED_TEXTS.items():
                if not any(getattr(self, field).values()):
                    raise ValueError(f"Enter {what}.")
        return self


class FocusAreaItemInput(EntryInput):
    """Schema for `professionals.focusAreas[]`."""

    REQUIRED_TEXTS = {"title": "the title"}

    icon: str = Field(default="Code", pattern=r"^[A-Za-z][A-Za-z0-9-]{0,63}$")
    title: _Line = Field(default_factory=dict)
    description: _Text = Field(default_factory=dict)
    metadata: DisplayOrderActiveMetadata = Field(
        default_factory=DisplayOrderActiveMetadata
    )


def _skill_category(raw: object) -> object:
    """One of the two categories, also written as "Hard Skill" or "soft skills"."""
    if is_soft_skill_category(raw):
        return "soft_skill"
    return "hard_skill" if isinstance(raw, str) and "hard" in raw.lower() else raw


class SkillItemInput(EntryInput):
    """Schema for `professionals.skills[]`."""

    REQUIRED_TEXTS = {"name": "the name of the skill"}

    category: Annotated[
        Literal["hard_skill", "soft_skill"], BeforeValidator(_skill_category)
    ]
    subCategory: Annotated[str, checked(_skill_group)]
    name: _Line = Field(default_factory=dict)
    proficiencyLevel: _ProficiencyLevel | None = None
    metadata: DisplayOrderMetadata = Field(default_factory=DisplayOrderMetadata)


class LanguageItemInput(EntryInput):
    """Schema for `professionals.languages[]`."""

    REQUIRED_TEXTS = {"language": "the language", "level": "the level"}

    language: _Line = Field(default_factory=dict)
    level: _Line = Field(default_factory=dict)
    frameworkOrStandard: Annotated[str, _named(lambda raw: check_line(raw, 64))] = ""
    metadata: DisplayOrderMetadata = Field(default_factory=DisplayOrderMetadata)


class ExperienceItemInput(EntryInput):
    """Schema for `professionals.experiences[]`."""

    REQUIRED_TEXTS = {"title": "the role title", "company": "the company"}

    companyUrl: _Link = ""
    timeline: TimelineInput
    metadata: ShowOnWebsiteMetadata = Field(default_factory=ShowOnWebsiteMetadata)
    title: _Line = Field(default_factory=dict)
    company: _Line = Field(default_factory=dict)
    location: _Line = Field(default_factory=dict)
    briefDescription: _Text = Field(default_factory=dict)
    detailedDescription: _Bullets = Field(default_factory=dict)
    techStackRefs: _SkillIds = Field(default_factory=list)


class EducationItemInput(EntryInput):
    """Schema for `professionals.education[]`."""

    REQUIRED_TEXTS = {"institution": "the institution", "degree": "the degree or program"}

    institutionUrl: _Link = ""
    timeline: EducationTimelineInput
    metadata: EducationMetadata = Field(default_factory=EducationMetadata)
    degree: _Line = Field(default_factory=dict)
    institution: _Line = Field(default_factory=dict)
    country: _CountryNames = Field(default_factory=dict)
    briefDescription: _Text = Field(default_factory=dict)
    highlights: _Bullets = Field(default_factory=dict)
    detailedDescription: _Bullets = Field(default_factory=dict)
    resumeDescription: _Text = Field(default_factory=dict)


class ProjectItemInput(EntryInput):
    """Schema for `professionals.projects[]`."""

    REQUIRED_TEXTS = {"name": "the name of the project"}

    url: _Link = ""
    timeline: TimelineInput
    metadata: ProjectMetadata = Field(default_factory=ProjectMetadata)
    name: _Line = Field(default_factory=dict)
    briefDescription: _Text = Field(default_factory=dict)
    detailedDescription: _Bullets = Field(default_factory=dict)
    techStackRefs: _SkillIds = Field(default_factory=list)


class VolunteeringItemInput(EntryInput):
    """Schema for `professionals.volunteering[]`."""

    REQUIRED_TEXTS = {"roleTitle": "the role title", "organization": "the organization"}

    organizationUrl: _Link = ""
    timeline: TimelineInput
    metadata: ShowOnWebsiteMetadata = Field(default_factory=ShowOnWebsiteMetadata)
    roleTitle: _Line = Field(default_factory=dict)
    organization: _Line = Field(default_factory=dict)
    location: _Line = Field(default_factory=dict)
    briefDescription: _Text = Field(default_factory=dict)
    detailedDescription: _Bullets = Field(default_factory=dict)


class AchievementItemInput(EntryInput):
    """Schema for `professionals.achievements[]`."""

    REQUIRED_TEXTS = {"event": "the event or award"}

    link: _Link = ""
    dateIssued: list[Annotated[str, _month(ISSUED_HINT, required=True)]] = Field(
        default_factory=list, validate_default=True
    )
    metadata: AchievementMetadata = Field(default_factory=AchievementMetadata)
    event: _Line = Field(default_factory=dict)
    eventType: _Line = Field(default_factory=dict)
    awardOrRole: _Line = Field(default_factory=dict)
    issuer: _Line = Field(default_factory=dict)

    @field_validator("dateIssued", mode="before")
    @classmethod
    def _one_or_more_dates(cls, val: Any) -> Any:
        return [val] if isinstance(val, str) else val

    @field_validator("dateIssued")
    @classmethod
    def _each_date_once(cls, val: list[str], info: ValidationInfo[Any]) -> list[str]:
        with entered_value(info):
            if not val:
                raise ValueError(ISSUED_HINT)
        return list(dict.fromkeys(val))


class InterestItemInput(EntryInput):
    """Schema for `professionals.interests[]`."""

    REQUIRED_TEXTS = {"title": "the title"}

    title: _Line = Field(default_factory=dict)
    description: _Text = Field(default_factory=dict)
    metadata: InterestMetadata = Field(default_factory=InterestMetadata)


SECTION_MODEL_MAP: dict[ProfileSectionName, type[EntryInput]] = {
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


def _stored_item(section: ProfileSectionName, validated: EntryInput) -> dict[str, Any]:
    dumped = validated.model_dump()
    if section == "education" and dumped["timeline"].get("courseworkEndDate") is None:
        dumped["timeline"].pop("courseworkEndDate", None)
    if section == "skills" and dumped.get("proficiencyLevel") is None:
        dumped.pop("proficiencyLevel", None)
    return dumped


def validate_section_item_payload(
    section: ProfileSectionName, payload: dict[str, Any]
) -> dict[str, Any]:
    """Validate and normalize an embedded section item against `def-database-structure.md`."""
    return _stored_item(section, SECTION_MODEL_MAP[section].model_validate(payload))


def _drop_value(item: dict[str, Any], path: tuple[int | str, ...]) -> bool:
    """Removes the value at `path`, or the closest one around it that has a name."""
    holder, name = None, ""
    inner: Any = item
    for part in path:
        if not isinstance(inner, dict) or part not in inner:
            break
        holder, name = inner, str(part)
        inner = inner[part]
    if holder is None:
        return False
    del holder[name]
    return True


def validate_draft_item(section: ProfileSectionName, payload: dict[str, Any]) -> dict[str, Any]:
    """
    A draft as its form shows it. A value that somebody still has to enter or correct stays
    (see `entered_values`), and one that no field could show, such as a level of 4.5, is left
    out. Saving the draft checks everything.
    """
    item = copy.deepcopy(payload)
    while True:
        try:
            draft = SECTION_MODEL_MAP[section].model_validate(item, context=DRAFT)
        except ValidationError as exc:
            dropped = [_drop_value(item, error["loc"]) for error in exc.errors()]
            if not any(dropped):
                raise
        else:
            return _stored_item(section, draft)


class ProfileSectionCounts(BaseModel):
    """How many entries, saved documents and applications there are."""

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
    applications: int = 0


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


class DocumentApplication(BaseModel):
    """An application a saved document belongs to, and where it stands."""

    id: str
    stage: str
    state: str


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
    applications: list[DocumentApplication] = Field(default_factory=list)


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
