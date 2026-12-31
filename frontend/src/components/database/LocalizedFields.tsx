import { Check as CheckMark, Plus, Search, Sparkles, Trash2, Users } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import {
  PROFILE_LOCALES,
  type LocalizedArray,
  type LocalizedString,
  type ProfileLocale,
  type SkillItem,
} from '../../api/profileTypes';
import { isSoftSkillCategory } from '../../utils/careerRichText';
import type { Check } from '../../utils/contactChecks';
import { countOf } from '../../utils/countOf';
import { checkIssued, checkTexts } from '../../utils/entryChecks';
import { languageName } from '../../utils/languageNames';
import {
  hasBullets,
  hasText,
  pickReferenceLocale,
} from '../../utils/translationReference';
import { useFieldError } from '../../hooks/useFieldError';
import { FIELD_INPUT_CLASS, FieldError } from '../ui/CheckedField';
import { MonthField } from '../ui/MonthField';
import { togglePillClass } from '../ui/togglePill';
import { useReferenceLocale } from './referenceLocaleContext';
import { FormattedCareerText, RichTextEditor } from './RichTextEditor';
import { pickLocalized } from './sectionMeta';

const LOCALE_LABELS: Record<ProfileLocale, string> = {
  en: 'EN',
  fr: 'FR',
  'pt-br': 'PT-BR',
};

interface LocaleToggleGroupProps {
  value: ProfileLocale;
  onChange: (next: ProfileLocale) => void;
  ariaLabel: string;
  compact?: boolean;
  /** How many texts a model wrote in each language; those that hold any are marked. */
  written?: Record<ProfileLocale, number>;
}

export function LocaleToggleGroup({
  value,
  onChange,
  ariaLabel,
  compact = false,
  written,
}: LocaleToggleGroupProps) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex shrink-0 rounded-lg border border-border-subtle bg-surface-elevated p-0.5"
    >
      {PROFILE_LOCALES.map((loc) => (
        <button
          key={loc}
          type="button"
          aria-pressed={value === loc}
          title={written?.[loc] ? `${countOf(written[loc], 'text')} written by AI` : undefined}
          onClick={() => onChange(loc)}
          className={`rounded-md px-2 ${
            compact ? 'py-0.5' : 'py-1'
          } whitespace-nowrap text-[11px] font-semibold uppercase transition ${
            value === loc
              ? 'bg-accent text-white'
              : 'text-text-secondary hover:text-text-primary'
          }`}
        >
          {loc}
          {Boolean(written?.[loc]) && (
            <Sparkles aria-hidden="true" className="ml-1 inline h-3 w-3 align-[-1px]" />
          )}
        </button>
      ))}
    </div>
  );
}

const FORMATTING_HINT_TITLE = 'Type *bold* or **italic**, or highlight text to format it';

/** Reminder of the rich-text notation, with the full explanation as a tooltip. */
function FormattingHint() {
  return (
    <span
      title={FORMATTING_HINT_TITLE}
      className="mr-0.5 hidden cursor-help select-none font-mono text-[9px] text-text-muted sm:inline"
    >
      *bold* • **italic**
    </span>
  );
}

/** One mark per language, with a check once that language has content. */
function LocaleFillPills({ isFilled }: { isFilled: (locale: ProfileLocale) => boolean }) {
  return (
    <>
      {PROFILE_LOCALES.map((loc) => {
        const filled = isFilled(loc);
        return (
          <span
            key={loc}
            role="img"
            aria-label={`${languageName(loc)}: ${filled ? 'filled' : 'empty'}`}
            title={`${languageName(loc)}: ${filled ? 'filled' : 'empty'}`}
            data-filled={filled}
            className={`inline-flex cursor-default select-none items-center gap-0.5 whitespace-nowrap rounded border px-1 py-0.5 font-mono text-[10px] leading-none ${
              filled
                ? 'border-border-subtle bg-surface-elevated text-text-secondary'
                : 'border-dashed border-text-muted/60 text-text-muted'
            }`}
          >
            {filled && <CheckMark aria-hidden="true" className="h-2.5 w-2.5" />}
            {LOCALE_LABELS[loc]}
          </span>
        );
      })}
    </>
  );
}

const REFERENCE_CLASS =
  'cursor-text select-text whitespace-pre-line rounded-md border border-border-subtle/70 bg-surface-elevated/60 px-2.5 py-1.5 text-[11px] leading-relaxed text-text-muted';

