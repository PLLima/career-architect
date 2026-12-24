import { ChevronDown, ChevronRight, Globe } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import type { LocalizedString, ProfileLocale } from '../../api/profileTypes';
import { revealFieldErrors } from '../../hooks/useFieldError';
import { formatEnumLabel } from '../../utils/careerRichText';
import { checkRequired } from '../../utils/contactChecks';
import {
  MAX_POSITION,
  checkCourseworkEnd,
  checkEnd,
  checkStart,
  readMonth,
} from '../../utils/entryChecks';
import { LocalizedStringInput } from './LocalizedFields';
import {
  LANGUAGE_FRAMEWORKS,
  NATIVE_LEVEL_LABELS,
  findFrameworkSpec,
  isNativeLanguageLevel,
  matchFrameworkLevelCode,
} from './languageFrameworks';
import { CheckedField, FIELD_LABEL_CLASS } from '../ui/CheckedField';
import { MonthField } from '../ui/MonthField';
import { SelectMenu } from '../ui/SelectMenu';
import { WholeNumberField } from '../ui/WholeNumberField';

/**
 * Form rows align to the top: every label row is 20px tall, so the inputs
 * line up, and a translation reference under one field only grows that
 * field instead of pushing its neighbours down.
 */
export const FORM_GRID_2_CLASS = 'grid grid-cols-1 items-start gap-3 sm:grid-cols-2';
export const FORM_GRID_3_CLASS = 'grid grid-cols-1 items-start gap-3 sm:grid-cols-3';

/** A checkbox inside a form row, level with the inputs beside it (20px label row + 4px gap). */
export const ALIGNED_CHECKBOX_CLASS =
  'inline-flex h-8 items-center gap-2 text-xs text-text-secondary sm:mt-6';

const EDUCATION_TYPE_OPTIONS = [
  { value: 'degree', label: 'Degree' },
  { value: 'language_course', label: 'Language Course' },
  { value: 'technical_course', label: 'Technical Course' },
  { value: 'high_school', label: 'High School' },
  { value: 'middle_school', label: 'Middle School' },
  { value: 'certification', label: 'Certification' },
];

const ACHIEVEMENT_OUTCOME_OPTIONS = [
  { value: '', label: 'Decided from the award or role' },
  { value: 'result', label: 'Prize, medal, ranking or selection' },
  { value: 'participation', label: 'Took part only' },
];

const SKILL_CATEGORY_OPTIONS = [
  { value: 'hard_skill', label: 'Hard Skill' },
  { value: 'soft_skill', label: 'Soft Skill' },
];

const CUSTOM_FRAMEWORK = '__custom__';
const MAX_FRAMEWORK_CHARS = 64;

const NATIVE_CHECKBOX_LABELS: Record<ProfileLocale, string> = {
  en: 'Native / Mother Tongue',
  fr: 'Natif / Langue maternelle',
  'pt-br': 'Nativo / Língua materna',
};

interface TimelineFieldsProps {
  timeline: Record<string, unknown>;
  includeCourseworkEnd?: boolean;
  onChange: (key: string, value: string | null) => void;
}

export function TimelineFields({
  timeline,
  includeCourseworkEnd = false,
  onChange,
}: TimelineFieldsProps) {
  const start = String(timeline.startDate ?? '');
  // No end means that it goes on; an empty one is still to be entered.
  const isPresent = timeline.endDate == null;

  return (
    <div
      className={includeCourseworkEnd ? FORM_GRID_3_CLASS : FORM_GRID_2_CLASS}
    >
      <MonthField
        label="Start Date (YYYY-MM) *"
        calendarLabel="Choose the start date"
        value={start}
        check={checkStart}
        onChange={(month) => onChange('startDate', month)}
      />
      <MonthField
        label="End Date (YYYY-MM)"
        calendarLabel="Choose the end date"
        value={String(timeline.endDate ?? '')}
        check={checkEnd(start)}
        min={readMonth(start) ?? undefined}
        disabled={isPresent}
        placeholder={isPresent ? 'Present' : '2026-06'}
        onChange={(month) => onChange('endDate', month)}
        extra={
          <label className="inline-flex items-center gap-1 text-[11px] text-text-muted">
            <input
              type="checkbox"
              checked={isPresent}
              onChange={(e) => onChange('endDate', e.target.checked ? null : '')}
            />
            Present
          </label>
        }
      />
      {includeCourseworkEnd && (
        <MonthField
          label="Coursework End (Optional)"
          calendarLabel="Choose the end of the coursework"
          value={String(timeline.courseworkEndDate ?? '')}
          check={checkCourseworkEnd(start)}
          min={readMonth(start) ?? undefined}
          placeholder="2027-06"
          onChange={(month) => onChange('courseworkEndDate', month || null)}
        />
      )}
    </div>
  );
}

