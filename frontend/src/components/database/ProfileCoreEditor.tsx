import { ExternalLink, Lock, Pencil, Save, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SelectMenu } from '../ui/SelectMenu';
import { FORM_GRID_2_CLASS, FORM_GRID_3_CLASS } from './SectionModalHelpers';
import {
  type ProfessionalCoreUpdateRequest,
  type ProfessionalProfile,
  type ProfileLocale,
} from '../../api/profileTypes';
import {
  compactLinkLabel,
  isHttpUrl,
  normalizeDisplayHref,
} from '../../utils/displayLinks';
import { openViaTauriIfAvailable } from '../../utils/pdfLinks';
import { LocaleToggleGroup, LocalizedStringInput } from './LocalizedFields';
import { FormattedCareerText } from './RichTextEditor';
import { pickLocalized } from './sectionMeta';
import {
  WEBSITE_MAX_PROJECTS_LIMIT,
  getShownWebsiteProjects,
  getWebsiteMaxProjects,
} from '../../utils/websiteSlots';

interface ProfileCoreEditorProps {
  profile: ProfessionalProfile;
  saving: boolean;
  onSave: (payload: ProfessionalCoreUpdateRequest) => Promise<boolean>;
}

const INPUT_CLASS =
  'h-8 w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 text-xs text-text-primary outline-none focus:border-accent';

/**
 * Profile Core cards stretch to the tallest card in their grid row, so their
 * content is centered vertically to avoid a block of empty space at the bottom
 * of the shorter card.
 */
/** Mirrors `SENIOR_RESUME_YOE_THRESHOLD` in `src/utils/pdf_compiler.py`. */
const AUTO_TWO_PAGE_MIN_YEARS = 8;
const AUTO_PAGE_CAP_LABEL = 'Auto (by years of experience)';
const AUTO_PAGE_CAP_HINT =
  `Auto keeps Targeted Resumes to 1 page and allows 2 pages from ${AUTO_TWO_PAGE_MIN_YEARS}+ ` +
  "years of full-time experience (internships, tutoring and volunteering don't count).";

const CORE_CARD_CLASS =
  'flex flex-col justify-center gap-3 rounded-xl border border-border-subtle bg-surface-panel p-4';

function buildCoreDraft(
  profile: ProfessionalProfile,
): ProfessionalCoreUpdateRequest {
  return {
    name: profile.name ?? '',
    contact: {
      email: profile.contact?.email ?? '',
      phone: profile.contact?.phone ?? '',
      website: profile.contact?.website ?? '',
      linkedin: profile.contact?.linkedin ?? '',
      github: profile.contact?.github ?? '',
    },
    location: { ...(profile.location ?? {}) },
    metadata: {
      ...(profile.metadata ?? {}),
      profilePicturePath: profile.metadata?.profilePicturePath ?? '',
      defaultLanguage: profile.metadata?.defaultLanguage ?? 'en',
      resumeMaxPages: profile.metadata?.resumeMaxPages ?? null,
      websiteMaxProjects: getWebsiteMaxProjects(profile),
    },
    i18n_strings: {
      tagline: { ...(profile.i18n_strings?.tagline ?? {}) },
      about: { ...(profile.i18n_strings?.about ?? {}) },
    },
  };
}

function ReadOnlyField({
  label,
  value,
  isLink = false,
}: {
  label: string;
  value: string;
  isLink?: boolean;
}) {
  const display = value.trim();
  const href = isLink ? normalizeDisplayHref(display) : '';
  return (
    <div className="space-y-0.5">
      <span className="block text-[11px] font-medium text-text-muted">
        {label}
      </span>
      {display ? (
        isLink ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            title={href}
            onClick={(e) => {
              e.preventDefault();
              void openViaTauriIfAvailable(href);
            }}
            className="inline-flex max-w-full items-center gap-1 truncate text-xs font-medium text-accent hover:underline"
          >
            <span className="truncate">{compactLinkLabel(display)}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        ) : (
          <p className="cursor-text select-text break-words text-xs text-text-primary">
            {display}
          </p>
        )
      ) : (
        <p className="text-xs italic text-text-muted/70">Not set</p>
      )}
    </div>
  );
}

