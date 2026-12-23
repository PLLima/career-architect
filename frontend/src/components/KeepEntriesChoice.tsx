import { useId, type ReactNode } from 'react';
import type { EarlierResume, LanguageCode } from '../api/types';
import type { EarlierResumeState } from '../hooks/useEarlierResume';
import { countOf } from '../utils/countOf';
import { listOf } from '../utils/listOf';
import { getSectionLabel } from './database/sectionMeta';

const DAY = new Intl.DateTimeFormat('en-US', { dateStyle: 'long' });

/** "December 23, 2026", in the computer's time zone; nothing for an unknown date. */
function dayOf(timestamp: string): string {
  const time = new Date(timestamp);
  return Number.isNaN(time.getTime()) ? '' : DAY.format(time);
}

/** What happens to the professional summary of a resume that keeps its entries. */
function summaryNote(resume: EarlierResume, languages: readonly LanguageCode[]): string {
  if (!resume.summary_kept) {
    return 'AI checks the professional summary and corrects what the Career Database no longer says.';
  }
  const missing = languages.filter((language) => !resume.summary_languages.includes(language));
  return missing.length === 0
    ? 'The professional summary stays as it is.'
    : `The professional summary stays as it is, and AI translates it into ${listOf(
        missing.map((language) => language.toUpperCase()),
      )}.`;
}

function EntryList({ entries }: { entries: EarlierResume['entries'] }) {
  const sections = [...new Set(entries.map((entry) => entry.section))];
  return (
    <ul className="space-y-1">
      {sections.map((section) => (
        <li key={section} className="break-words">
          <span className="font-semibold text-text-secondary">{getSectionLabel(section)}:</span>{' '}
          {entries
            .filter((entry) => entry.section === section)
            .map((entry) => entry.title)
            .join(' • ')}
        </li>
      ))}
    </ul>
  );
}

interface ChoiceProps {
  name: string;
  checked: boolean;
  disabled: boolean;
  label: string;
  hint: string;
  onChoose: () => void;
}

function Choice({ name, checked, disabled, label, hint, onChoose }: ChoiceProps) {
  const labelId = useId();
  const hintId = useId();
  return (
    <label
      className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
        disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'
      } ${
        checked
          ? 'border-accent bg-accent/10 text-text-primary'
          : 'border-border-subtle text-text-secondary hover:border-accent/50'
      }`}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        disabled={disabled}
        aria-labelledby={labelId}
        aria-describedby={hintId}
        onChange={onChoose}
        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-accent"
      />
      <span className="min-w-0 flex-1">
        <span id={labelId} className="block font-medium">
          {label}
        </span>
        <span id={hintId} className="block text-[11px] leading-relaxed text-text-muted">
          {hint}
        </span>
      </span>
    </label>
  );
}

const Note = ({ children }: { children: ReactNode }) => (
  <p className="cursor-text select-text break-words text-[11px] leading-relaxed text-text-muted">
    {children}
  </p>
);

interface KeepEntriesChoiceProps {
  earlier: EarlierResumeState;
  languages: readonly LanguageCode[];
  keep: boolean;
  disabled: boolean;
  onChange: (keepEntries: boolean) => void;
}

/** Whether a resume made again keeps the entries of the last one saved. */
export function KeepEntriesChoice({
  earlier: { status, resume },
  languages,
  keep,
  disabled,
  onChange,
}: KeepEntriesChoiceProps) {
  const name = useId();
  if (status === 'loading') {
    return <Note>Looking for the last resume saved…</Note>;
  }
  if (status === 'failed') {
    return <Note>The last resume saved could not be read, so AI will choose the entries.</Note>;
  }
  if (!resume) {
    return null;
  }
  const day = dayOf(resume.saved_at);
  return (
    <fieldset className="space-y-1.5">
      <legend className="mb-1.5 cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted">
        Entries
      </legend>
      <Choice
        name={name}
        checked={keep}
        disabled={disabled}
        label="Keep the same entries"
        hint={
          day
            ? `Those of the resume saved on ${day}, with their current texts.`
            : 'Those of the last resume saved, with their current texts.'
        }
        onChoose={() => onChange(true)}
      />
      <Choice
        name={name}
        checked={!keep}
        disabled={disabled}
        label="Let AI choose again"
        hint="Entries that did not change may be replaced, too."
        onChoose={() => onChange(false)}
      />
      {resume.added.length > 0 && (
        <Note>
          Added since then{keep ? ', and left out' : ''}:{' '}
          {resume.added.map((entry) => entry.title).join(' • ')}
        </Note>
      )}
      {resume.removed.length > 0 && (
        <Note>
          Deleted since then{keep ? ', and not replaced' : ''}: {resume.removed.join(' • ')}
        </Note>
      )}
      {keep && (
        <>
          <Note>{summaryNote(resume, languages)}</Note>
          <details className="text-[11px] leading-relaxed text-text-muted">
            <summary className="cursor-pointer select-none font-medium text-text-secondary">
              {countOf(resume.entries.length, 'entry', 'entries')} kept
            </summary>
            <div className="mt-1.5 cursor-text select-text">
              <EntryList entries={resume.entries} />
            </div>
          </details>
        </>
      )}
    </fieldset>
  );
}