export function EducationTypeSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const id = useId();
  const known = EDUCATION_TYPE_OPTIONS.some((opt) => opt.value === value);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        Education Type
      </label>
      <SelectMenu
        id={id}
        value={value}
        placeholder="Choose a type"
        onChange={onChange}
        options={[
          ...(!known && value ? [{ value, label: formatEnumLabel(value) }] : []),
          ...EDUCATION_TYPE_OPTIONS,
        ]}
      />
    </div>
  );
}

/** Whether an achievement shows a result, which one-page resumes put first. */
export function AchievementOutcomeSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        Outcome
      </label>
      <SelectMenu
        id={id}
        value={value}
        onChange={onChange}
        options={ACHIEVEMENT_OUTCOME_OPTIONS}
      />
      <p className="text-[11px] text-text-muted">
        One-page resumes list results first. An entry that only says you took part fills a place
        that would stay empty.
      </p>
    </div>
  );
}

export function SkillCategorySelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const id = useId();
  const known = SKILL_CATEGORY_OPTIONS.some((opt) => opt.value === value);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        Category *
      </label>
      <SelectMenu
        id={id}
        value={value}
        onChange={onChange}
        options={[
          ...(!known && value ? [{ value, label: formatEnumLabel(value) }] : []),
          ...SKILL_CATEGORY_OPTIONS,
        ]}
      />
    </div>
  );
}

interface LanguageModalFieldsProps {
  language: LocalizedString;
  level: LocalizedString;
  frameworkOrStandard: string;
  activeLocale: ProfileLocale;
  onChangeLanguage: (next: LocalizedString) => void;
  onChangeLevel: (next: LocalizedString) => void;
  onChangeFramework: (next: string) => void;
}

export function LanguageModalFields({
  language,
  level,
  frameworkOrStandard,
  activeLocale,
  onChangeLanguage,
  onChangeLevel,
  onChangeFramework,
}: LanguageModalFieldsProps) {
  const id = useId();
  const isNative = isNativeLanguageLevel(level);
  const known = findFrameworkSpec(frameworkOrStandard);
  // Kept apart, because the name of another framework is still to be typed.
  const [isCustom, setIsCustom] = useState(Boolean(frameworkOrStandard.trim()) && !known);
  const spec = isCustom ? undefined : known;
  const selectedFrameworkValue = isCustom ? CUSTOM_FRAMEWORK : (spec?.id ?? '');
  const matchedLevelCode = spec
    ? matchFrameworkLevelCode(spec.id, level)
    : '';

  const handleToggleNative = (checked: boolean) => {
    setIsCustom(false);
    onChangeFramework(checked ? '' : LANGUAGE_FRAMEWORKS[0].id);
    onChangeLevel(checked ? { ...NATIVE_LEVEL_LABELS } : {});
  };

  const handleSelectFramework = (next: string) => {
    setIsCustom(next === CUSTOM_FRAMEWORK);
    onChangeFramework(next === CUSTOM_FRAMEWORK ? '' : next);
    // A level of one framework says nothing about another, so it is asked for again.
    if ((matchedLevelCode || findFrameworkSpec(next)) && !matchFrameworkLevelCode(next, level)) {
      onChangeLevel({});
    }
  };

  const handleSelectPresetLevel = (code: string) => {
    if (!spec) {
      return;
    }
    const found = spec.levels.find((opt) => opt.code === code);
    if (found) {
      onChangeLevel({ ...found.labels });
    }
  };

  return (
    <div className="space-y-3">
      <LocalizedStringInput
        label="Language"
        required="the language"
        value={language}
        activeLocale={activeLocale}
        onChange={onChangeLanguage}
        placeholder="French"
      />

      <label className="flex items-center gap-2 rounded-lg border border-border-subtle bg-surface-base px-3 py-2 text-xs font-medium text-text-primary">
        <input
          type="checkbox"
          checked={isNative}
          onChange={(e) => handleToggleNative(e.target.checked)}
        />
        <span>{NATIVE_CHECKBOX_LABELS[activeLocale]}</span>
        <span className="ml-auto font-mono text-[10px] text-text-muted">
          {NATIVE_LEVEL_LABELS[activeLocale]}
        </span>
      </label>

      <div className={FORM_GRID_2_CLASS}>
        <div className="space-y-1">
          <label htmlFor={`${id}-framework`} className={FIELD_LABEL_CLASS}>
            Framework / Standard
          </label>
          <SelectMenu
            id={`${id}-framework`}
            disabled={isNative}
            value={isNative ? '' : selectedFrameworkValue}
            onChange={handleSelectFramework}
            options={[
              { value: '', label: 'None / Select framework...' },
              ...LANGUAGE_FRAMEWORKS.map((fw) => ({ value: fw.id, label: fw.label })),
              { value: CUSTOM_FRAMEWORK, label: 'Custom Framework' },
            ]}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor={`${id}-level`} className={FIELD_LABEL_CLASS}>
            Proficiency Level ({activeLocale.toUpperCase()})
          </label>
          <SelectMenu
            id={`${id}-level`}
            disabled={isNative || !spec}
            value={isNative ? '' : matchedLevelCode}
            onChange={handleSelectPresetLevel}
            options={
              isNative
                ? [{ value: '', label: NATIVE_LEVEL_LABELS[activeLocale] }]
                : !spec
                  ? [{ value: '', label: 'Select a standard first' }]
                  : [
                      { value: '', label: 'Select proficiency...' },
                      ...spec.levels.map((opt) => ({
                        value: opt.code,
                        label: opt.labels[activeLocale] ?? opt.labels.en,
                      })),
                    ]
            }
          />
        </div>
      </div>

      {!isNative && isCustom && (
        <CheckedField
          label="Custom Framework Name *"
          value={frameworkOrStandard}
          check={checkRequired('the name of the framework', MAX_FRAMEWORK_CHARS)}
          onChange={onChangeFramework}
          placeholder="e.g., TOEFL, IELTS, DALF..."
        />
      )}

      <LocalizedStringInput
        label="Localized Level Label"
        required="the level"
        value={level}
        activeLocale={activeLocale}
        disabled={isNative}
        onChange={onChangeLevel}
        placeholder="Fluent – C1"
      />
    </div>
  );
}

