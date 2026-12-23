import { ChevronDown, ChevronRight, Globe } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { LocalizedString, ProfileLocale } from '../../api/profileTypes';
import { formatEnumLabel } from '../../utils/careerRichText';
import { LocalizedStringInput } from './LocalizedFields';
import {
  LANGUAGE_FRAMEWORKS,
  NATIVE_LEVEL_LABELS,
  findFrameworkSpec,
  isNativeLanguageLevel,
  matchFrameworkLevelCode,
} from './languageFrameworks';
import { SelectMenu } from '../ui/SelectMenu';

export const MODAL_INPUT_CLASS =
  'h-8 w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 text-xs text-text-primary outline-none focus:border-accent disabled:opacity-50';

export const MODAL_LABEL_CLASS =
  'cursor-text select-text block leading-5 text-xs font-medium text-text-secondary';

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
  const endDate = typeof timeline.endDate === 'string' ? timeline.endDate : '';
  const isPresent = !endDate;

  return (
    <div
      className={includeCourseworkEnd ? FORM_GRID_3_CLASS : FORM_GRID_2_CLASS}
    >
      <div className="space-y-1">
        <label htmlFor="field-start-date" className={MODAL_LABEL_CLASS}>
          Start Date (YYYY-MM) *
        </label>
        <input
          id="field-start-date"
          type="text"
          required
          placeholder="2025-09"
          value={String(timeline.startDate ?? '')}
          onChange={(e) => onChange('startDate', e.target.value)}
          className={`${MODAL_INPUT_CLASS} font-mono`}
        />
      </div>
      <div className="space-y-1">
        <div className="flex min-h-5 items-center justify-between gap-2">
          <label
            htmlFor="field-end-date"
            className="text-xs font-medium text-text-secondary"
          >
            End Date (YYYY-MM)
          </label>
          <label className="inline-flex items-center gap-1 text-[11px] text-text-muted">
            <input
              type="checkbox"
              checked={isPresent}
              onChange={(e) =>
                onChange(
                  'endDate',
                  e.target.checked ? null : String(timeline.startDate ?? ''),
                )
              }
            />
            Present
          </label>
        </div>
        <input
          id="field-end-date"
          type="text"
          disabled={isPresent}
          placeholder="2026-06"
          value={endDate}
          onChange={(e) => onChange('endDate', e.target.value || null)}
          className={`${MODAL_INPUT_CLASS} font-mono`}
        />
      </div>
      {includeCourseworkEnd && (
        <div className="space-y-1">
          <label htmlFor="field-cw-end-date" className={MODAL_LABEL_CLASS}>
            Coursework End (Optional)
          </label>
          <input
            id="field-cw-end-date"
            type="text"
            placeholder="2027-06"
            value={String(timeline.courseworkEndDate ?? '')}
            onChange={(e) =>
              onChange('courseworkEndDate', e.target.value || null)
            }
            className={`${MODAL_INPUT_CLASS} font-mono`}
          />
        </div>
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
  const known = EDUCATION_TYPE_OPTIONS.some((opt) => opt.value === value);
  return (
    <div className="space-y-1">
      <label htmlFor="edu-type" className={MODAL_LABEL_CLASS}>
        Education Type
      </label>
      <SelectMenu
        id="edu-type"
        value={value}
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
  return (
    <div className="space-y-1">
      <label htmlFor="ach-outcome" className={MODAL_LABEL_CLASS}>
        Outcome
      </label>
      <SelectMenu
        id="ach-outcome"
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
  const known = SKILL_CATEGORY_OPTIONS.some((opt) => opt.value === value);
  return (
    <div className="space-y-1">
      <label htmlFor="skill-cat" className={MODAL_LABEL_CLASS}>
        Category *
      </label>
      <SelectMenu
        id="skill-cat"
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
  const isNative = isNativeLanguageLevel(level);
  const spec = findFrameworkSpec(frameworkOrStandard);
  const selectedFrameworkValue = spec
    ? spec.id
    : frameworkOrStandard.trim()
      ? '__custom__'
      : '';
  const matchedLevelCode = spec
    ? matchFrameworkLevelCode(spec.id, level)
    : '';

  const handleToggleNative = (checked: boolean) => {
    if (checked) {
      onChangeFramework('');
      onChangeLevel({ ...NATIVE_LEVEL_LABELS });
    } else {
      const defaultFw = LANGUAGE_FRAMEWORKS[0];
      onChangeFramework(defaultFw.id);
      onChangeLevel({ ...defaultFw.levels[1].labels });
    }
  };

  const handleSelectFramework = (nextFw: string) => {
    if (nextFw === '__custom__') {
      onChangeFramework('Custom');
      return;
    }
    onChangeFramework(nextFw);
    const nextSpec = findFrameworkSpec(nextFw);
    if (nextSpec && !matchFrameworkLevelCode(nextFw, level)) {
      onChangeLevel({ ...nextSpec.levels[0].labels });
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
          <label htmlFor="lang-fw-select" className={MODAL_LABEL_CLASS}>
            Framework / Standard
          </label>
          <SelectMenu
            id="lang-fw-select"
            disabled={isNative}
            value={isNative ? '' : selectedFrameworkValue}
            onChange={handleSelectFramework}
            options={[
              { value: '', label: 'None / Select framework...' },
              ...LANGUAGE_FRAMEWORKS.map((fw) => ({ value: fw.id, label: fw.label })),
              { value: '__custom__', label: 'Custom Framework' },
            ]}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="lang-level-select" className={MODAL_LABEL_CLASS}>
            Proficiency Level ({activeLocale.toUpperCase()})
          </label>
          <SelectMenu
            id="lang-level-select"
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

      {!isNative && selectedFrameworkValue === '__custom__' && (
        <div className="space-y-1">
          <label htmlFor="lang-fw-custom" className={MODAL_LABEL_CLASS}>
            Custom Framework Name
          </label>
          <input
            id="lang-fw-custom"
            type="text"
            value={frameworkOrStandard}
            onChange={(e) => onChangeFramework(e.target.value)}
            placeholder="e.g., TOEFL, IELTS, DALF..."
            className={MODAL_INPUT_CLASS}
          />
        </div>
      )}

      <LocalizedStringInput
        label="Localized Level Label"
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

  return (
    <div
      data-testid="modal-website-metadata"
      className="rounded-xl border border-border-subtle bg-surface-base/70"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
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
  id,
  value,
  onChange,
  halfWidth = false,
}: {
  id: string;
  value: number;
  onChange: (next: number) => void;
  halfWidth?: boolean;
}) {
  return (
    <div className={`space-y-1 ${halfWidth ? 'sm:w-1/2' : ''}`}>
      <label htmlFor={id} className={MODAL_LABEL_CLASS}>
        Display Order
      </label>
      <input
        id={id}
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className={MODAL_INPUT_CLASS}
      />
    </div>
  );
}
