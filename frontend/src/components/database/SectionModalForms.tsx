import type {
  LocalizedArray,
  LocalizedString,
  ProfileLocale,
  ProfileSectionName,
  SkillItem,
} from '../../api/profileTypes';
import { checkLink } from '../../utils/contactChecks';
import { CheckedField } from '../ui/CheckedField';
import {
  DateListEditor,
  LocalizedArrayEditor,
  LocalizedStringInput,
  SkillRefPicker,
} from './LocalizedFields';
import { LucideIconPicker } from './LucideIconPicker';
import {
  ALIGNED_CHECKBOX_CLASS,
  AchievementOutcomeSelect,
  DisplayOrderInput,
  EducationTypeSelect,
  FORM_GRID_2_CLASS,
  FORM_GRID_3_CLASS,
  LanguageModalFields,
  MODAL_INPUT_CLASS,
  MODAL_LABEL_CLASS,
  ShowOnWebsiteCheckbox,
  SkillCategorySelect,
  TimelineFields,
  WebsiteMetadataSection,
} from './SectionModalHelpers';

/** The web address of an entry, e.g. of its company or its code. */
function EntryLinkField(props: {
  label: string;
  value: unknown;
  onChange: (value: string) => void;
}) {
  return (
    <CheckedField
      {...props}
      value={String(props.value ?? '')}
      check={checkLink}
      inputMode="url"
    />
  );
}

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
            <div className={FORM_GRID_2_CLASS}>
              <DisplayOrderInput
                id="fa-order"
                value={Number(metadata.displayOrder ?? 0)}
                onChange={(v) => onSetNested('metadata', 'displayOrder', v)}
              />
              <label className={ALIGNED_CHECKBOX_CLASS}>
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
          <div className={FORM_GRID_2_CLASS}>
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
          <div className={FORM_GRID_2_CLASS}>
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
          <EntryLinkField
            label="Company URL"
            value={draft.companyUrl}
            onChange={(v) => onSetField('companyUrl', v)}
          />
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
          <div className={FORM_GRID_2_CLASS}>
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
          <div className={FORM_GRID_3_CLASS}>
            <LocalizedStringInput
              label="Country"
              value={asLocalizedStr(draft.country)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('country', v)}
            />
            <EntryLinkField
              label="Institution URL"
              value={draft.institutionUrl}
              onChange={(v) => onSetField('institutionUrl', v)}
            />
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
            <LocalizedStringInput
              label="Brief Website Description"
              value={asLocalizedStr(draft.briefDescription)}
              activeLocale={activeLocale}
              multiline
              richText
              onChange={(v) => onSetField('briefDescription', v)}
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
          <EntryLinkField
            label="Project / Repository URL"
            value={draft.url}
            onChange={(v) => onSetField('url', v)}
          />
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
            <div className={FORM_GRID_2_CLASS}>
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
          <div className={FORM_GRID_2_CLASS}>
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
          <EntryLinkField
            label="Organization URL"
            value={draft.organizationUrl}
            onChange={(v) => onSetField('organizationUrl', v)}
          />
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
          <div className={FORM_GRID_2_CLASS}>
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
          <div className={FORM_GRID_2_CLASS}>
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
          <AchievementOutcomeSelect
            value={String(metadata.outcome ?? '')}
            onChange={(next) => onSetNested('metadata', 'outcome', next)}
          />
          <EntryLinkField
            label="Proof / Project Link"
            value={draft.link}
            onChange={(v) => onSetField('link', v)}
          />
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
            <div className={FORM_GRID_2_CLASS}>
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
            <div className={FORM_GRID_2_CLASS}>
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
