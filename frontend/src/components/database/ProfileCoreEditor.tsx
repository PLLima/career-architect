import { Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  PROFILE_LOCALES,
  type ProfessionalCoreUpdateRequest,
  type ProfessionalProfile,
  type ProfileLocale,
} from '../../api/profileTypes';
import { LocalizedStringInput } from './LocalizedFields';

interface ProfileCoreEditorProps {
  profile: ProfessionalProfile;
  saving: boolean;
  onSave: (payload: ProfessionalCoreUpdateRequest) => Promise<void>;
}

function buildCoreDraft(profile: ProfessionalProfile): ProfessionalCoreUpdateRequest {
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
    },
    i18n_strings: {
      tagline: { ...(profile.i18n_strings?.tagline ?? {}) },
      about: { ...(profile.i18n_strings?.about ?? {}) },
    },
  };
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

  useEffect(() => {
    setDraft(buildCoreDraft(profile));
  }, [profile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave(draft);
  };

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
        <div>
          <h2 className="cursor-text select-text text-base font-semibold text-text-primary">
            Profile Core &amp; Identity
          </h2>
          <p className="cursor-text select-text text-xs text-text-muted">
            Top-level MongoDB fields: name, contact (5), location (3), metadata, and i18n_strings.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Profile editor language"
            className="inline-flex rounded-lg border border-border-subtle bg-surface-elevated p-0.5"
          >
            {PROFILE_LOCALES.map((loc) => (
              <button
                key={loc}
                type="button"
                aria-pressed={activeLocale === loc}
                onClick={() => setActiveLocale(loc)}
                className={`rounded-md px-2 py-1 text-[11px] font-semibold uppercase transition ${
                  activeLocale === loc
                    ? 'bg-accent text-white'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {loc}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={saving || !draft.name.trim() || !draft.contact.email.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-accent-hover disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Core Profile'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-border-subtle bg-surface-panel p-4">
          <h3 className="cursor-text select-text text-xs font-semibold uppercase tracking-wide text-text-muted">
            Identity &amp; Contact
          </h3>
          <div className="space-y-1">
            <label
              htmlFor="core-name"
              className="text-xs font-medium text-text-secondary"
            >
              Full Name *
            </label>
            <input
              id="core-name"
              type="text"
              required
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              className="w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs text-text-primary outline-none focus:border-accent"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="core-email"
                className="text-xs font-medium text-text-secondary"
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
                className="w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs text-text-primary outline-none focus:border-accent"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="core-phone"
                className="text-xs font-medium text-text-secondary"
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
                className="w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs text-text-primary outline-none focus:border-accent"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label
              htmlFor="core-website"
              className="text-xs font-medium text-text-secondary"
            >
              Website
            </label>
            <input
              id="core-website"
              type="url"
              value={draft.contact.website}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  contact: { ...draft.contact, website: e.target.value },
                })
              }
              className="w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs text-text-primary outline-none focus:border-accent"
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label
                htmlFor="core-linkedin"
                className="text-xs font-medium text-text-secondary"
              >
                LinkedIn URL
              </label>
              <input
                id="core-linkedin"
                type="url"
                value={draft.contact.linkedin}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    contact: { ...draft.contact, linkedin: e.target.value },
                  })
                }
                className="w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs text-text-primary outline-none focus:border-accent"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="core-github"
                className="text-xs font-medium text-text-secondary"
              >
                GitHub URL
              </label>
              <input
                id="core-github"
                type="url"
                value={draft.contact.github}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    contact: { ...draft.contact, github: e.target.value },
                  })
                }
                className="w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs text-text-primary outline-none focus:border-accent"
              />
            </div>
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-border-subtle bg-surface-panel p-4">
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
            onChange={(about) =>
              setDraft({
                ...draft,
                i18n_strings: { ...draft.i18n_strings, about },
              })
            }
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-2">
              <label
                htmlFor="core-photo"
                className="text-xs font-medium text-text-secondary"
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
                className="w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs text-text-primary outline-none focus:border-accent"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="core-default-lang"
                className="text-xs font-medium text-text-secondary"
              >
                Default Lang
              </label>
              <select
                id="core-default-lang"
                value={draft.metadata.defaultLanguage}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    metadata: {
                      ...draft.metadata,
                      defaultLanguage: e.target.value,
                    },
                  })
                }
                className="w-full rounded-lg border border-border-subtle bg-surface-base px-2 py-1.5 text-xs text-text-primary outline-none focus:border-accent"
              >
                <option value="en">EN</option>
                <option value="fr">FR</option>
                <option value="pt-br">PT-BR</option>
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label
              htmlFor="core-max-pages"
              className="text-xs font-medium text-text-secondary"
            >
              Targeted Resume Page Cap Override
            </label>
            <select
              id="core-max-pages"
              value={draft.metadata.resumeMaxPages ?? ''}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  metadata: {
                    ...draft.metadata,
                    resumeMaxPages: e.target.value
                      ? Number(e.target.value)
                      : null,
                  },
                })
              }
              className="w-48 rounded-lg border border-border-subtle bg-surface-base px-2 py-1.5 text-xs text-text-primary outline-none focus:border-accent"
            >
              <option value="">Auto (based on YoE)</option>
              <option value="1">1 page</option>
              <option value="2">2 pages</option>
            </select>
          </div>
        </div>
      </div>
    </form>
  );
}