/**
 * Read-only text in another language shown under a field being translated,
 * tagged with `lang` so screen readers and spell-checkers treat it correctly.
 */
function TranslationReference({
  locale,
  text,
  richText,
  testId,
  ordinal,
}: {
  locale: ProfileLocale;
  text: string;
  richText: boolean;
  testId: string;
  ordinal?: number;
}) {
  return (
    <p data-testid={testId} lang={locale} className={REFERENCE_CLASS}>
      <span lang="en" className="sr-only">
        {`Translation reference in ${LOCALE_LABELS[locale]}${ordinal ? `, bullet ${ordinal}` : ''}: `}
      </span>
      <span
        aria-hidden="true"
        className="mr-1.5 select-none rounded bg-surface-panel px-1 py-0.2 font-mono text-[9px] font-semibold text-text-secondary"
      >
        {LOCALE_LABELS[locale]}
        {ordinal ? ` #${ordinal}` : ''}
      </span>
      {richText ? <FormattedCareerText text={text} /> : text}
    </p>
  );
}

interface LocalizedStringInputProps {
  label: string;
  value: LocalizedString;
  onChange: (next: LocalizedString) => void;
  multiline?: boolean;
  richText?: boolean;
  disabled?: boolean;
  placeholder?: string;
  activeLocale: ProfileLocale;
  /** What an entry cannot go without, e.g. "the company", in at least one language. */
  required?: string;
}

