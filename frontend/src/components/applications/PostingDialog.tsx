import { ListChecks } from 'lucide-react';
import { useId } from 'react';
import type {
  Application,
  BriefPart,
  PostingBrief,
  PostingInput,
  PostingStatus,
} from '../../api/applicationTypes';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import { type ReadLink, usePostingLinks } from '../../hooks/useLinkReader';
import { optionsOf } from '../../utils/browse';
import { checkOptional, tooLong } from '../../utils/contactChecks';
import { CheckedArea, CheckedField } from '../ui/CheckedField';
import { CollapsibleFields } from '../ui/CollapsibleFields';
import { FormDialog } from '../ui/FormDialog';
import { ListField } from '../ui/ListField';
import { RestoredDraftNote } from '../ui/RestoredDraftNote';
import {
  BRIEF_LABELS,
  BRIEF_PARTS,
  POSTING_STATUS_LABELS,
  hasBrief,
} from './applicationMeta';
import { PositionFields } from './PositionFields';
import { PostingTextField } from './PostingTextField';
import { APPLICATION_DRAFT_KEY } from '../../utils/workKeys';

const MAX_REFERENCE_CHARS = 100;
const MAX_BRIEF_LINES = 40;
const MAX_BRIEF_LINE_CHARS = 500;

/** The form shows a part of the posting as a text with one line for each item. */
type PostingDraft = Omit<PostingInput, 'brief'> & { brief: Record<BriefPart, string> };

const sameForm = (one: PostingBrief, other: PostingBrief): boolean =>
  BRIEF_PARTS.every((part) => one[part].join('\n') === other[part].join('\n'));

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

const checkReference = checkOptional(MAX_REFERENCE_CHARS);

interface PostingDialogProps {
  application: Application;
  isSaving: boolean;
  error: string | null;
  readLink: ReadLink;
  onSave: (posting: PostingInput) => void;
  onClose: () => void;
}

/** Corrects what is known about the job. */
export function PostingDialog({
  application,
  isSaving,
  error,
  readLink,
  onSave,
  onClose,
}: PostingDialogProps) {
  const { company, title, description, status } = application.posting;
  const { draft, edit, isChanged, isRestored, forget } = useKeptDraft<PostingDraft>({
    key: APPLICATION_DRAFT_KEY,
    kind: 'posting',
    id: application.id,
    usual: {
      company,
      title,
      country: application.posting.country,
      description,
      external_id: application.posting.external_id,
      status,
      brief: eachPart((part) => application.posting.brief[part].join('\n')),
    },
  });

  const { links, waitsFor } = usePostingLinks(readLink, edit);
  const contextId = useId();
  const isContext = draft.status === 'none';

  return (
    <FormDialog
      title="Edit Job Posting"
      description="Postings are taken down, so the text is kept here."
      saveLabel="Save Job Posting"
      isSaving={isSaving}
      waitsFor={waitsFor}
      error={error}
      isChanged={isChanged}
      onSave={() => {
        const brief: PostingBrief = eachPart((part) => linesOf(draft.brief[part]));
        // One that was not corrected still belongs to the text it was written from.
        onSave({ ...draft, brief: sameForm(brief, application.posting.brief) ? null : brief });
      }}
      onClose={() => {
        forget();
        onClose();
      }}
    >
      {isRestored && <RestoredDraftNote />}
      <div className="grid gap-4 sm:grid-cols-2">
        <PositionFields value={draft} onChange={edit} />
        <CheckedField
          label="Employer's reference (optional)"
          value={draft.external_id}
          check={checkReference}
          placeholder="REQ-1234"
          onChange={(reference) => edit({ external_id: reference })}
        />
        <ListField<PostingStatus>
          label="Job posting"
          value={draft.status}
          onChange={(status) => edit({ status })}
          options={optionsOf(POSTING_STATUS_LABELS)}
        />
      </div>
      <PostingTextField
        links={links}
        label="Original text (optional)"
        value={draft.description}
        rows={10}
        describedBy={isContext ? contextId : undefined}
        onChange={(description) => edit({ description })}
      />
      {isContext && (
        <p
          id={contextId}
          className="cursor-text select-text text-[11px] leading-relaxed text-text-muted"
        >
          There was no posting, so this text is only kept as context. If it is the text of a job
          posting, choose another answer for Job posting, and its match can be checked.
        </p>
      )}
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
