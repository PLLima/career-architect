import { ChevronDown, ChevronRight, Globe } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import type { LocalizedString, ProfileLocale, SkillItem } from '../../api/profileTypes';
import { revealFieldErrors } from '../../hooks/useFieldError';
import { checkRequired } from '../../utils/contactChecks';
import {
  MAX_POSITION,
  checkCourseworkEnd,
  checkEnd,
  checkStart,
  checkSubCategory,
  readMonth,
} from '../../utils/entryChecks';
import { choiceOptions, skillGroupOptions } from '../../utils/entryChoices';
import { LocalizedStringInput } from './LocalizedFields';
import {
  LANGUAGE_FRAMEWORKS,
  NATIVE_LEVEL_LABELS,
  findFrameworkSpec,
  isNativeLanguageLevel,
  matchFrameworkLevelCode,
} from './languageFrameworks';
import { CheckedField, FIELD_LABEL_CLASS } from '../ui/CheckedField';
import { ChosenField } from '../ui/ChosenField';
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

const CUSTOM_FRAMEWORK = '__custom__';
const MAX_FRAMEWORK_CHARS = 64;

const NO_FRAMEWORK: Record<ProfileLocale, string> = {
  en: 'No framework',
  fr: 'Aucun référentiel',
  'pt-br': 'Nenhum padrão',
};

const CUSTOM_FRAMEWORK_LABELS: Record<ProfileLocale, string> = {
  en: 'Custom Framework',
  fr: 'Autre référentiel',
  'pt-br': 'Outro padrão',
};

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

interface ChoiceSelectProps {
  value: string;
  /** The language the choices are named in. */
  activeLocale: ProfileLocale;
  onChange: (next: string) => void;
}

/** One of the fixed choices of an entry; an older value that is none of them stays visible. */
function ChoiceSelect({
  kind,
  label,
  value,
  activeLocale,
  placeholder,
  refusal,
  onChange,
}: ChoiceSelectProps & {
  kind: Parameters<typeof choiceOptions>[0];
  label: string;
  placeholder?: string;
  /** Said while none of the choices is chosen, if the entry needs one. */
  refusal?: string;
}) {
  const options = choiceOptions(kind, activeLocale);
  const isListed = options.some((option) => option.value === value);
  const older = isListed || !value ? [] : choiceOptions(kind, activeLocale, [value]);
  return (
    <ChosenField label={label} value={value} error={isListed ? undefined : refusal}>
      {({ describedBy, ...list }) => (
        <SelectMenu
          {...list}
          ariaDescribedBy={describedBy}
          value={value}
          placeholder={placeholder}
          onChange={onChange}
          options={[...older, ...options]}
        />
      )}
    </ChosenField>
  );
}

export function EducationTypeSelect(props: ChoiceSelectProps) {
  return (
    <ChoiceSelect
      {...props}
      kind="educationType"
      label="Education Type"
      placeholder="Choose a type"
      refusal="Choose the type from the list."
    />
  );
}

/** Whether an achievement shows a result, which one-page resumes put first. */
export function AchievementOutcomeSelect(props: ChoiceSelectProps) {
  return (
    <div className="space-y-1">
      <ChoiceSelect {...props} kind="outcome" label="Outcome" />
      <p className="text-[11px] text-text-muted">
        One-page resumes list results first. An entry that only says you took part fills a place
        that would stay empty.
      </p>
    </div>
  );
}

export function SkillCategorySelect(props: ChoiceSelectProps) {
  return <ChoiceSelect {...props} kind="skillCategory" label="Category *" />;
}

/** The group of a skill: one there is, or a new one that is typed into the search. */
export function SkillGroupField({
  value,
  skills,
  activeLocale,
  onChange,
}: ChoiceSelectProps & { skills: readonly SkillItem[] }) {
  const group = value.trim();
  const groups = skillGroupOptions(skills, activeLocale);
  const check = checkSubCategory(groups);
  const isListed = !group || groups.some((option) => option.value === group);
  return (
    <ChosenField
      label="Sub-Category *"
      value={group}
      error={group ? check(group).error : 'Choose a sub-category, or add one.'}
    >
      {({ describedBy, ...list }) => (
        <SelectMenu
          {...list}
          ariaLabel="Sub-Category"
          ariaDescribedBy={describedBy}
          value={group}
          placeholder="Choose a sub-category"
          searchLabel="Search or add a sub-category"
          checkNew={check}
          onChange={onChange}
          options={isListed ? groups : [...groups, { value: group, label: group }]}
        />
      )}
    </ChosenField>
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
              { value: '', label: NO_FRAMEWORK[activeLocale] },
              ...LANGUAGE_FRAMEWORKS.map((fw) => ({
                value: fw.id,
                label: fw.labels?.[activeLocale] ?? fw.label,
              })),
              { value: CUSTOM_FRAMEWORK, label: CUSTOM_FRAMEWORK_LABELS[activeLocale] },
            ].map((option) => ({ ...option, lang: activeLocale }))}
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
            placeholder={spec ? 'Choose a level' : 'Choose a framework first'}
            options={
              isNative
                ? [{ value: '', label: NATIVE_LEVEL_LABELS[activeLocale], lang: activeLocale }]
                : (spec?.levels ?? []).map((opt) => ({
                    value: opt.code,
                    label: opt.labels[activeLocale] ?? opt.labels.en,
                    lang: activeLocale,
                  }))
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

/** How well a skill is mastered, if anybody says so. */
export function ProficiencySelect({
  value,
  activeLocale,
  onChange,
}: {
  value: unknown;
  activeLocale: ProfileLocale;
  onChange: (next: number | null) => void;
}) {
  return (
    <div className="sm:w-1/2">
      <ChoiceSelect
        kind="proficiency"
        label="Proficiency Level (Optional)"
        value={String(value ?? '')}
        activeLocale={activeLocale}
        onChange={(next) => onChange(next ? Number(next) : null)}
      />
    </div>
  );
}
