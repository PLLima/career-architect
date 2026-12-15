import type {
  LocalizedArray,
  LocalizedString,
  ProfileLocale,
  ProfileSectionName,
  SkillItem,
} from '../../api/profileTypes';
import {
  DateListEditor,
  LocalizedArrayEditor,
  LocalizedStringInput,
  SkillRefPicker,
} from './LocalizedFields';
import { LucideIconPicker } from './LucideIconPicker';
import {
  DisplayOrderInput,
  EducationTypeSelect,
  LanguageModalFields,
  MODAL_INPUT_CLASS,
  MODAL_LABEL_CLASS,
  ShowOnWebsiteCheckbox,
  SkillCategorySelect,
  TimelineFields,
  WebsiteMetadataSection,
} from './SectionModalHelpers';

export interface SectionFormFieldsProps {
  section: ProfileSectionName;
  draft: Record<string, unknown>;
  activeLocale: ProfileLocale;
  skills: SkillItem[];
  onSetField: (key: string, value: unknown) => void;
  onSetNested: (parent: string, key: string, value: unknown) => void;
  onOpenCreateSkill?: () => void;
}

function asLocalizedStr(raw: unknown): LocalizedString {
  return raw && typeof raw === 'object' ? (raw as LocalizedString) : {};
}

function asLocalizedArr(raw: unknown): LocalizedArray {
  return raw && typeof raw === 'object' ? (raw as LocalizedArray) : {};
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object'
    ? (raw as Record<string, unknown>)
    : {};
}

