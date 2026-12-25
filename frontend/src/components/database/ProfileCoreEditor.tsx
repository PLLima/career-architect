import { ExternalLink, Lock, Pencil, Save, X } from 'lucide-react';
import { useId, useState } from 'react';
import type {
  ProfessionalCoreUpdateRequest,
  ProfessionalProfile,
  ProfileLocale,
} from '../../api/profileTypes';
import { forgetDraft, keptDraftOf } from '../../hooks/useKeptDraft';
import {
  compactLinkLabel,
  isHttpUrl,
  normalizeDisplayHref,
} from '../../utils/displayLinks';
import { PROFILE_DRAFT_KEY } from '../../utils/unsavedForms';
import { getShownWebsiteProjects, getWebsiteMaxProjects } from '../../utils/websiteSlots';
import { LocaleToggleGroup } from './LocalizedFields';
import { ProfileCoreForm } from './ProfileCoreForm';
import { AUTO_PAGE_CAP_LABEL, CORE_CARD_CLASS, CORE_GRID_CLASS } from './profileCoreLayout';
import { FormattedCareerText } from './RichTextEditor';
import { pickLocalized } from './sectionMeta';
import { FORM_GRID_2_CLASS } from './SectionModalHelpers';

interface ProfileCoreEditorProps {
  profile: ProfessionalProfile;
  saving: boolean;
  onSave: (payload: ProfessionalCoreUpdateRequest) => Promise<boolean>;
}

function ReadOnlyField({
  label,
  value,
  lang,
  isLink = false,
}: {
  label: string;
  value: string;
  lang?: string;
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
            className="inline-flex max-w-full items-center gap-1 truncate text-xs font-medium text-accent hover:underline"
          >
            <span className="truncate">{compactLinkLabel(display)}</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        ) : (
          <p lang={lang} className="cursor-text select-text break-words text-xs text-text-primary">
            <FormattedCareerText text={display} />
          </p>
        )
      ) : (
        <p className="text-xs italic text-text-muted">Not set</p>
      )}
    </div>
  );
}

export function ProfileCoreEditor({
  profile,
  saving,
  onSave,
}: ProfileCoreEditorProps) {
  const formId = useId();
  const [activeLocale, setActiveLocale] = useState<ProfileLocale>('en');
  // A form that was left without saving is open again.
  const [isEditing, setIsEditing] = useState(() => keptDraftOf(PROFILE_DRAFT_KEY) !== null);

  const close = () => {
    forgetDraft(PROFILE_DRAFT_KEY);
    setIsEditing(false);
  };

  const handleSave = async (draft: ProfessionalCoreUpdateRequest) => {
    if (await onSave(draft)) {
      close();
    }
  };

  const shownProjectCount = getShownWebsiteProjects(profile).length;

  const pageCapLabel =
    profile.metadata?.resumeMaxPages === 1
      ? '1 page'
      : profile.metadata?.resumeMaxPages === 2
        ? '2 pages'
        : AUTO_PAGE_CAP_LABEL;

  return (
    <div className="@container space-y-5">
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
                onClick={close}
                className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary disabled:opacity-50"
              >
                <X className="h-3.5 w-3.5" />
                Cancel
              </button>
              <button
                type="submit"
                form={formId}
                disabled={saving}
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
          className={CORE_GRID_CLASS}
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
              lang={activeLocale}
            />
            <ReadOnlyField
              label={`Tagline (${activeLocale.toUpperCase()})`}
              value={pickLocalized(profile.i18n_strings?.tagline, activeLocale)}
              lang={activeLocale}
            />
            <div className="space-y-0.5">
              <span className="block text-[11px] font-medium text-text-muted">
                About / Summary Seed ({activeLocale.toUpperCase()})
              </span>
              <p
                lang={activeLocale}
                className="cursor-text select-text text-xs leading-relaxed text-text-secondary"
              >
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
                label="Default Language"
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
        <ProfileCoreForm
          id={formId}
          profile={profile}
          activeLocale={activeLocale}
          onSave={(draft) => void handleSave(draft)}
        />
      )}
    </div>
  );
}
