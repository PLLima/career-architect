import { Save, X } from 'lucide-react';
import { useState } from 'react';
import {
  PROFILE_LOCALES,
  type LocalizedArray,
  type LocalizedString,
  type ProfileLocale,
  type ProfileSectionName,
  type SkillItem,
} from '../../api/profileTypes';
import {
  DateListEditor,
  LocalizedArrayEditor,
  LocalizedStringInput,
  SkillRefPicker,
} from './LocalizedFields';
import { LucideIconPicker } from './LucideIconPicker';
import {
  EducationTypeSelect,
  LanguageModalFields,
  MODAL_INPUT_CLASS,
  MODAL_LABEL_CLASS,
  SkillCategorySelect,
  TimelineFields,
  WebsiteMetadataSection,
} from './SectionModalHelpers';
import { PROFILE_SECTIONS, createEmptySectionItem } from './sectionMeta';

interface SectionItemModalProps {
  section: ProfileSectionName;
  initialItem: Record<string, unknown>;
  isEditing: boolean;
  skills: SkillItem[];
  saving: boolean;
  error: string | null;
  zIndexClass?: string;
  onSave: (payload: Record<string, unknown>) => Promise<void>;
  onCreateSkill?: (payload: Record<string, unknown>) => Promise<string | null>;
  onClose: () => void;
}

function asLocalizedStr(raw: unknown): LocalizedString {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  return raw as LocalizedString;
}

function asLocalizedArr(raw: unknown): LocalizedArray {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  return raw as LocalizedArray;
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object'
    ? (raw as Record<string, unknown>)
    : {};
}