/**
 * Collapsible panel for everything that only affects the portfolio website:
 * visibility, ordering and website-only copy such as a brief description.
 */
export function WebsiteMetadataSection({
  children,
}: {
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  // Stays open while something in it is wrong, or its error would be out of sight.
  const toggle = () => setOpen(!open || revealFieldErrors(boxRef.current));

  return (
    <div
      ref={boxRef}
      data-testid="modal-website-metadata"
      className="rounded-xl border border-border-subtle bg-surface-base/70"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-semibold text-text-secondary transition hover:text-text-primary"
      >
        <span className="inline-flex items-center gap-1.5">
          <Globe className="h-3.5 w-3.5 text-text-muted" />
          Portfolio Website (pllima.com)
        </span>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-text-muted" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-text-muted" />
        )}
      </button>
      {open && (
        <div className="space-y-3 border-t border-border-subtle px-3.5 py-3">
          {children}
        </div>
      )}
    </div>
  );
}

export function ShowOnWebsiteCheckbox({
  checked,
  onChange,
  alignedRow = false,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  alignedRow?: boolean;
}) {
  return (
    <label
      className={
        alignedRow
          ? ALIGNED_CHECKBOX_CLASS
          : 'inline-flex items-center gap-2 text-xs text-text-secondary'
      }
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      Show on website (pllima.com)
    </label>
  );
}

export function DisplayOrderInput({
  value,
  onChange,
  halfWidth = false,
}: {
  value: unknown;
  onChange: (next: number) => void;
  halfWidth?: boolean;
}) {
  return (
    <div className={halfWidth ? 'sm:w-1/2' : ''}>
      <WholeNumberField
        label="Display Order"
        value={value ?? 0}
        min={0}
        max={MAX_POSITION}
        onChange={onChange}
      />
    </div>
  );
}

const PROFICIENCY_OPTIONS = [
  { value: '', label: 'Not set' },
  { value: '1', label: '1 (lowest)' },
  { value: '2', label: '2' },
  { value: '3', label: '3' },
  { value: '4', label: '4' },
  { value: '5', label: '5 (highest)' },
];

/** How well a skill is mastered, if anybody says so. */
export function ProficiencySelect({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (next: number | null) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1 sm:w-1/2">
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        Proficiency Level (Optional)
      </label>
      <SelectMenu
        id={id}
        value={String(value ?? '')}
        onChange={(next) => onChange(next ? Number(next) : null)}
        options={PROFICIENCY_OPTIONS}
      />
    </div>
  );
}
