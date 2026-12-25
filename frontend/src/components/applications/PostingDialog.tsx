import { ListChecks } from 'lucide-react';
import type {
  Application,
  BriefPart,
  PostingBrief,
  PostingInput,
  PostingSource,
  PostingStatus,
} from '../../api/applicationTypes';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import { checkOptional, checkRequired, tooLong } from '../../utils/contactChecks';
import { countryName, findCountry } from '../../utils/countries';
import { APPLICATION_DRAFT_KEY } from '../../utils/unsavedForms';
import { CheckedArea, CheckedField } from '../ui/CheckedField';
import { ChosenField } from '../ui/ChosenField';
import { CollapsibleFields } from '../ui/CollapsibleFields';
import { CountrySelect } from '../ui/CountrySelect';
import { FormDialog } from '../ui/FormDialog';
import { ListField } from '../ui/ListField';
import { RestoredDraftNote } from '../ui/RestoredDraftNote';
import {
  BRIEF_LABELS,
  BRIEF_PARTS,
  POSTING_STATUS_LABELS,
  SOURCE_LABELS,
  hasBrief,
  optionsOf,
} from './applicationMeta';

const MAX_NAME_CHARS = 200;
const MAX_REFERENCE_CHARS = 100;
const MAX_DESCRIPTION_CHARS = 200_000;
const MAX_BRIEF_LINES = 40;
const MAX_BRIEF_LINE_CHARS = 500;

/** The form shows a part of the posting as a text with one line for each item. */
type PostingDraft = Omit<PostingInput, 'brief'> & { brief: Record<BriefPart, string> };

const eachPart = <T,>(read: (part: BriefPart) => T) =>
  Object.fromEntries(BRIEF_PARTS.map((part) => [part, read(part)])) as Record<BriefPart, T>;

const linesOf = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

function findLineError(text: string): string | undefined {
  const lines = linesOf(text);
  if (lines.length > MAX_BRIEF_LINES) {
    return `Use at most ${MAX_BRIEF_LINES} lines.`;
  }
  const long = lines.findIndex((line) => line.length > MAX_BRIEF_LINE_CHARS);
  return long < 0 ? undefined : `Line ${long + 1}: ${tooLong(MAX_BRIEF_LINE_CHARS)}`;
}

const checkCompany = checkRequired('the company', MAX_NAME_CHARS);
const checkTitle = checkRequired('the job title', MAX_NAME_CHARS);
const checkEvent = checkOptional(MAX_NAME_CHARS);
const checkReference = checkOptional(MAX_REFERENCE_CHARS);

interface PostingDialogProps {
  application: Application;
  isSaving: boolean;
  error: string | null;
  onSave: (posting: PostingInput) => void;
  onClose: () => void;
}

/** Corrects what is known about the job. */
export function PostingDialog({
  application,
  isSaving,
  error,
  onSave,
  onClose,
}: PostingDialogProps) {
  const { company, title, description, source, status } = application.posting;
  const { draft, edit, isChanged, isRestored, forget } = useKeptDraft<PostingDraft>({
    key: APPLICATION_DRAFT_KEY,
    kind: 'posting',
    id: application.id,
    usual: {
      company,
      title,
      country: application.posting.country,
      description,
      source,
      event_name: application.posting.event_name,
      external_id: application.posting.external_id,
      status,
      brief: eachPart((part) => application.posting.brief[part].join('\n')),
    },
  });
  const country = draft.country.trim();

  return (
    <FormDialog
      title="Edit Job Posting"
      description="Postings are taken down, so the text is kept here."
      saveLabel="Save Job Posting"
      isSaving={isSaving}
      error={error}
      isChanged={isChanged}
      onSave={() => {
        const brief: PostingBrief = eachPart((part) => linesOf(draft.brief[part]));
        onSave({ ...draft, brief });
      }}
      onClose={() => {
        forget();
        onClose();
      }}
    >
      {isRestored && <RestoredDraftNote />}
      <div className="grid gap-4 sm:grid-cols-2">
        <CheckedField
          label="Job title"
          value={draft.title}
          check={checkTitle}
          required
          onChange={(title) => edit({ title })}
        />
        <CheckedField
          label="Company"
          value={draft.company}
          check={checkCompany}
          required
          onChange={(company) => edit({ company })}
        />
        <ChosenField
          label="Country"
          value={country}
          error={findCountry(country) ? undefined : 'Choose a country from the list.'}
        >
          {(list) => (
            <CountrySelect
              {...list}
              label="Country"
              value={country}
              onChange={(code) => edit({ country: countryName(code) })}
            />
          )}
        </ChosenField>
        <CheckedField
          label="Employer's reference (optional)"
          value={draft.external_id}
          check={checkReference}
          placeholder="REQ-1234"
          onChange={(reference) => edit({ external_id: reference })}
        />
        <ListField<PostingSource | ''>
          label="Found through"
          value={draft.source ?? ''}
          onChange={(source) => edit({ source: source || null })}
          options={[{ value: '', label: 'Not specified' }, ...optionsOf(SOURCE_LABELS)]}
        />
        <ListField<PostingStatus>
          label="Job posting"
          value={draft.status}
          onChange={(status) => edit({ status })}
          options={optionsOf(POSTING_STATUS_LABELS)}
        />
        {draft.source === 'event' && (
          <CheckedField
            label="Event (optional)"
            value={draft.event_name}
            check={checkEvent}
            onChange={(name) => edit({ event_name: name })}
          />
        )}
      </div>
      <CheckedArea
        label="Original text (optional)"
        value={draft.description}
        max={MAX_DESCRIPTION_CHARS}
        rows={10}
        onChange={(description) => edit({ description })}
      />
      {(hasBrief(application.posting.brief) || isRestored) && (
        <CollapsibleFields title="Standard Form" icon={ListChecks} startsOpen={isRestored}>
          <p className="cursor-text select-text text-[11px] leading-relaxed text-text-muted">
            What the posting says, in English. Each line is one item.
          </p>
          {BRIEF_PARTS.map((part) => (
            <CheckedArea
              key={part}
              label={BRIEF_LABELS[part]}
              value={draft.brief[part]}
              max={MAX_BRIEF_LINES * MAX_BRIEF_LINE_CHARS}
              findError={findLineError}
              rows={3}
              onChange={(text) => edit((now) => ({ brief: { ...now.brief, [part]: text } }))}
            />
          ))}
        </CollapsibleFields>
      )}
    </FormDialog>
  );
}