export function ProfileCoreEditor({
  profile,
  saving,
  onSave,
}: ProfileCoreEditorProps) {
  const [draft, setDraft] = useState<ProfessionalCoreUpdateRequest>(() =>
    buildCoreDraft(profile),
  );
  const [activeLocale, setActiveLocale] = useState<ProfileLocale>('en');
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    setDraft(buildCoreDraft(profile));
  }, [profile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await onSave(draft);
    if (ok) {
      setIsEditing(false);
    }
  };

  const handleCancel = () => {
    setDraft(buildCoreDraft(profile));
    setIsEditing(false);
  };

  const shownProjectCount = getShownWebsiteProjects(profile).length;

  const setWebsiteMaxProjects = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    setDraft({
      ...draft,
      metadata: {
        ...draft.metadata,
        websiteMaxProjects: Number.isNaN(parsed)
          ? undefined
          : Math.min(Math.max(parsed, 1), WEBSITE_MAX_PROJECTS_LIMIT),
      },
    });
  };

  const pageCapLabel =
    profile.metadata?.resumeMaxPages === 1
      ? '1 page'
      : profile.metadata?.resumeMaxPages === 2
        ? '2 pages'
        : AUTO_PAGE_CAP_LABEL;

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="cursor-text select-text text-base font-semibold text-text-primary">
              Profile Core &amp; Identity
            </h2>
            {!isEditing && (
              <span className="cursor-text select-text inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface-elevated px-2 py-0.5 text-[10px] font-medium text-text-muted">
                <Lock className="h-2.5 w-2.5" />
                Locked
              </span>
            )}
          </div>
          <p className="cursor-text select-text text-xs text-text-muted">
            Your name, contact details, location, multilingual tagline and bio,
            and document defaults.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <LocaleToggleGroup
            value={activeLocale}
            onChange={setActiveLocale}
            ariaLabel="Profile editor language"
          />

          {!isEditing ? (
            <button
              type="button"
              onClick={() => setIsEditing(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-semibold text-text-primary transition hover:border-accent hover:text-accent"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit Profile Core
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={handleCancel}
                className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" />
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  saving || !draft.name.trim() || !draft.contact.email.trim()
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? 'Saving...' : 'Save Core Profile'}
              </button>
            </>
          )}
        </div>
      </div>

      {!isEditing ? (
        <div
          data-testid="profile-core-readonly"
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
        >
          <div data-testid="profile-core-identity-card" className={CORE_CARD_CLASS}>
            <h3 className="cursor-text select-text text-xs font-semibold uppercase tracking-wide text-text-muted">
              Identity &amp; Contact
            </h3>
            <ReadOnlyField label="Full Name" value={profile.name ?? ''} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <ReadOnlyField
                label="Email"
                value={profile.contact?.email ?? ''}
              />
              <ReadOnlyField
                label="Phone"
                value={profile.contact?.phone ?? ''}
              />
            </div>
            <ReadOnlyField
              label="Website"
              value={profile.contact?.website ?? ''}
              isLink
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <ReadOnlyField
                label="LinkedIn"
                value={profile.contact?.linkedin ?? ''}
                isLink
              />
              <ReadOnlyField
                label="GitHub"
                value={profile.contact?.github ?? ''}
                isLink
              />
            </div>
          </div>

          <div data-testid="profile-core-bio-card" className={CORE_CARD_CLASS}>
            <h3 className="cursor-text select-text text-xs font-semibold uppercase tracking-wide text-text-muted">
              Localized Bio, Location &amp; Metadata
            </h3>
            <ReadOnlyField
              label={`Location (${activeLocale.toUpperCase()})`}
              value={pickLocalized(profile.location, activeLocale)}
            />
            <ReadOnlyField
              label={`Tagline (${activeLocale.toUpperCase()})`}
              value={pickLocalized(profile.i18n_strings?.tagline, activeLocale)}
            />
            <div className="space-y-0.5">
              <span className="block text-[11px] font-medium text-text-muted">
                About / Summary Seed ({activeLocale.toUpperCase()})
              </span>
              <p className="cursor-text select-text text-xs leading-relaxed text-text-secondary">
                <FormattedCareerText
                  text={pickLocalized(profile.i18n_strings?.about, activeLocale)}
                />
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 border-t border-border-subtle pt-3 sm:grid-cols-3">
              <div className="min-w-0 sm:col-span-2">
                <ReadOnlyField
                  label="Profile Picture Path"
                  value={profile.metadata?.profilePicturePath ?? ''}
                  isLink={isHttpUrl(profile.metadata?.profilePicturePath)}
                />
              </div>
              <ReadOnlyField
                label="Default Lang"
                value={(profile.metadata?.defaultLanguage ?? 'en').toUpperCase()}
              />
            </div>
            <div className={FORM_GRID_2_CLASS}>
              <ReadOnlyField
                label="Targeted Resume Page Cap Override"
                value={pageCapLabel}
              />
              <ReadOnlyField
                label="Projects Shown on Website (max)"
                value={`${getWebsiteMaxProjects(profile)} (${shownProjectCount} shown now)`}
              />
            </div>
          </div>
        </div>
      ) : (
        <div
          data-testid="profile-core-editable"
          className="grid grid-cols-1 gap-4 md:grid-cols-2"
        >
          <div data-testid="profile-core-identity-card" className={CORE_CARD_CLASS}>
            <h3 className="cursor-text select-text text-xs font-semibold uppercase tracking-wide text-text-muted">
              Identity &amp; Contact
            </h3>
            <div className="space-y-1">
              <label
                htmlFor="core-name"
                className="block leading-5 text-xs font-medium text-text-secondary"
              >
                Full Name *
              </label>
              <input
                id="core-name"
                type="text"
                required
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                className={INPUT_CLASS}
              />
            </div>
            <div className={FORM_GRID_2_CLASS}>
              <div className="space-y-1">
                <label
                  htmlFor="core-email"
                  className="block leading-5 text-xs font-medium text-text-secondary"
                >
                  Email *
                </label>
                <input
                  id="core-email"
                  type="email"
                  required
                  value={draft.contact.email}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      contact: { ...draft.contact, email: e.target.value },
                    })
                  }
                  className={INPUT_CLASS}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="core-phone"
                  className="block leading-5 text-xs font-medium text-text-secondary"
                >
                  Phone (Optional)
                </label>
                <input
                  id="core-phone"
                  type="text"
                  value={draft.contact.phone ?? ''}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      contact: { ...draft.contact, phone: e.target.value },
                    })
                  }
                  className={INPUT_CLASS}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="core-website"
                className="block leading-5 text-xs font-medium text-text-secondary"
              >
                Website
              </label>
              <input
                id="core-website"
                type="text"
                value={draft.contact.website}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    contact: { ...draft.contact, website: e.target.value },
                  })
                }
                className={INPUT_CLASS}
              />
            </div>
            <div className={FORM_GRID_2_CLASS}>
              <div className="space-y-1">
                <label
                  htmlFor="core-linkedin"
                  className="block leading-5 text-xs font-medium text-text-secondary"
                >
                  LinkedIn URL
                </label>
                <input
                  id="core-linkedin"
                  type="text"
                  value={draft.contact.linkedin}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      contact: { ...draft.contact, linkedin: e.target.value },
                    })
                  }
                  className={INPUT_CLASS}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="core-github"
                  className="block leading-5 text-xs font-medium text-text-secondary"
                >
                  GitHub URL
                </label>
                <input
                  id="core-github"
                  type="text"
                  value={draft.contact.github}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      contact: { ...draft.contact, github: e.target.value },
                    })
                  }
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          </div>

          <div data-testid="profile-core-bio-card" className={CORE_CARD_CLASS}>
            <h3 className="cursor-text select-text text-xs font-semibold uppercase tracking-wide text-text-muted">
              Localized Bio, Location &amp; Metadata
            </h3>
            <LocalizedStringInput
              label="Location"
              value={draft.location}
              activeLocale={activeLocale}
              onChange={(location) => setDraft({ ...draft, location })}
              placeholder="Paris Area, France"
            />
            <LocalizedStringInput
              label="Tagline"
              value={draft.i18n_strings.tagline}
              activeLocale={activeLocale}
              onChange={(tagline) =>
                setDraft({
                  ...draft,
                  i18n_strings: { ...draft.i18n_strings, tagline },
                })
              }
            />
            <LocalizedStringInput
              label="About / Summary Seed"
              value={draft.i18n_strings.about}
              activeLocale={activeLocale}
              multiline
              richText
              onChange={(about) =>
                setDraft({
                  ...draft,
                  i18n_strings: { ...draft.i18n_strings, about },
                })
              }
            />
            <div className={FORM_GRID_3_CLASS}>
              <div className="space-y-1 sm:col-span-2">
                <label
                  htmlFor="core-photo"
                  className="block leading-5 text-xs font-medium text-text-secondary"
                >
                  Profile Picture Path
                </label>
                <input
                  id="core-photo"
                  type="text"
                  value={draft.metadata.profilePicturePath}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      metadata: {
                        ...draft.metadata,
                        profilePicturePath: e.target.value,
                      },
                    })
                  }
                  className={INPUT_CLASS}
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor="core-default-lang"
                  className="block leading-5 text-xs font-medium text-text-secondary"
                >
                  Default Lang
                </label>
                <SelectMenu
                  id="core-default-lang"
                  value={draft.metadata.defaultLanguage}
                  onChange={(defaultLanguage) =>
                    setDraft({
                      ...draft,
                      metadata: { ...draft.metadata, defaultLanguage },
                    })
                  }
                  options={[
                    { value: 'en', label: 'EN' },
                    { value: 'fr', label: 'FR' },
                    { value: 'pt-br', label: 'PT-BR' },
                  ]}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="core-max-pages"
                className="block leading-5 text-xs font-medium text-text-secondary"
              >
                Targeted Resume Page Cap Override
              </label>
              <SelectMenu
                id="core-max-pages"
                ariaDescribedBy="core-max-pages-hint"
                className="h-8 w-full sm:w-64"
                value={String(draft.metadata.resumeMaxPages ?? '')}
                onChange={(next) =>
                  setDraft({
                    ...draft,
                    metadata: {
                      ...draft.metadata,
                      resumeMaxPages: next ? Number(next) : null,
                    },
                  })
                }
                options={[
                  { value: '', label: AUTO_PAGE_CAP_LABEL },
                  { value: '1', label: '1 page' },
                  { value: '2', label: '2 pages' },
                ]}
              />
              <p
                id="core-max-pages-hint"
                className="cursor-text select-text text-[11px] leading-4 text-text-muted"
              >
                {AUTO_PAGE_CAP_HINT}
              </p>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="core-website-max-projects"
                className="block leading-5 text-xs font-medium text-text-secondary"
              >
                Projects Shown on Website (max)
              </label>
              <input
                id="core-website-max-projects"
                type="number"
                min={1}
                max={WEBSITE_MAX_PROJECTS_LIMIT}
                step={1}
                aria-describedby="core-website-max-projects-hint"
                value={draft.metadata.websiteMaxProjects ?? ''}
                onChange={(e) => setWebsiteMaxProjects(e.target.value)}
                className={`${INPUT_CLASS} sm:w-32`}
              />
              <p
                id="core-website-max-projects-hint"
                className="cursor-text select-text text-[11px] leading-4 text-text-muted"
              >
                {shownProjectCount} shown now. Showing one more project than this asks which
                shown project to hide.
              </p>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