export function LocalizedStringInput({
  label,
  value,
  onChange,
  multiline = false,
  richText = false,
  disabled = false,
  placeholder,
  activeLocale,
  required,
}: LocalizedStringInputProps) {
  const isLine = !richText && !multiline;
  const { shownError, errorId, showError, inputProps } = useFieldError(
    isLine && !disabled ? checkTexts(value, activeLocale, required) : undefined,
  );
  const current = value[activeLocale] ?? '';
  const fieldId = `${useId()}-${activeLocale}`;
  const testName = `loc-str-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${activeLocale}`;
  const defaultLocale = useReferenceLocale();
  const referenceLocale = disabled
    ? null
    : pickReferenceLocale(value, activeLocale, defaultLocale, hasText);

  const handleChange = (nextText: string) => {
    onChange({ ...value, [activeLocale]: nextText });
  };

  return (
    <div className="space-y-1">
      <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <label
          htmlFor={fieldId}
          className="cursor-text select-text text-xs font-medium text-text-secondary"
        >
          {label}
          {required && ' *'}{' '}
          <span className="font-mono text-[10px] text-text-muted">
            ({LOCALE_LABELS[activeLocale]})
          </span>
        </label>
        <div className="flex items-center gap-1">
          {richText && !disabled && <FormattingHint />}
          <LocaleFillPills isFilled={(loc) => hasText(value[loc])} />
        </div>
      </div>
      {/* A field per language: undoing never brings back the text of another one. */}
      {richText ? (
        <RichTextEditor
          key={activeLocale}
          id={fieldId}
          ariaLabel={`${label} (${LOCALE_LABELS[activeLocale]})`}
          lang={activeLocale}
          value={current}
          onChange={handleChange}
          multiline={multiline}
          disabled={disabled}
          placeholder={placeholder}
        />
      ) : multiline ? (
        <textarea
          key={activeLocale}
          id={fieldId}
          lang={activeLocale}
          rows={3}
          disabled={disabled}
          value={current}
          onChange={(e) => handleChange(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs text-text-primary outline-none transition focus:border-accent disabled:opacity-60"
        />
      ) : (
        <input
          key={activeLocale}
          id={fieldId}
          lang={activeLocale}
          type="text"
          disabled={disabled}
          value={current}
          onChange={(e) => handleChange(e.target.value)}
          onBlur={showError}
          placeholder={placeholder}
          className={FIELD_INPUT_CLASS}
          {...inputProps}
        />
      )}
      <FieldError id={errorId} error={shownError} />
      {referenceLocale && (
        <TranslationReference
          locale={referenceLocale}
          text={(value[referenceLocale] ?? '').trim()}
          richText={richText}
          testId={`translation-ref-${testName}`}
        />
      )}
    </div>
  );
}

interface LocalizedArrayEditorProps {
  label: string;
  value: LocalizedArray;
  onChange: (next: LocalizedArray) => void;
  activeLocale: ProfileLocale;
  placeholder?: string;
}

export function LocalizedArrayEditor({
  label,
  value,
  onChange,
  activeLocale,
  placeholder = 'Bullet point text (*bold*, **italic**)...',
}: LocalizedArrayEditorProps) {
  const bullets = value[activeLocale] ?? [];
  const defaultLocale = useReferenceLocale();
  const referenceLocale = pickReferenceLocale(
    value,
    activeLocale,
    defaultLocale,
    hasBullets,
  );
  const referenceBullets = referenceLocale ? (value[referenceLocale] ?? []) : [];
  const remainingReferences = referenceBullets
    .slice(bullets.length)
    .map((line, offset) => ({ line: line.trim(), ordinal: bullets.length + offset + 1 }))
    .filter((entry) => entry.line);

  const updateBullet = (idx: number, nextText: string) => {
    const next = [...bullets];
    next[idx] = nextText;
    onChange({ ...value, [activeLocale]: next });
  };

  const addBullet = () => {
    onChange({ ...value, [activeLocale]: [...bullets, ''] });
  };

  const removeBullet = (idx: number) => {
    onChange({
      ...value,
      [activeLocale]: bullets.filter((_, i) => i !== idx),
    });
  };

  return (
    <div className="space-y-1.5">
      <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span className="cursor-text select-text text-xs font-medium text-text-secondary">
          {label}{' '}
          <span className="font-mono text-[10px] text-text-muted">
            ({LOCALE_LABELS[activeLocale]} • {bullets.length})
          </span>
        </span>
        <div className="flex items-center gap-1">
          <FormattingHint />
          <LocaleFillPills isFilled={(loc) => hasBullets(value[loc])} />
          <button
            type="button"
            onClick={addBullet}
            className="ml-1 inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-border-subtle bg-surface-elevated px-2 py-0.5 text-[11px] font-medium text-text-primary transition hover:border-accent hover:text-accent"
          >
            <Plus className="h-3 w-3" />
            Add bullet
          </button>
        </div>
      </div>
      {bullets.length === 0 ? (
        <p className="cursor-text select-text rounded-lg border border-dashed border-border-subtle px-2.5 py-2 text-[11px] text-text-muted">
          No bullets in {LOCALE_LABELS[activeLocale]} yet.
        </p>
      ) : (
        <div className="space-y-1.5">
          {bullets.map((line, idx) => {
            const reference = (referenceBullets[idx] ?? '').trim();
            return (
              <div key={`${activeLocale}-${idx}`} className="flex items-start gap-1.5">
                <div className="min-w-0 flex-1 space-y-1">
                  <RichTextEditor
                    ariaLabel={`${label} bullet ${idx + 1} (${LOCALE_LABELS[activeLocale]})`}
                    lang={activeLocale}
                    value={line}
                    onChange={(nextText) => updateBullet(idx, nextText)}
                    placeholder={placeholder}
                    minHeightClass="min-h-[46px]"
                  />
                  {referenceLocale && reference && (
                    <TranslationReference
                      locale={referenceLocale}
                      text={reference}
                      richText
                      ordinal={idx + 1}
                      testId={`translation-ref-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${idx + 1}`}
                    />
                  )}
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${label} bullet ${idx + 1}`}
                  onClick={() => removeBullet(idx)}
                  className="mt-1 rounded-md border border-border-subtle bg-surface-elevated p-1.5 text-text-muted transition hover:border-red-500/40 hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {referenceLocale && remainingReferences.length > 0 && (
        <div
          data-testid="translation-ref-remaining"
          className="space-y-1 rounded-lg border border-dashed border-border-subtle p-2"
        >
          <p className="cursor-text select-text text-[10px] font-medium text-text-muted">
            Still to translate from {LOCALE_LABELS[referenceLocale]} — add a
            bullet for each:
          </p>
          {remainingReferences.map(({ line, ordinal }) => (
            <TranslationReference
              key={ordinal}
              locale={referenceLocale}
              text={line}
              richText
              ordinal={ordinal}
              testId={`translation-ref-remaining-${ordinal}`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface SkillRefPickerProps {
  skills: SkillItem[];
  selectedIds: string[];
  onChange: (next: string[]) => void;
  activeLocale: ProfileLocale;
  onCreateNewSkill?: () => void;
}

export function SkillRefPicker({
  skills,
  selectedIds,
  onChange,
  activeLocale,
  onCreateNewSkill,
}: SkillRefPickerProps) {
  const [filter, setFilter] = useState('');
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filteredSkills = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return skills.filter((skill) => {
      if (!q) {
        return true;
      }
      const label = pickLocalized(skill.name, activeLocale).toLowerCase();
      return (
        label.includes(q) ||
        skill.subCategory.toLowerCase().includes(q) ||
        skill.category.toLowerCase().includes(q)
      );
    });
  }, [skills, filter, activeLocale]);

  const toggleSkill = (id: string) => {
    if (selectedSet.has(id)) {
      onChange(selectedIds.filter((item) => item !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  return (
    <div className="space-y-2 rounded-lg border border-border-subtle bg-surface-base p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="cursor-text select-text text-xs font-medium text-text-secondary">
          Linked Tech Stack Skills ({selectedIds.length} selected)
        </span>
        <div className="flex min-w-0 items-center gap-1.5">
          <div className="relative w-40 min-w-0">
            <Search className="pointer-events-none absolute top-1.5 left-2 h-3.5 w-3.5 text-text-muted" />
            <input
              type="search"
              aria-label="Filter linked skills"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter skills..."
              className="h-7 w-full rounded-md border border-border-subtle bg-surface-panel pr-2 pl-7 text-[11px] text-text-primary outline-none focus:border-accent"
            />
          </div>
          {onCreateNewSkill && (
            <button
              type="button"
              onClick={onCreateNewSkill}
              className="inline-flex h-7 cursor-pointer items-center gap-1 whitespace-nowrap rounded-md border border-accent/40 bg-accent/10 px-2 text-[11px] font-semibold text-accent transition hover:bg-accent hover:text-white"
            >
              <Plus className="h-3 w-3" />
              New Skill
            </button>
          )}
        </div>
      </div>
      <p className="text-[11px] text-text-muted">
        One-page resumes list a skill only when an entry they show links it or names it.
      </p>
      {skills.length === 0 ? (
        <p className="text-[11px] text-text-muted">
          No skills yet. Click &ldquo;New Skill&rdquo; above to create and link one.
        </p>
      ) : (
        <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pt-0.5">
          {filteredSkills.map((skill) => {
            const checked = selectedSet.has(skill._id);
            const isSoft = isSoftSkillCategory(skill.category);
            const label = pickLocalized(skill.name, activeLocale) || skill._id;
            // Linked or not is what counts here: a soft skill only has another icon.
            const Icon = checked ? CheckMark : isSoft ? Users : null;
            return (
              <button
                key={skill._id}
                type="button"
                aria-pressed={checked}
                onClick={() => toggleSkill(skill._id)}
                className={`${togglePillClass(checked)} inline-flex items-center gap-1`}
              >
                {Icon && <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />}
                {label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface DateListEditorProps {
  dates: string[];
  onChange: (next: string[]) => void;
}

export function DateListEditor({ dates, onChange }: DateListEditorProps) {
  const [typed, setTyped] = useState('');
  // A draft can hold a year whose month nobody said.
  const incomplete = dates.find((date) => checkIssued(date).error);

  const check: Check = (raw) => {
    if (raw.trim() || dates.length === 0) {
      return checkIssued(raw);
    }
    return incomplete === undefined
      ? { value: '' }
      : { error: `Remove ${incomplete}, and add the date with its month.` };
  };

  return (
    <div className="space-y-1.5">
      <div className="sm:w-1/2 sm:pr-1.5">
        <MonthField
          label="Dates Issued (YYYY-MM) *"
          calendarLabel="Choose a date of issue"
          value={typed}
          check={check}
          placeholder="2026-06"
          onChange={setTyped}
          onComplete={(month) => {
            setTyped('');
            if (!dates.includes(month)) {
              onChange([...dates, month]);
            }
          }}
        />
      </div>
      {dates.length > 0 && (
        <ul aria-label="Dates issued" className="flex flex-wrap items-center gap-1.5">
          {dates.map((date) => (
            <li
              key={date}
              className={`cursor-text select-text inline-flex items-center gap-1 rounded-full border bg-surface-elevated px-2.5 py-0.5 font-mono text-[11px] text-text-primary ${
                date === incomplete ? 'border-red-500' : 'border-border-subtle'
              }`}
            >
              {date}
              <button
                type="button"
                aria-label={`Remove date ${date}`}
                onClick={() => onChange(dates.filter((other) => other !== date))}
                className="cursor-pointer text-text-muted hover:text-danger"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