export function SectionFormFields({
  section,
  draft,
  activeLocale,
  skills,
  onSetField,
  onSetNested,
  onOpenCreateSkill,
}: SectionFormFieldsProps) {
  const timeline = asRecord(draft.timeline);
  const metadata = asRecord(draft.metadata);
  const techStackRefs = Array.isArray(draft.techStackRefs)
    ? (draft.techStackRefs as string[])
    : [];

  switch (section) {
    case 'focusAreas':
      return (
        <>
          <LucideIconPicker
            value={String(draft.icon ?? 'code')}
            onChange={(icon) => onSetField('icon', icon)}
          />
          <LocalizedStringInput
            label="Title"
            value={asLocalizedStr(draft.title)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('title', v)}
          />
          <LocalizedStringInput
            label="Description"
            value={asLocalizedStr(draft.description)}
            activeLocale={activeLocale}
            multiline
            richText
            onChange={(v) => onSetField('description', v)}
          />
          <WebsiteMetadataSection>
            <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
              <DisplayOrderInput
                id="fa-order"
                value={Number(metadata.displayOrder ?? 0)}
                onChange={(v) => onSetNested('metadata', 'displayOrder', v)}
              />
              <label className="inline-flex h-8 items-center gap-2 text-xs text-text-secondary">
                <input
                  type="checkbox"
                  checked={Boolean(metadata.isActive)}
                  onChange={(e) =>
                    onSetNested('metadata', 'isActive', e.target.checked)
                  }
                />
                Active on portfolio
              </label>
            </div>
          </WebsiteMetadataSection>
        </>
      );

    case 'skills':
      return (
        <>
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
            <SkillCategorySelect
              value={String(draft.category ?? 'hard_skill')}
              onChange={(next) => onSetField('category', next)}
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
                onChange={(e) => onSetField('subCategory', e.target.value)}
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
            onChange={(v) => onSetField('name', v)}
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
                onSetField(
                  'proficiencyLevel',
                  e.target.value ? Number(e.target.value) : null,
                )
              }
              className={MODAL_INPUT_CLASS}
            />
          </div>
          <WebsiteMetadataSection>
            <DisplayOrderInput
              id="skill-order"
              halfWidth
              value={Number(metadata.displayOrder ?? 0)}
              onChange={(v) => onSetNested('metadata', 'displayOrder', v)}
            />
          </WebsiteMetadataSection>
        </>
      );

    case 'languages':
      return (
        <>
          <LanguageModalFields
            language={asLocalizedStr(draft.language)}
            level={asLocalizedStr(draft.level)}
            frameworkOrStandard={String(draft.frameworkOrStandard ?? '')}
            activeLocale={activeLocale}
            onChangeLanguage={(v) => onSetField('language', v)}
            onChangeLevel={(v) => onSetField('level', v)}
            onChangeFramework={(v) => onSetField('frameworkOrStandard', v)}
          />
          <WebsiteMetadataSection>
            <DisplayOrderInput
              id="lang-order"
              halfWidth
              value={Number(metadata.displayOrder ?? 0)}
              onChange={(v) => onSetNested('metadata', 'displayOrder', v)}
            />
          </WebsiteMetadataSection>
        </>
      );

    case 'experiences':
      return (
        <>
          <LocalizedStringInput
            label="Role Title"
            value={asLocalizedStr(draft.title)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('title', v)}
          />
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
            <LocalizedStringInput
              label="Company"
              value={asLocalizedStr(draft.company)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('company', v)}
            />
            <LocalizedStringInput
              label="Location"
              value={asLocalizedStr(draft.location)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('location', v)}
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
              onChange={(e) => onSetField('companyUrl', e.target.value)}
              className={MODAL_INPUT_CLASS}
            />
          </div>
          <TimelineFields
            timeline={timeline}
            onChange={(k, v) => onSetNested('timeline', k, v)}
          />
          <LocalizedStringInput
            label="Brief Description (1-line / Handout)"
            value={asLocalizedStr(draft.briefDescription)}
            activeLocale={activeLocale}
            multiline
            richText
            onChange={(v) => onSetField('briefDescription', v)}
          />
          <LocalizedArrayEditor
            label="Detailed Bullets"
            value={asLocalizedArr(draft.detailedDescription)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('detailedDescription', v)}
          />
          <SkillRefPicker
            skills={skills}
            selectedIds={techStackRefs}
            activeLocale={activeLocale}
            onChange={(refs) => onSetField('techStackRefs', refs)}
            onCreateNewSkill={onOpenCreateSkill}
          />
          <WebsiteMetadataSection>
            <ShowOnWebsiteCheckbox
              checked={Boolean(metadata.showOnWebsite)}
              onChange={(v) => onSetNested('metadata', 'showOnWebsite', v)}
            />
          </WebsiteMetadataSection>
        </>
      );

    case 'education':
      return (
        <>
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
            <LocalizedStringInput
              label="Institution"
              value={asLocalizedStr(draft.institution)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('institution', v)}
            />
            <LocalizedStringInput
              label="Degree / Program"
              value={asLocalizedStr(draft.degree)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('degree', v)}
            />
          </div>
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
            <LocalizedStringInput
              label="Country"
              value={asLocalizedStr(draft.country)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('country', v)}
            />
            <div className="space-y-1">
              <label htmlFor="edu-url" className={MODAL_LABEL_CLASS}>
                Institution URL
              </label>
              <input
                id="edu-url"
                type="url"
                value={String(draft.institutionUrl ?? '')}
                onChange={(e) => onSetField('institutionUrl', e.target.value)}
                className={MODAL_INPUT_CLASS}
              />
            </div>
            <EducationTypeSelect
              value={String(metadata.type ?? 'degree')}
              onChange={(v) => onSetNested('metadata', 'type', v)}
            />
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-text-secondary">
            <input
              type="checkbox"
              checked={Boolean(metadata.ongoing)}
              onChange={(e) =>
                onSetNested('metadata', 'ongoing', e.target.checked)
              }
            />
            Ongoing degree
          </label>
          <TimelineFields
            timeline={timeline}
            includeCourseworkEnd
            onChange={(k, v) => onSetNested('timeline', k, v)}
          />
          <LocalizedStringInput
            label="Resume Summary Description"
            value={asLocalizedStr(draft.resumeDescription)}
            activeLocale={activeLocale}
            multiline
            richText
            onChange={(v) => onSetField('resumeDescription', v)}
          />
          <LocalizedStringInput
            label="Brief Website Description"
            value={asLocalizedStr(draft.briefDescription)}
            activeLocale={activeLocale}
            multiline
            richText
            onChange={(v) => onSetField('briefDescription', v)}
          />
          <LocalizedArrayEditor
            label="Highlights"
            value={asLocalizedArr(draft.highlights)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('highlights', v)}
          />
          <LocalizedArrayEditor
            label="Detailed Coursework & Projects"
            value={asLocalizedArr(draft.detailedDescription)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('detailedDescription', v)}
          />
          <WebsiteMetadataSection>
            <ShowOnWebsiteCheckbox
              checked={Boolean(metadata.showOnWebsite)}
              onChange={(v) => onSetNested('metadata', 'showOnWebsite', v)}
            />
          </WebsiteMetadataSection>
        </>
      );

    case 'projects':
      return (
        <>
          <LocalizedStringInput
            label="Project Name"
            value={asLocalizedStr(draft.name)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('name', v)}
          />
          <div className="space-y-1">
            <label htmlFor="proj-url" className={MODAL_LABEL_CLASS}>
              Project / Repository URL
            </label>
            <input
              id="proj-url"
              type="url"
              value={String(draft.url ?? '')}
              onChange={(e) => onSetField('url', e.target.value)}
              className={MODAL_INPUT_CLASS}
            />
          </div>
          <TimelineFields
            timeline={timeline}
            onChange={(k, v) => onSetNested('timeline', k, v)}
          />
          <LocalizedStringInput
            label="Brief Description"
            value={asLocalizedStr(draft.briefDescription)}
            activeLocale={activeLocale}
            multiline
            richText
            onChange={(v) => onSetField('briefDescription', v)}
          />
          <LocalizedArrayEditor
            label="Detailed Bullets"
            value={asLocalizedArr(draft.detailedDescription)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('detailedDescription', v)}
          />
          <SkillRefPicker
            skills={skills}
            selectedIds={techStackRefs}
            activeLocale={activeLocale}
            onChange={(refs) => onSetField('techStackRefs', refs)}
            onCreateNewSkill={onOpenCreateSkill}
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
                    onSetNested(
                      'metadata',
                      'priorityScore',
                      Number(e.target.value),
                    )
                  }
                  className={MODAL_INPUT_CLASS}
                />
              </div>
              <ShowOnWebsiteCheckbox
                alignedRow
                checked={Boolean(metadata.showOnWebsite)}
                onChange={(v) => onSetNested('metadata', 'showOnWebsite', v)}
              />
            </div>
          </WebsiteMetadataSection>
        </>
      );

    case 'volunteering':
      return (
        <>
          <LocalizedStringInput
            label="Role Title"
            value={asLocalizedStr(draft.roleTitle)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('roleTitle', v)}
          />
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
            <LocalizedStringInput
              label="Organization"
              value={asLocalizedStr(draft.organization)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('organization', v)}
            />
            <LocalizedStringInput
              label="Location"
              value={asLocalizedStr(draft.location)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('location', v)}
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
              onChange={(e) => onSetField('organizationUrl', e.target.value)}
              className={MODAL_INPUT_CLASS}
            />
          </div>
          <TimelineFields
            timeline={timeline}
            onChange={(k, v) => onSetNested('timeline', k, v)}
          />
          <LocalizedStringInput
            label="Brief Description"
            value={asLocalizedStr(draft.briefDescription)}
            activeLocale={activeLocale}
            multiline
            richText
            onChange={(v) => onSetField('briefDescription', v)}
          />
          <LocalizedArrayEditor
            label="Detailed Bullets"
            value={asLocalizedArr(draft.detailedDescription)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('detailedDescription', v)}
          />
          <WebsiteMetadataSection>
            <ShowOnWebsiteCheckbox
              checked={Boolean(metadata.showOnWebsite)}
              onChange={(v) => onSetNested('metadata', 'showOnWebsite', v)}
            />
          </WebsiteMetadataSection>
        </>
      );

    case 'achievements':
      return (
        <>
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
            <LocalizedStringInput
              label="Event / Award Name"
              value={asLocalizedStr(draft.event)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('event', v)}
            />
            <LocalizedStringInput
              label="Award or Role"
              value={asLocalizedStr(draft.awardOrRole)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('awardOrRole', v)}
            />
          </div>
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
            <LocalizedStringInput
              label="Issuer"
              value={asLocalizedStr(draft.issuer)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('issuer', v)}
            />
            <LocalizedStringInput
              label="Event Type"
              value={asLocalizedStr(draft.eventType)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('eventType', v)}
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
              onChange={(e) => onSetField('link', e.target.value)}
              className={MODAL_INPUT_CLASS}
            />
          </div>
          <DateListEditor
            dates={
              Array.isArray(draft.dateIssued)
                ? (draft.dateIssued as string[])
                : []
            }
            onChange={(dates) => onSetField('dateIssued', dates)}
          />
          <WebsiteMetadataSection>
            <ShowOnWebsiteCheckbox
              checked={Boolean(metadata.showOnWebsite)}
              onChange={(v) => onSetNested('metadata', 'showOnWebsite', v)}
            />
            <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
              <LocalizedStringInput
                label="Website Display Title"
                value={asLocalizedStr(metadata.displayTitle)}
                activeLocale={activeLocale}
                onChange={(v) => onSetNested('metadata', 'displayTitle', v)}
              />
              <LocalizedStringInput
                label="Website Link Text"
                value={asLocalizedStr(metadata.linkText)}
                activeLocale={activeLocale}
                onChange={(v) => onSetNested('metadata', 'linkText', v)}
              />
            </div>
          </WebsiteMetadataSection>
        </>
      );

    case 'interests':
      return (
        <>
          <LocalizedStringInput
            label="Interest Title"
            value={asLocalizedStr(draft.title)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('title', v)}
          />
          <LocalizedStringInput
            label="Description"
            value={asLocalizedStr(draft.description)}
            activeLocale={activeLocale}
            multiline
            richText
            onChange={(v) => onSetField('description', v)}
          />
          <WebsiteMetadataSection>
            <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
              <DisplayOrderInput
                id="int-order"
                value={Number(metadata.displayOrder ?? 0)}
                onChange={(v) => onSetNested('metadata', 'displayOrder', v)}
              />
              <ShowOnWebsiteCheckbox
                alignedRow
                checked={Boolean(metadata.showOnWebsite)}
                onChange={(v) => onSetNested('metadata', 'showOnWebsite', v)}
              />
            </div>
          </WebsiteMetadataSection>
        </>
      );
  }
}
