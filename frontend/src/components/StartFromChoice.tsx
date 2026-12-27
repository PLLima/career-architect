import { useId } from 'react';
import type { StartingResume } from '../api/types';
import { countOf } from '../utils/countOf';
import { languageName } from '../utils/languageNames';
import { longDay } from '../utils/localTime';
import { OUTCOME_LABELS } from '../utils/startingResumes';
import { cleanName } from './database/documentBrowse';
import { SelectMenu, type SelectOption } from './ui/SelectMenu';

const AI_CHOOSES: SelectOption = { value: '', label: 'Let AI choose the entries' };

/** "Data Engineer at Acme". */
const nameOf = ({ role, company }: StartingResume): string =>
  [cleanName(role) || 'Resume', cleanName(company)].filter(Boolean).join(' at ');

const deletedOf = ({ removed }: StartingResume): string =>
  removed > 0 ? `${countOf(removed, 'entry', 'entries')} deleted since` : '';

const factsOf = (resume: StartingResume): string =>
  [
    longDay(resume.saved_at),
    resume.language && languageName(resume.language),
    OUTCOME_LABELS[resume.outcome],
    deletedOf(resume),
  ]
    .filter(Boolean)
    .join(' • ');

interface StartFromChoiceProps {
  /** The earlier resumes for a position, the best first. */
  resumes: readonly StartingResume[];
  chosen?: StartingResume;
  disabled: boolean;
  onChange: (resume: StartingResume | undefined) => void;
}

/**
 * Whether AI chooses the entries of a resume for a position, or they are those of an earlier
 * one. A chosen resume stays in the list, also when others are better for a new position.
 */
export function StartFromChoice({ resumes, chosen, disabled, onChange }: StartFromChoiceProps) {
  const noteId = useId();
  const isListed = resumes.some(({ id }) => id === chosen?.id);
  const offered = chosen && !isListed ? [chosen, ...resumes] : resumes;
  if (offered.length === 0) {
    return null;
  }
  return (
    <div className="space-y-1.5">
      <span
        aria-hidden="true"
        className="block cursor-text select-text text-[11px] font-semibold uppercase tracking-wider text-text-muted"
      >
        Entries
      </span>
      <SelectMenu
        ariaLabel="Entries"
        ariaDescribedBy={noteId}
        searchLabel="Search earlier resumes"
        value={chosen?.id ?? ''}
        options={[
          AI_CHOOSES,
          ...offered.map((resume) => ({
            value: resume.id,
            label: nameOf(resume),
            description: factsOf(resume),
          })),
        ]}
        disabled={disabled}
        onChange={(id) => onChange(offered.find((resume) => resume.id === id))}
        className="h-[30px] w-full bg-surface-elevated!"
      />
      <p
        id={noteId}
        className="cursor-text select-text break-words text-[11px] leading-relaxed text-text-muted"
      >
        {chosen ? (
          <>
            {factsOf(chosen)}. The new resume shows the same entries with their current texts, and
            AI writes its summary for this position.
          </>
        ) : (
          'Or start from an earlier resume, and keep its entries.'
        )}
      </p>
    </div>
  );
}
