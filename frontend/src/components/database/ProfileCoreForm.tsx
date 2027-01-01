import type {
  ProfessionalCoreUpdateRequest,
  ProfessionalProfile,
  ProfileLocale,
} from '../../api/profileTypes';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import {
  checkEmail,
  checkGitHub,
  checkLinkedIn,
  checkName,
  checkPictureLink,
  checkWebsite,
} from '../../utils/contactChecks';
import { buildCoreDraft } from '../../utils/profileCore';
import { WEBSITE_MAX_PROJECTS_LIMIT, getShownWebsiteProjects } from '../../utils/websiteSlots';
import { CheckedField, FIELD_LABEL_CLASS } from '../ui/CheckedField';
import { PhoneField } from '../ui/PhoneField';
import { RestoredDraftNote } from '../ui/RestoredDraftNote';
import { SelectMenu } from '../ui/SelectMenu';
import { WholeNumberField } from '../ui/WholeNumberField';
import { LocalizedStringInput } from './LocalizedFields';
import { AUTO_PAGE_CAP_LABEL, CORE_CARD_CLASS, CORE_GRID_CLASS } from './profileCoreLayout';
import { FORM_GRID_2_CLASS, FORM_GRID_3_CLASS } from './SectionModalHelpers';
import { PROFILE_DRAFT_KEY } from '../../utils/workKeys';

/** Mirrors `SENIOR_RESUME_YOE_THRESHOLD` in `src/utils/pdf_compiler.py`. */
const AUTO_TWO_PAGE_MIN_YEARS = 8;
const AUTO_PAGE_CAP_HINT =
  `Auto keeps Targeted Resumes to 1 page and allows 2 pages with ${AUTO_TWO_PAGE_MIN_YEARS}+ ` +
  "years of full-time experience (internships, tutoring and volunteering don't count).";

interface ProfileCoreFormProps {
  /** For the button that saves it, which is outside of the form. */
  id: string;
  profile: ProfessionalProfile;
  activeLocale: ProfileLocale;
  onSave: (payload: ProfessionalCoreUpdateRequest) => void;
}

/** The fields of Profile Core. What is typed stays, whatever is loaded meanwhile. */
export function ProfileCoreForm({ id, profile, activeLocale, onSave }: ProfileCoreFormProps) {
  const { draft, edit, isRestored } = useKeptDraft<ProfessionalCoreUpdateRequest>({
    key: PROFILE_DRAFT_KEY,
    kind: 'core',
    id: '',
    usual: buildCoreDraft(profile),
  });
  const setContact = (change: Partial<ProfessionalCoreUpdateRequest['contact']>) =>
    edit((now) => ({ contact: { ...now.contact, ...change } }));
  const setText = (change: Partial<ProfessionalCoreUpdateRequest['i18n_strings']>) =>
    edit((now) => ({ i18n_strings: { ...now.i18n_strings, ...change } }));
  const setMetadata = (change: Partial<ProfessionalCoreUpdateRequest['metadata']>) =>
    edit((now) => ({ metadata: { ...now.metadata, ...change } }));
  const shownProjectCount = getShownWebsiteProjects(profile).length;

  return (
    <form
      id={id}
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
      }}
      className="space-y-4"
    >
      {isRestored && <RestoredDraftNote />}
      <div
        data-testid="profile-core-editable"
        className={CORE_GRID_CLASS}
      >
        <div data-testid="profile-core-identity-card" className={CORE_CARD_CLASS}>
          <h3 className="cursor-text select-text text-xs font-semibold uppercase tracking-wide text-text-muted">
            Identity &amp; Contact
          </h3>
          <CheckedField
            id="core-name"
            label="Full Name *"
            value={draft.name}
            check={checkName}
            autoComplete="name"
            required
            onChange={(name) => edit({ name })}
          />
          <CheckedField
            id="core-email"
            label="Email *"
            value={draft.contact.email}
            check={checkEmail}
            inputMode="email"
            autoComplete="email"
            required
            onChange={(email) => setContact({ email })}
          />
          <PhoneField
            id="core-phone"
            label="Phone (Optional)"
            value={draft.contact.phone ?? ''}
            onChange={(phone) => setContact({ phone })}
          />
          <CheckedField
            id="core-website"
            label="Website"
            value={draft.contact.website ?? ''}
            check={checkWebsite}
            inputMode="url"
            autoComplete="url"
            onChange={(website) => setContact({ website })}
          />
          <div className={FORM_GRID_2_CLASS}>
            <CheckedField
              id="core-linkedin"
              label="LinkedIn URL"
              value={draft.contact.linkedin ?? ''}
              check={checkLinkedIn}
              inputMode="url"
              onChange={(linkedin) => setContact({ linkedin })}
            />
            <CheckedField
              id="core-github"
              label="GitHub URL"
              value={draft.contact.github ?? ''}
              check={checkGitHub}
              inputMode="url"
              onChange={(github) => setContact({ github })}
            />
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
            onChange={(location) => edit({ location })}
            placeholder="Paris Area, France"
          />
          <LocalizedStringInput
            label="Tagline"
            value={draft.i18n_strings.tagline}
            activeLocale={activeLocale}
            onChange={(tagline) =>
              setText({ tagline })
            }
          />
          <LocalizedStringInput
            label="About / Summary Seed"
            value={draft.i18n_strings.about}
            activeLocale={activeLocale}
            multiline
            richText
            onChange={(about) =>
              setText({ about })
            }
          />
          <div className={FORM_GRID_3_CLASS}>
            <div className="sm:col-span-2">
              <CheckedField
                id="core-photo"
                label="Profile Picture Path"
                value={draft.metadata.profilePicturePath}
                check={checkPictureLink}
                inputMode="url"
                onChange={(profilePicturePath) =>
                  setMetadata({ profilePicturePath })
                }
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="core-default-lang"
                className={FIELD_LABEL_CLASS}
              >
                Default Language
              </label>
              <SelectMenu
                id="core-default-lang"
                value={draft.metadata.defaultLanguage}
                onChange={(defaultLanguage) =>
                  setMetadata({ defaultLanguage })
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
              className={FIELD_LABEL_CLASS}
            >
              Targeted Resume Page Cap Override
            </label>
            <SelectMenu
              id="core-max-pages"
              ariaDescribedBy="core-max-pages-hint"
              className="h-8 w-full max-w-full sm:w-64"
              value={String(draft.metadata.resumeMaxPages ?? '')}
              onChange={(next) =>
                setMetadata({ resumeMaxPages: next ? Number(next) : null })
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
            <div className="sm:w-64">
              <WholeNumberField
                label="Projects Shown on Website (max)"
                value={draft.metadata.websiteMaxProjects}
                min={1}
                max={WEBSITE_MAX_PROJECTS_LIMIT}
                describedBy="core-website-max-projects-hint"
                onChange={(websiteMaxProjects) =>
                  setMetadata({ websiteMaxProjects })
                }
              />
            </div>
            <p
              id="core-website-max-projects-hint"
              className="cursor-text select-text text-[11px] leading-4 text-text-muted"
            >
              {shownProjectCount} shown now. To show more projects than this, you choose which
              ones to hide.
            </p>
          </div>
        </div>
      </div>
    </form>
  );
}