export function SectionItemModal({
  section,
  initialItem,
  isEditing,
  skills,
  saving,
  error,
  zIndexClass = 'z-50',
  onSave,
  onCreateSkill,
  onClose,
}: SectionItemModalProps) {
  const [draft, setDraft] = useState<Record<string, unknown>>(() =>
    structuredClone(initialItem),
  );
  const [activeLocale, setActiveLocale] = useState<ProfileLocale>('en');
  const [nestedSkillOpen, setNestedSkillOpen] = useState(false);
  const [nestedSkillSaving, setNestedSkillSaving] = useState(false);
  const [nestedSkillError, setNestedSkillError] = useState<string | null>(null);

  const sectionMeta = PROFILE_SECTIONS.find((s) => s.key === section);
  const titleText = `${isEditing ? 'Edit' : 'Add'} ${sectionMeta?.singular ?? section}`;

  const setField = (key: string, value: unknown) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const setNested = (parent: string, key: string, value: unknown) => {
    setDraft((prev) => ({
      ...prev,
      [parent]: { ...asRecord(prev[parent]), [key]: value },
    }));
  };

  const timeline = asRecord(draft.timeline);
  const metadata = asRecord(draft.metadata);
  const currentTechStackRefs = Array.isArray(draft.techStackRefs)
    ? (draft.techStackRefs as string[])
    : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = { ...draft };
    delete payload._id;
    await onSave(payload);
  };

  const handleSaveNestedSkill = async (payload: Record<string, unknown>) => {
    if (!onCreateSkill) {
      return;
    }
    setNestedSkillSaving(true);
    setNestedSkillError(null);
    try {
      const createdId = await onCreateSkill(payload);
      if (createdId && !currentTechStackRefs.includes(createdId)) {
        setField('techStackRefs', [...currentTechStackRefs, createdId]);
      }
      setNestedSkillOpen(false);
    } catch (err) {
      setNestedSkillError(
        err instanceof Error ? err.message : 'Failed to create skill.',
      );
    } finally {
      setNestedSkillSaving(false);
    }
  };

  const openNestedSkillModal =
    onCreateSkill && (section === 'experiences' || section === 'projects')
      ? () => {
          setNestedSkillError(null);
          setNestedSkillOpen(true);
        }
      : undefined;

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titleText}
        data-testid="section-item-modal"
        className={`fixed inset-0 ${zIndexClass} flex items-center justify-center bg-black/55 p-4`}
      >
        <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border-subtle bg-surface-panel shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-5 py-3.5">
            <div>
              <h3 className="text-sm font-semibold text-text-primary">
                {titleText}
              </h3>
              <p className="text-[11px] text-text-muted">
                Switch locales below to edit EN, FR, and PT-BR content side by
                side.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div
                role="group"
                aria-label="Modal language"
                className="inline-flex rounded-lg border border-border-subtle bg-surface-elevated p-0.5"
              >
                {PROFILE_LOCALES.map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    aria-pressed={activeLocale === loc}
                    onClick={() => setActiveLocale(loc)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase transition ${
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
                type="button"
                aria-label="Close modal"
                onClick={onClose}
                className="rounded-lg p-1.5 text-text-muted hover:bg-surface-elevated hover:text-text-primary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
          >
            {error && (
              <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {section === 'focusAreas' && (
              <>
                <LucideIconPicker
                  value={String(draft.icon ?? 'code')}
                  onChange={(icon) => setField('icon', icon)}
                />
                <LocalizedStringInput
                  label="Title"
                  value={asLocalizedStr(draft.title)}
                  activeLocale={activeLocale}
                  onChange={(v) => setField('title', v)}
                />
                <LocalizedStringInput
                  label="Description"
                  value={asLocalizedStr(draft.description)}
                  activeLocale={activeLocale}
                  multiline
                  richText
                  onChange={(v) => setField('description', v)}
                />
                <WebsiteMetadataSection>
                  <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor="fa-order" className={MODAL_LABEL_CLASS}>
                        Display Order
                      </label>
                      <input
                        id="fa-order"
                        type="number"
                        value={Number(metadata.displayOrder ?? 0)}
                        onChange={(e) =>
                          setNested(
                            'metadata',
                            'displayOrder',
                            Number(e.target.value),
                          )
                        }
                        className={MODAL_INPUT_CLASS}
                      />
                    </div>
                    <label className="inline-flex h-8 items-center gap-2 text-xs text-text-secondary">
                      <input
                        type="checkbox"
                        checked={Boolean(metadata.isActive)}
                        onChange={(e) =>
                          setNested('metadata', 'isActive', e.target.checked)
                        }
                      />
                      Active on portfolio
                    </label>
                  </div>
                </WebsiteMetadataSection>
              </>
            )}

            {section === 'skills' && (
              <>
                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                  <SkillCategorySelect
                    value={String(draft.category ?? 'hard_skill')}
                    onChange={(next) => setField('category', next)}
                  />
                  <div className="space-y-1">
                    <label htmlFor="skill-sub" className={MODAL_LABEL_CLASS}>
                      Sub-Category *
                    </label>
                    <input
                      id="skill-sub"
                      type="text"
                      required
                      list="skill-subcategories"
                      value={String(draft.subCategory ?? '')}
                      onChange={(e) => setField('subCategory', e.target.value)}
                      placeholder="Languages, Frameworks & Libraries..."
                      className={MODAL_INPUT_CLASS}
                    />
                    <datalist id="skill-subcategories">
                      <option value="Languages" />
                      <option value="Frameworks & Libraries" />
                      <option value="Tools & Environments" />
                      <option value="Core Competencies" />
                      <option value="Soft Skills" />
                    </datalist>
                  </div>
                </div>
                <LocalizedStringInput
                  label="Skill Name"
                  value={asLocalizedStr(draft.name)}
                  activeLocale={activeLocale}
                  onChange={(v) => setField('name', v)}
                  placeholder="Python"
                />
                <div className="space-y-1 sm:w-1/2">
                  <label htmlFor="skill-prof" className={MODAL_LABEL_CLASS}>
                    Proficiency Level (1–5, Optional)
                  </label>
                  <input
                    id="skill-prof"
                    type="number"
                    min={1}
                    max={5}
                    value={
                      draft.proficiencyLevel == null
                        ? ''
                        : Number(draft.proficiencyLevel)
                    }
                    onChange={(e) =>
                      setField(
                        'proficiencyLevel',
                        e.target.value ? Number(e.target.value) : null,
                      )
                    }
                    className={MODAL_INPUT_CLASS}
                  />
                </div>
                <WebsiteMetadataSection>
                  <div className="space-y-1 sm:w-1/2">
                    <label htmlFor="skill-order" className={MODAL_LABEL_CLASS}>
                      Display Order
                    </label>
                    <input
                      id="skill-order"
                      type="number"
                      value={Number(metadata.displayOrder ?? 0)}
                      onChange={(e) =>
                        setNested(
                          'metadata',
                          'displayOrder',
                          Number(e.target.value),
                        )
                      }
                      className={MODAL_INPUT_CLASS}
                    />
                  </div>
                </WebsiteMetadataSection>
              </>
            )}

            {section === 'languages' && (
              <>
                <LanguageModalFields
                  language={asLocalizedStr(draft.language)}
                  level={asLocalizedStr(draft.level)}
                  frameworkOrStandard={String(draft.frameworkOrStandard ?? '')}
                  activeLocale={activeLocale}
                  onChangeLanguage={(v) => setField('language', v)}
                  onChangeLevel={(v) => setField('level', v)}
                  onChangeFramework={(v) => setField('frameworkOrStandard', v)}
                />
                <WebsiteMetadataSection>
                  <div className="space-y-1 sm:w-1/2">
                    <label htmlFor="lang-order" className={MODAL_LABEL_CLASS}>
                      Display Order
                    </label>
                    <input
                      id="lang-order"
                      type="number"
                      value={Number(metadata.displayOrder ?? 0)}
                      onChange={(e) =>
                        setNested(
                          'metadata',
                          'displayOrder',
                          Number(e.target.value),
                        )
                      }
                      className={MODAL_INPUT_CLASS}
                    />
                  </div>
                </WebsiteMetadataSection>
              </>
            )}

            {section === 'experiences' && (
              <>
                <LocalizedStringInput
                  label="Role Title"
                  value={asLocalizedStr(draft.title)}
                  activeLocale={activeLocale}
                  onChange={(v) => setField('title', v)}
                />
                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                  <LocalizedStringInput
                    label="Company"
                    value={asLocalizedStr(draft.company)}
                    activeLocale={activeLocale}
                    onChange={(v) => setField('company', v)}
                  />
                  <LocalizedStringInput
                    label="Location"
                    value={asLocalizedStr(draft.location)}
                    activeLocale={activeLocale}
                    onChange={(v) => setField('location', v)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="exp-url" className={MODAL_LABEL_CLASS}>
                    Company URL
                  </label>
                  <input
                    id="exp-url"
                    type="url"
                    value={String(draft.companyUrl ?? '')}
                    onChange={(e) => setField('companyUrl', e.target.value)}
                    className={MODAL_INPUT_CLASS}
                  />
                </div>
                <TimelineFields
                  timeline={timeline}
                  onChange={(k, v) => setNested('timeline', k, v)}
                />
                <LocalizedStringInput
                  label="Brief Description (1-line / Handout)"
                  value={asLocalizedStr(draft.briefDescription)}
                  activeLocale={activeLocale}
                  multiline
                  richText
                  onChange={(v) => setField('briefDescription', v)}
                />
                <LocalizedArrayEditor
                  label="Detailed Bullets"
                  value={asLocalizedArr(draft.detailedDescription)}
                  activeLocale={activeLocale}
                  onChange={(v) => setField('detailedDescription', v)}
                />
                <SkillRefPicker
                  skills={skills}
                  selectedIds={currentTechStackRefs}
                  activeLocale={activeLocale}
                  onChange={(refs) => setField('techStackRefs', refs)}
                  onCreateNewSkill={openNestedSkillModal}
                />
                <WebsiteMetadataSection>
                  <label className="inline-flex items-center gap-2 text-xs text-text-secondary">
                    <input
                      type="checkbox"
                      checked={Boolean(metadata.showOnWebsite)}
                      onChange={(e) =>
                        setNested(
                          'metadata',
                          'showOnWebsite',
                          e.target.checked,
                        )
                      }
                    />
                    Show on website (pllima.com)
                  </label>
                </WebsiteMetadataSection>
              </>
            )}

            {section === 'education' && (
              <>
                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                  <LocalizedStringInput
                    label="Institution"
                    value={asLocalizedStr(draft.institution)}
                    activeLocale={activeLocale}
                    onChange={(v) => setField('institution', v)}
                  />
                  <LocalizedStringInput
                    label="Degree / Program"
                    value={asLocalizedStr(draft.degree)}
                    activeLocale={activeLocale}
                    onChange={(v) => setField('degree', v)}
                  />
                </div>
                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
                  <LocalizedStringInput
                    label="Country"
                    value={asLocalizedStr(draft.country)}
                    activeLocale={activeLocale}
                    onChange={(v) => setField('country', v)}
                  />
                  <div className="space-y-1">
                    <label htmlFor="edu-url" className={MODAL_LABEL_CLASS}>
                      Institution URL
                    </label>
                    <input
                      id="edu-url"
                      type="url"
                      value={String(draft.institutionUrl ?? '')}
                      onChange={(e) =>
                        setField('institutionUrl', e.target.value)
                      }
                      className={MODAL_INPUT_CLASS}
                    />
                  </div>
                  <EducationTypeSelect
                    value={String(metadata.type ?? 'degree')}
                    onChange={(v) => setNested('metadata', 'type', v)}
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-text-secondary">
                  <input
                    type="checkbox"
                    checked={Boolean(metadata.ongoing)}
                    onChange={(e) =>
                      setNested('metadata', 'ongoing', e.target.checked)
                    }
                  />
                  Ongoing degree
                </label>
                <TimelineFields
                  timeline={timeline}
                  includeCourseworkEnd
                  onChange={(k, v) => setNested('timeline', k, v)}
                />
                <LocalizedStringInput
                  label="Resume Summary Description"
                  value={asLocalizedStr(draft.resumeDescription)}
                  activeLocale={activeLocale}
                  multiline
                  richText
                  onChange={(v) => setField('resumeDescription', v)}
                />
                <LocalizedStringInput
                  label="Brief Website Description"
                  value={asLocalizedStr(draft.briefDescription)}
                  activeLocale={activeLocale}
                  multiline
                  richText
                  onChange={(v) => setField('briefDescription', v)}
                />
                <LocalizedArrayEditor
                  label="Highlights"
                  value={asLocalizedArr(draft.highlights)}
                  activeLocale={activeLocale}
                  onChange={(v) => setField('highlights', v)}
                />
                <LocalizedArrayEditor
                  label="Detailed Coursework & Projects"
                  value={asLocalizedArr(draft.detailedDescription)}
                  activeLocale={activeLocale}
                  onChange={(v) => setField('detailedDescription', v)}
                />
                <WebsiteMetadataSection>
                  <label className="inline-flex items-center gap-2 text-xs text-text-secondary">
                    <input
                      type="checkbox"
                      checked={Boolean(metadata.showOnWebsite)}
                      onChange={(e) =>
                        setNested(
                          'metadata',
                          'showOnWebsite',
                          e.target.checked,
                        )
                      }
                    />
                    Show on website (pllima.com)
                  </label>
                </WebsiteMetadataSection>
              </>
            )}

            {section === 'projects' && (
              <>
                <LocalizedStringInput
                  label="Project Name"
                  value={asLocalizedStr(draft.name)}
                  activeLocale={activeLocale}
                  onChange={(v) => setField('name', v)}
                />
                <div className="space-y-1">
                  <label htmlFor="proj-url" className={MODAL_LABEL_CLASS}>
                    Project / Repository URL
                  </label>
                  <input
                    id="proj-url"
                    type="url"
                    value={String(draft.url ?? '')}
                    onChange={(e) => setField('url', e.target.value)}
                    className={MODAL_INPUT_CLASS}
                  />
                </div>
                <TimelineFields
                  timeline={timeline}
                  onChange={(k, v) => setNested('timeline', k, v)}
                />
                <LocalizedStringInput
                  label="Brief Description"
                  value={asLocalizedStr(draft.briefDescription)}
                  activeLocale={activeLocale}
                  multiline
                  richText
                  onChange={(v) => setField('briefDescription', v)}
                />
                <LocalizedArrayEditor
                  label="Detailed Bullets"
                  value={asLocalizedArr(draft.detailedDescription)}
                  activeLocale={activeLocale}
                  onChange={(v) => setField('detailedDescription', v)}
                />
                <SkillRefPicker
                  skills={skills}
                  selectedIds={currentTechStackRefs}
                  activeLocale={activeLocale}
                  onChange={(refs) => setField('techStackRefs', refs)}
                  onCreateNewSkill={openNestedSkillModal}
                />
                <WebsiteMetadataSection>
                  <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor="proj-prio" className={MODAL_LABEL_CLASS}>
                        Priority Score
                      </label>
                      <input
                        id="proj-prio"
                        type="number"
                        value={Number(metadata.priorityScore ?? 0)}
                        onChange={(e) =>
                          setNested(
                            'metadata',
                            'priorityScore',
                            Number(e.target.value),
                          )
                        }
                        className={MODAL_INPUT_CLASS}
                      />
                    </div>
                    <label className="inline-flex h-8 items-center gap-2 text-xs text-text-secondary">
                      <input
                        type="checkbox"
                        checked={Boolean(metadata.showOnWebsite)}
                        onChange={(e) =>
                          setNested(
                            'metadata',
                            'showOnWebsite',
                            e.target.checked,
                          )
                        }
                      />
                      Show on website (pllima.com)
                    </label>
                  </div>
                </WebsiteMetadataSection>
              </>
            )}

            {section === 'volunteering' && (
              <>
                <LocalizedStringInput
                  label="Role Title"
                  value={asLocalizedStr(draft.roleTitle)}
                  activeLocale={activeLocale}
                  onChange={(v) => setField('roleTitle', v)}
                />
                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                  <LocalizedStringInput
                    label="Organization"
                    value={asLocalizedStr(draft.organization)}
                    activeLocale={activeLocale}
                    onChange={(v) => setField('organization', v)}
                  />
                  <LocalizedStringInput
                    label="Location"
                    value={asLocalizedStr(draft.location)}
                    activeLocale={activeLocale}
                    onChange={(v) => setField('location', v)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="vol-url" className={MODAL_LABEL_CLASS}>
                    Organization URL
                  </label>
                  <input
                    id="vol-url"
                    type="url"
                    value={String(draft.organizationUrl ?? '')}
                    onChange={(e) =>
                      setField('organizationUrl', e.target.value)
                    }
                    className={MODAL_INPUT_CLASS}
                  />
                </div>
                <TimelineFields
                  timeline={timeline}
                  onChange={(k, v) => setNested('timeline', k, v)}
                />
                <LocalizedStringInput
                  label="Brief Description"
                  value={asLocalizedStr(draft.briefDescription)}
                  activeLocale={activeLocale}
                  multiline
                  richText
                  onChange={(v) => setField('briefDescription', v)}
                />
                <LocalizedArrayEditor
                  label="Detailed Bullets"
                  value={asLocalizedArr(draft.detailedDescription)}
                  activeLocale={activeLocale}
                  onChange={(v) => setField('detailedDescription', v)}
                />
                <WebsiteMetadataSection>
                  <label className="inline-flex items-center gap-2 text-xs text-text-secondary">
                    <input
                      type="checkbox"
                      checked={Boolean(metadata.showOnWebsite)}
                      onChange={(e) =>
                        setNested(
                          'metadata',
                          'showOnWebsite',
                          e.target.checked,
                        )
                      }
                    />
                    Show on website (pllima.com)
                  </label>
                </WebsiteMetadataSection>
              </>
            )}

            {section === 'achievements' && (
              <>
                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                  <LocalizedStringInput
                    label="Event / Award Name"
                    value={asLocalizedStr(draft.event)}
                    activeLocale={activeLocale}
                    onChange={(v) => setField('event', v)}
                  />
                  <LocalizedStringInput
                    label="Award or Role"
                    value={asLocalizedStr(draft.awardOrRole)}
                    activeLocale={activeLocale}
                    onChange={(v) => setField('awardOrRole', v)}
                  />
                </div>
                <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                  <LocalizedStringInput
                    label="Issuer"
                    value={asLocalizedStr(draft.issuer)}
                    activeLocale={activeLocale}
                    onChange={(v) => setField('issuer', v)}
                  />
                  <LocalizedStringInput
                    label="Event Type"
                    value={asLocalizedStr(draft.eventType)}
                    activeLocale={activeLocale}
                    onChange={(v) => setField('eventType', v)}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="ach-link" className={MODAL_LABEL_CLASS}>
                    Proof / Project Link
                  </label>
                  <input
                    id="ach-link"
                    type="url"
                    value={String(draft.link ?? '')}
                    onChange={(e) => setField('link', e.target.value)}
                    className={MODAL_INPUT_CLASS}
                  />
                </div>
                <DateListEditor
                  dates={
                    Array.isArray(draft.dateIssued)
                      ? (draft.dateIssued as string[])
                      : []
                  }
                  onChange={(dates) => setField('dateIssued', dates)}
                />
                <WebsiteMetadataSection>
                  <label className="inline-flex items-center gap-2 text-xs text-text-secondary">
                    <input
                      type="checkbox"
                      checked={Boolean(metadata.showOnWebsite)}
                      onChange={(e) =>
                        setNested(
                          'metadata',
                          'showOnWebsite',
                          e.target.checked,
                        )
                      }
                    />
                    Show on website (pllima.com)
                  </label>
                  <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                    <LocalizedStringInput
                      label="Website Display Title"
                      value={asLocalizedStr(metadata.displayTitle)}
                      activeLocale={activeLocale}
                      onChange={(v) => setNested('metadata', 'displayTitle', v)}
                    />
                    <LocalizedStringInput
                      label="Website Link Text"
                      value={asLocalizedStr(metadata.linkText)}
                      activeLocale={activeLocale}
                      onChange={(v) => setNested('metadata', 'linkText', v)}
                    />
                  </div>
                </WebsiteMetadataSection>
              </>
            )}

            {section === 'interests' && (
              <>
                <LocalizedStringInput
                  label="Interest Title"
                  value={asLocalizedStr(draft.title)}
                  activeLocale={activeLocale}
                  onChange={(v) => setField('title', v)}
                />
                <LocalizedStringInput
                  label="Description"
                  value={asLocalizedStr(draft.description)}
                  activeLocale={activeLocale}
                  multiline
                  richText
                  onChange={(v) => setField('description', v)}
                />
                <WebsiteMetadataSection>
                  <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label htmlFor="int-order" className={MODAL_LABEL_CLASS}>
                        Display Order
                      </label>
                      <input
                        id="int-order"
                        type="number"
                        value={Number(metadata.displayOrder ?? 0)}
                        onChange={(e) =>
                          setNested(
                            'metadata',
                            'displayOrder',
                            Number(e.target.value),
                          )
                        }
                        className={MODAL_INPUT_CLASS}
                      />
                    </div>
                    <label className="inline-flex h-8 items-center gap-2 text-xs text-text-secondary">
                      <input
                        type="checkbox"
                        checked={Boolean(metadata.showOnWebsite)}
                        onChange={(e) =>
                          setNested(
                            'metadata',
                            'showOnWebsite',
                            e.target.checked,
                          )
                        }
                      />
                      Show on website (pllima.com)
                    </label>
                  </div>
                </WebsiteMetadataSection>
              </>
            )}

            <div className="flex items-center justify-end gap-2 border-t border-border-subtle pt-3">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-border-subtle bg-surface-elevated px-3 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                {saving
                  ? 'Saving...'
                  : isEditing
                    ? 'Save Changes'
                    : 'Create Entry'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {nestedSkillOpen && (
        <SectionItemModal
          section="skills"
          initialItem={createEmptySectionItem('skills')}
          isEditing={false}
          skills={skills}
          saving={nestedSkillSaving}
          error={nestedSkillError}
          zIndexClass="z-[60]"
          onSave={handleSaveNestedSkill}
          onClose={() => setNestedSkillOpen(false)}
        />
      )}
    </>
  );
}
