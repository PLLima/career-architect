import type { FoundThrough, NewApplication, PostingInput } from '../../api/applicationTypes';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import { type ReadLink, usePostingLinks } from '../../hooks/useLinkReader';
import { STATUS_KEYS, statusOf } from '../../utils/applicationStatus';
import { today } from '../../utils/days';
import { CheckedArea } from '../ui/CheckedField';
import { DayField } from '../ui/DayField';
import { FormDialog } from '../ui/FormDialog';
import { RestoredDraftNote } from '../ui/RestoredDraftNote';
import { MAX_TEXT_CHARS, NO_BRIEF } from './applicationMeta';
import { FoundThroughFields } from './FoundThroughFields';
import { PositionFields } from './PositionFields';
import { PostingTextField } from './PostingTextField';
import { StatusField } from './StatusField';
import { APPLICATION_DRAFT_KEY } from '../../utils/workKeys';

interface NewDraft
  extends FoundThrough,
    Pick<PostingInput, 'title' | 'company' | 'country' | 'description'> {
  status: string;
  date: string;
  note: string;
}

interface AddApplicationDialogProps {
  isSaving: boolean;
  error: string | null;
  readLink: ReadLink;
  onSave: (application: NewApplication) => void;
  onClose: () => void;
}

/** Adds a position that has no documents yet, such as one with an exam first. */
export function AddApplicationDialog({
  isSaving,
  error,
  readLink,
  onSave,
  onClose,
}: AddApplicationDialogProps) {
  const { draft, edit, isChanged, isRestored, forget } = useKeptDraft<NewDraft>({
    key: APPLICATION_DRAFT_KEY,
    kind: 'new',
    id: '',
    usual: {
      title: '',
      company: '',
      country: '',
      source: null,
      event_name: '',
      source_detail: '',
      description: '',
      status: 'preparation/to_do',
      date: today(),
      note: '',
    },
  });
  const { title, company, country, description, status, date, note } = draft;
  const { source, event_name, source_detail } = draft;

  const { links, waitsFor } = usePostingLinks(readLink, edit);

  return (
    <FormDialog
      title="Add Application"
      description="For a position you have no documents for yet. The ones you save for it later join it."
      saveLabel="Save Application"
      isSaving={isSaving}
      waitsFor={waitsFor}
      error={error}
      isChanged={isChanged}
      onSave={() => {
        const key = STATUS_KEYS.find((known) => known === status);
        if (key) {
          onSave({
            posting: {
              title,
              company,
              country,
              description,
              external_id: '',
              status: 'unknown',
              brief: NO_BRIEF,
            },
            source,
            event_name,
            source_detail,
            step: { ...statusOf(key), date, note },
          });
        }
      }}
      onClose={() => {
        forget();
        onClose();
      }}
    >
      {isRestored && <RestoredDraftNote />}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <PositionFields value={draft} onChange={edit} />
        <FoundThroughFields value={draft} onChange={edit} />
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <StatusField
          label="Where it stands now"
          value={status}
          before={[]}
          onChange={(next) => edit({ status: next })}
        />
        <DayField
          label="Since (optional)"
          calendarLabel="Choose the day"
          value={date}
          onChange={(next) => edit({ date: next })}
        />
      </div>
      <CheckedArea
        label="Note (optional)"
        value={note}
        max={MAX_TEXT_CHARS}
        rows={2}
        placeholder="Shown with this step in the history"
        onChange={(next) => edit({ note: next })}
      />
      <PostingTextField
        links={links}
        label="Text of the job posting (optional)"
        value={description}
        rows={6}
        placeholder="Postings are taken down, so keep the text here. A link in it can be read."
        onChange={(next) => edit({ description: next })}
      />
    </FormDialog>
  );
}
