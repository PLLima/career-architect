import { useId } from 'react';
import type {
  LocalizedArray,
  LocalizedString,
  ProfileLocale,
  ProfileSectionName,
  SkillItem,
} from '../../api/profileTypes';
import { checkLink } from '../../utils/contactChecks';
import { MAX_POSITION, checkSubCategory } from '../../utils/entryChecks';
import { CheckedField } from '../ui/CheckedField';
import { CountryField } from '../ui/CountrySelect';
import { WholeNumberField } from '../ui/WholeNumberField';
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
  ProficiencySelect,
  ShowOnWebsiteCheckbox,
  SkillCategorySelect,
  TimelineFields,
  WebsiteMetadataSection,
} from './SectionModalHelpers';

const COMMON_SUB_CATEGORIES = [
  'Languages',
  'Frameworks & Libraries',
  'Tools & Environments',
  'Core Competencies',
  'Soft Skills',
];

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

// The raw JSON of a draft can hold anything, so only what a field can show gets there.
const textsOf = (raw: unknown): string[] =>
  Array.isArray(raw) ? raw.filter((text): text is string => typeof text === 'string') : [];

function asLocalizedStr(raw: unknown): LocalizedString {
  return Object.fromEntries(
    Object.entries(asRecord(raw)).map(([locale, text]) => [locale, textsOf([text])[0] ?? '']),
  );
}

function asLocalizedArr(raw: unknown): LocalizedArray {
  return Object.fromEntries(
    Object.entries(asRecord(raw)).map(([locale, lines]) => [locale, textsOf(lines)]),
  );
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
  const id = useId();
  const timeline = asRecord(draft.timeline);
  const metadata = asRecord(draft.metadata);
  const techStackRefs = textsOf(draft.techStackRefs);

  const subCategories = [
    ...new Set([...skills.map((skill) => skill.subCategory), ...COMMON_SUB_CATEGORIES]),
  ];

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
            required="the title"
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
                value={metadata.displayOrder}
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
              activeLocale={activeLocale}
              onChange={(next) => onSetField('category', next)}
            />
            <div>
              <CheckedField
                label="Sub-Category *"
                value={String(draft.subCategory ?? '')}
                check={checkSubCategory(subCategories)}
                onChange={(group) => onSetField('subCategory', group)}
                list={`${id}-sub-categories`}
                placeholder="Languages, Frameworks & Libraries..."
              />
              <datalist id={`${id}-sub-categories`}>
                {subCategories.map((group) => (
                  <option key={group} value={group} />
                ))}
              </datalist>
            </div>
          </div>
          <LocalizedStringInput
            label="Skill Name"
            required="the name of the skill"
            value={asLocalizedStr(draft.name)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('name', v)}
            placeholder="Python"
          />
          <ProficiencySelect
            value={draft.proficiencyLevel}
            activeLocale={activeLocale}
            onChange={(level) => onSetField('proficiencyLevel', level)}
          />
          <WebsiteMetadataSection>
            <DisplayOrderInput
              halfWidth
              value={metadata.displayOrder}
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
              halfWidth
              value={metadata.displayOrder}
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
            required="the role title"
            value={asLocalizedStr(draft.title)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('title', v)}
          />
          <div className={FORM_GRID_2_CLASS}>
            <LocalizedStringInput
              label="Company"
              required="the company"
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
              required="the institution"
              value={asLocalizedStr(draft.institution)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('institution', v)}
            />
            <LocalizedStringInput
              label="Degree / Program"
              required="the degree or program"
              value={asLocalizedStr(draft.degree)}
              activeLocale={activeLocale}
              onChange={(v) => onSetField('degree', v)}
            />
          </div>
          <div className={FORM_GRID_3_CLASS}>
            <CountryField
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
              activeLocale={activeLocale}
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
            required="the name of the project"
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
              <WholeNumberField
                label="Priority Score"
                value={metadata.priorityScore ?? 0}
                min={0}
                max={MAX_POSITION}
                onChange={(score) => onSetNested('metadata', 'priorityScore', score)}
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

    case 'volunteering':
      return (
        <>
          <LocalizedStringInput
            label="Role Title"
            required="the role title"
            value={asLocalizedStr(draft.roleTitle)}
            activeLocale={activeLocale}
            onChange={(v) => onSetField('roleTitle', v)}
          />
          <div className={FORM_GRID_2_CLASS}>
            <LocalizedStringInput
              label="Organization"
              required="the organization"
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
              required="the event or award"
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
            activeLocale={activeLocale}
            onChange={(next) => onSetNested('metadata', 'outcome', next)}
          />
          <EntryLinkField
            label="Proof / Project Link"
            value={draft.link}
            onChange={(v) => onSetField('link', v)}
          />
          <DateListEditor
            dates={textsOf(draft.dateIssued)}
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
            required="the title"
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
                value={metadata.displayOrder}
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
