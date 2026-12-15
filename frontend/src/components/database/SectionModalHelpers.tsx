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

export const MODAL_INPUT_CLASS =
  'h-8 w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 text-xs text-text-primary outline-none focus:border-accent disabled:opacity-50';

export const MODAL_LABEL_CLASS =
  'cursor-text select-text block leading-5 text-xs font-medium text-text-secondary';

const EDUCATION_TYPE_OPTIONS = [
  { value: 'degree', label: 'Degree' },
  { value: 'language_course', label: 'Language Course' },
  { value: 'technical_course', label: 'Technical Course' },
  { value: 'high_school', label: 'High School' },
  { value: 'middle_school', label: 'Middle School' },
  { value: 'certification', label: 'Certification' },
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
      className={`grid grid-cols-1 items-end gap-3 ${
        includeCourseworkEnd ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
      }`}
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
      <select
        id="edu-type"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={MODAL_INPUT_CLASS}
      >
        {!known && value && (
          <option value={value}>{formatEnumLabel(value)}</option>
        )}
        {EDUCATION_TYPE_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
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
      <select
        id="skill-cat"
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={MODAL_INPUT_CLASS}
      >
        {!known && value && (
          <option value={value}>{formatEnumLabel(value)}</option>
        )}
        {SKILL_CATEGORY_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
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

      <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="lang-fw-select" className={MODAL_LABEL_CLASS}>
            Framework / Standard
          </label>
          <select
            id="lang-fw-select"
            disabled={isNative}
            value={isNative ? '' : selectedFrameworkValue}
            onChange={(e) => handleSelectFramework(e.target.value)}
            className={MODAL_INPUT_CLASS}
          >
            <option value="">None / Select framework...</option>
            {LANGUAGE_FRAMEWORKS.map((fw) => (
              <option key={fw.id} value={fw.id}>
                {fw.label}
              </option>
            ))}
            <option value="__custom__">Custom Framework</option>
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="lang-level-select" className={MODAL_LABEL_CLASS}>
            Proficiency Level ({activeLocale.toUpperCase()})
          </label>
          <select
            id="lang-level-select"
            disabled={isNative || !spec}
            value={isNative ? '' : matchedLevelCode}
            onChange={(e) => handleSelectPresetLevel(e.target.value)}
            className={MODAL_INPUT_CLASS}
          >
            {isNative ? (
              <option value="">{NATIVE_LEVEL_LABELS[activeLocale]}</option>
            ) : !spec ? (
              <option value="">Select a standard first</option>
            ) : (
              <>
                <option value="">Select proficiency...</option>
                {spec.levels.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.labels[activeLocale] ?? opt.labels.en}
                  </option>
                ))}
              </>
            )}
          </select>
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
          Website &amp; Display Metadata (pllima.com)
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
      className={`inline-flex ${
        alignedRow ? 'h-8' : ''
      } items-center gap-2 text-xs text-text-secondary`}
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
