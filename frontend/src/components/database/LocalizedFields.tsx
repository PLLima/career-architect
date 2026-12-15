import { Plus, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  PROFILE_LOCALES,
  type LocalizedArray,
  type LocalizedString,
  type ProfileLocale,
  type SkillItem,
} from '../../api/profileTypes';
import { pickLocalized } from './sectionMeta';

const LOCALE_LABELS: Record<ProfileLocale, string> = {
  en: 'EN',
  fr: 'FR',
  'pt-br': 'PT-BR',
};

interface LocalizedStringInputProps {
  label: string;
  value: LocalizedString;
  onChange: (next: LocalizedString) => void;
  multiline?: boolean;
  placeholder?: string;
  activeLocale: ProfileLocale;
}

export function LocalizedStringInput({
  label,
  value,
  onChange,
  multiline = false,
  placeholder,
  activeLocale,
}: LocalizedStringInputProps) {
  const current = value[activeLocale] ?? '';
  const fieldId = `loc-str-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${activeLocale}`;

  const handleChange = (nextText: string) => {
    onChange({ ...value, [activeLocale]: nextText });
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label
          htmlFor={fieldId}
          className="cursor-text select-text text-xs font-medium text-text-secondary"
        >
          {label}{' '}
          <span className="font-mono text-[10px] text-text-muted">
            ({LOCALE_LABELS[activeLocale]})
          </span>
        </label>
        <div className="flex items-center gap-1">
          {PROFILE_LOCALES.map((loc) => {
            const filled = Boolean(value[loc]?.trim());
            return (
              <span
                key={loc}
                className={`rounded px-1 py-0.2 font-mono text-[9px] ${
                  filled
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-surface-elevated text-text-muted'
                }`}
              >
                {LOCALE_LABELS[loc]}
              </span>
            );
          })}
        </div>
      </div>
      {multiline ? (
        <textarea
          id={fieldId}
          rows={3}
          value={current}
          onChange={(e) => handleChange(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs text-text-primary outline-none transition focus:border-accent"
        />
      ) : (
        <input
          id={fieldId}
          type="text"
          value={current}
          onChange={(e) => handleChange(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs text-text-primary outline-none transition focus:border-accent"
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
  placeholder = 'Bullet point text...',
}: LocalizedArrayEditorProps) {
  const bullets = value[activeLocale] ?? [];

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
      <div className="flex items-center justify-between gap-2">
        <span className="cursor-text select-text text-xs font-medium text-text-secondary">
          {label}{' '}
          <span className="font-mono text-[10px] text-text-muted">
            ({LOCALE_LABELS[activeLocale]} • {bullets.length})
          </span>
        </span>
        <button
          type="button"
          onClick={addBullet}
          className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-elevated px-2 py-0.5 text-[11px] font-medium text-text-primary transition hover:border-accent hover:text-accent"
        >
          <Plus className="h-3 w-3" />
          Add bullet
        </button>
      </div>
      {bullets.length === 0 ? (
        <p className="cursor-text select-text rounded-lg border border-dashed border-border-subtle px-2.5 py-2 text-[11px] text-text-muted">
          No bullets in {LOCALE_LABELS[activeLocale]} yet.
        </p>
      ) : (
        <div className="space-y-1.5">
          {bullets.map((line, idx) => (
            <div key={`${activeLocale}-${idx}`} className="flex items-start gap-1.5">
              <textarea
                rows={2}
                aria-label={`${label} bullet ${idx + 1} (${LOCALE_LABELS[activeLocale]})`}
                value={line}
                onChange={(e) => updateBullet(idx, e.target.value)}
                placeholder={placeholder}
                className="flex-1 rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1.5 text-xs text-text-primary outline-none transition focus:border-accent"
              />
              <button
                type="button"
                aria-label={`Remove ${label} bullet ${idx + 1}`}
                onClick={() => removeBullet(idx)}
                className="mt-1 rounded-md border border-border-subtle bg-surface-elevated p-1.5 text-text-muted transition hover:border-red-500/40 hover:text-red-500"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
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
}

export function SkillRefPicker({
  skills,
  selectedIds,
  onChange,
  activeLocale,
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
      <div className="flex items-center justify-between gap-2">
        <span className="cursor-text select-text text-xs font-medium text-text-secondary">
          Linked Tech Stack Skills ({selectedIds.length} selected)
        </span>
        <div className="relative w-44">
          <Search className="pointer-events-none absolute top-1.5 left-2 h-3.5 w-3.5 text-text-muted" />
          <input
            type="search"
            aria-label="Filter linked skills"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter skills..."
            className="w-full rounded-md border border-border-subtle bg-surface-panel py-1 pr-2 pl-7 text-[11px] text-text-primary outline-none focus:border-accent"
          />
        </div>
      </div>
      {skills.length === 0 ? (
        <p className="text-[11px] text-text-muted">
          Add entries in the Skills section first to link them here.
        </p>
      ) : (
        <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pt-0.5">
          {filteredSkills.map((skill) => {
            const checked = selectedSet.has(skill._id);
            const label = pickLocalized(skill.name, activeLocale) || skill._id;
            return (
              <button
                key={skill._id}
                type="button"
                aria-pressed={checked}
                onClick={() => toggleSkill(skill._id)}
                className={`rounded-full border px-2 py-0.5 text-[11px] font-medium transition ${
                  checked
                    ? 'border-accent bg-accent text-white'
                    : 'border-border-subtle bg-surface-panel text-text-secondary hover:border-accent/60 hover:text-text-primary'
                }`}
              >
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
  const [draftDate, setDraftDate] = useState('');

  const handleAdd = () => {
    const trimmed = draftDate.trim();
    if (!trimmed) {
      return;
    }
    if (!dates.includes(trimmed)) {
      onChange([...dates, trimmed]);
    }
    setDraftDate('');
  };

  return (
    <div className="space-y-1.5">
      <span className="cursor-text select-text block text-xs font-medium text-text-secondary">
        Dates Issued (YYYY-MM)
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        {dates.map((ym) => (
          <span
            key={ym}
            className="inline-flex items-center gap-1 rounded-full border border-border-subtle bg-surface-elevated px-2.5 py-0.5 font-mono text-[11px] text-text-primary"
          >
            {ym}
            <button
              type="button"
              aria-label={`Remove date ${ym}`}
              onClick={() => onChange(dates.filter((d) => d !== ym))}
              className="text-text-muted hover:text-red-500"
            >
              ×
            </button>
          </span>
        ))}
      </div>
      <div className="flex items-center gap-1.5">
        <input
          type="text"
          aria-label="Add issue date (YYYY-MM)"
          value={draftDate}
          onChange={(e) => setDraftDate(e.target.value)}
          placeholder="2026-06"
          className="w-36 rounded-lg border border-border-subtle bg-surface-base px-2.5 py-1 font-mono text-xs text-text-primary outline-none focus:border-accent"
        />
        <button
          type="button"
          onClick={handleAdd}
          className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text-primary hover:border-accent hover:text-accent"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Date
        </button>
      </div>
    </div>
  );
}
