import { History, Plus, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import type {
  AnswerOrigin,
  AnsweredQuestion,
  Application,
  ApplicationDetails,
} from '../../api/applicationTypes';
import type { ArchivedDocument, ArchivedDocumentsResponse } from '../../api/profileTypes';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import { applyingStep, canHaveSent, dayAfter, dayBefore } from '../../utils/applicationStatus';
import { optionsOf } from '../../utils/browse';
import { checkRequired } from '../../utils/contactChecks';
import { languageName } from '../../utils/languageNames';
import { localIsoDate } from '../../utils/localTime';
import { CheckedArea, CheckedField } from '../ui/CheckedField';
import { CollapsibleFields } from '../ui/CollapsibleFields';
import { DayField } from '../ui/DayField';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { FormDialog } from '../ui/FormDialog';
import { ListField } from '../ui/ListField';
import { RestoredDraftNote } from '../ui/RestoredDraftNote';
import type { SelectOption } from '../ui/SelectMenu';
import {
  DOCUMENT_NAMES,
  MAX_TEXT_CHARS,
  ORIGIN_LABELS,
  documentsOf,
} from './applicationMeta';
import { FoundThroughFields } from './FoundThroughFields';
import { HistoryFields } from './HistoryFields';
import { ChannelField, SentDocumentsField } from './SentFields';
import { APPLICATION_DRAFT_KEY } from '../../utils/workKeys';

const MAX_ANSWERS = 100;
const checkQuestion = checkRequired('the question', 1_000);

function documentOptions(
  documents: readonly ArchivedDocument[],
  current: ArchivedDocument | null,
  id: string | null,
): SelectOption[] {
  const known = documents.some((doc) => doc.id === current?.id);
  const listed = [...(current && !known ? [current] : []), ...documents].map((doc) => ({
    value: doc.id,
    label: doc.target_role || 'Untitled Document',
    // Several can have the same name, one for each language.
    detail: [
      doc.target_language && languageName(doc.target_language),
      doc.target_company,
      localIsoDate(doc.generated_at),
    ]
      .filter((text) => text && text !== 'none')
      .join(', '),
  }));
  return [
    { value: '', label: 'None' },
    ...(id && !listed.some(({ value }) => value === id)
      ? [{ value: id, label: 'A deleted document' }]
      : []),
    ...listed,
  ];
}

interface DetailsDialogProps {
  application: Application;
  /** What can be chosen, once it is loaded. */
  documents: ArchivedDocumentsResponse | null;
  documentsFailed: boolean;
  isSaving: boolean;
  error: string | null;
  onSave: (details: ApplicationDetails) => void;
  onClose: () => void;
}

/** Edits how it was found, what was sent, what was asked and answered, and what to remember. */
export function DetailsDialog({
  application,
  documents,
  documentsFailed,
  isSaving,
  error,
  onSave,
  onClose,
}: DetailsDialogProps) {
  const { draft, edit, isChanged, isRestored, forget } = useKeptDraft<ApplicationDetails>({
    key: APPLICATION_DRAFT_KEY,
    kind: 'details',
    id: application.id,
    usual: {
      resume_id: application.resume_id,
      cover_letter_id: application.cover_letter_id,
      sent_documents: application.sent_documents,
      channel: application.channel,
      source: application.source,
      event_name: application.event_name,
      source_detail: application.source_detail,
      history: application.history,
      company_research: application.company_research,
      answered_questions: application.answered_questions,
      notes: application.notes,
    },
  });
  const addQuestionRef = useRef<HTMLButtonElement | null>(null);
  const { history, answered_questions: answers } = draft;
  const applying = applyingStep(history);
  // An application that ends before it was sent has nothing that was sent.
  const wasSent = canHaveSent(history);
  const editAnswer = (index: number, patch: Partial<AnsweredQuestion>) =>
    edit(({ answered_questions: now }) => ({
      answered_questions: now.map((item, at) => (at === index ? { ...item, ...patch } : item)),
    }));

  const chooseDocument = (patch: Partial<ApplicationDetails>) => {
    const written = documentsOf({ ...draft, ...patch });
    // A document that is not there was not sent.
    edit({ ...patch, sent_documents: draft.sent_documents.filter((n) => written.includes(n)) });
  };

  // Until then a list holds one document, and must not look complete.
  const missing: SelectOption[] = documents
    ? []
    : [
        {
          value: 'missing',
          label: documentsFailed
            ? 'The other documents could not be loaded'
            : 'Loading the other documents...',
          disabled: true,
        },
      ];
  const documentLists = [
    {
      label: DOCUMENT_NAMES.resume,
      field: 'resume_id',
      options: [
        ...documentOptions(documents?.resumes ?? [], application.resume, draft.resume_id),
        ...missing,
      ],
    },
    {
      label: DOCUMENT_NAMES.cover_letter,
      field: 'cover_letter_id',
      options: [
        ...documentOptions(
          documents?.cover_letters ?? [],
          application.cover_letter,
          draft.cover_letter_id,
        ),
        ...missing,
      ],
    },
  ] as const;

  return (
    <FormDialog
      title="Edit Application"
      description={`${application.posting.title}, ${application.posting.company}`}
      saveLabel="Save Application"
      isSaving={isSaving}
      error={error}
      isChanged={isChanged}
      onSave={() => onSave(wasSent ? draft : { ...draft, sent_documents: [], channel: null })}
      onClose={() => {
        forget();
        onClose();
      }}
    >
      {isRestored && <RestoredDraftNote />}
      <div className="grid gap-4 sm:grid-cols-2">
        {documentLists.map(({ label, field, options }) => (
          <ListField
            key={field}
            label={label}
            searchLabel="Search documents"
            value={draft[field] ?? ''}
            onChange={(id) => chooseDocument({ [field]: id || null })}
            options={options}
          />
        ))}
      </div>

      {wasSent && (
        <>
          <SentDocumentsField
            application={draft}
            value={draft.sent_documents}
            onChange={(sent) => edit({ sent_documents: sent })}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <ChannelField value={draft.channel} onChange={(channel) => edit({ channel })} />
            {applying >= 0 && (
              <DayField
                label="Day you applied (optional)"
                calendarLabel="Choose the day you applied"
                value={history[applying].date}
                range={{ after: dayBefore(history, applying), before: dayAfter(history, applying) }}
                onChange={(date) =>
                  edit(({ history: now }) => ({
                    history: now.map((step, at) => (at === applying ? { ...step, date } : step)),
                  }))
                }
              />
            )}
          </div>
        </>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <FoundThroughFields value={draft} onChange={edit} />
      </div>

      <CheckedArea
        label="About the company (optional)"
        value={draft.company_research}
        max={MAX_TEXT_CHARS}
        rows={5}
        onChange={(text) => edit({ company_research: text })}
      />

      <fieldset className="min-w-0 space-y-3">
        <legend className="cursor-text select-text text-xs font-semibold text-text-primary">
          Questions and answers
        </legend>
        <p className="cursor-text select-text text-[11px] text-text-muted">
          What a form, a message or an interviewer asked you, and what you answered.
        </p>
        {answers.map((item, index) => (
          <div
            // The position is what an answer without an ID has.
            key={index}
            role="group"
            aria-label={`Question ${index + 1}`}
            className="space-y-3 rounded-xl border border-border-subtle p-3"
          >
            <CheckedField
              label="Question"
              value={item.question}
              check={checkQuestion}
              required
              onChange={(question) => editAnswer(index, { question })}
            />
            <CheckedArea
              label="Answer"
              value={item.answer}
              max={MAX_TEXT_CHARS}
              what="the answer"
              rows={3}
              onChange={(answer) => editAnswer(index, { answer })}
            />
            <div className="flex flex-wrap items-end gap-2">
              <ListField<AnswerOrigin>
                label="Asked"
                className="flex-1 basis-48"
                value={item.origin}
                onChange={(origin) => editAnswer(index, { origin })}
                options={optionsOf(ORIGIN_LABELS)}
              />
              <button
                type="button"
                aria-label={`Remove question ${index + 1}`}
                onClick={() => {
                  edit({ answered_questions: answers.filter((_, at) => at !== index) });
                  // The button that was pressed is gone.
                  addQuestionRef.current?.focus();
                }}
                className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle px-2.5 text-xs text-text-muted hover:border-red-500/40 hover:text-danger"
              >
                <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                Remove
              </button>
            </div>
          </div>
        ))}
        <button
          ref={addQuestionRef}
          type="button"
          disabled={answers.length >= MAX_ANSWERS}
          onClick={() =>
            edit({
              answered_questions: [
                ...answers,
                {
                  question: '',
                  answer: '',
                  origin: 'application_form',
                  original_question: '',
                  original_answer: '',
                },
              ],
            })
          }
          className={secondaryButtonClass}
        >
          <Plus aria-hidden="true" className="h-3.5 w-3.5" />
          Add Question
        </button>
      </fieldset>

      <CheckedArea
        label="Notes (optional)"
        value={draft.notes}
        max={MAX_TEXT_CHARS}
        rows={4}
        placeholder="Only for you: contacts, impressions, what to do differently"
        onChange={(notes) => edit({ notes })}
      />

      {/* Open for a restored form: what is wrong in it must not be out of sight. */}
      <CollapsibleFields title="Status History" icon={History} startsOpen={isRestored}>
        <HistoryFields steps={history} onChange={(change) => edit((now) => ({ history: change(now.history) }))} />
      </CollapsibleFields>
    </FormDialog>
  );
}
