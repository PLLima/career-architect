import { useId, useRef, useState } from 'react';
import type { Application, Channel, SentDocument, StatusInput } from '../../api/applicationTypes';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import {
  type NextStep,
  STATUS_KEYS,
  asksWhatWasSent,
  currentLabel,
  dayBefore,
  isWayOut,
  keyOf,
  nextSteps,
  statusLabel,
  statusOf,
} from '../../utils/applicationStatus';
import { today } from '../../utils/days';
import { APPLICATION_DRAFT_KEY } from '../../utils/unsavedForms';
import { choiceCardClass } from '../ui/choiceCard';
import { CheckedArea, FieldError } from '../ui/CheckedField';
import { DayField } from '../ui/DayField';
import { FormDialog } from '../ui/FormDialog';
import { RestoredDraftNote } from '../ui/RestoredDraftNote';
import { MAX_TEXT_CHARS, documentsOf } from './applicationMeta';
import { ChannelField, SentDocumentsField } from './SentFields';
import { StatusField } from './StatusField';

const OTHER = 'other';

interface StatusDraft {
  choice: string;
  other: string;
  date: string;
  note: string;
  channel: Channel | null;
  sent: SentDocument[];
}

interface StatusDialogProps {
  application: Application;
  isSaving: boolean;
  error: string | null;
  onSave: (step: StatusInput) => void;
  onClose: () => void;
}

/** Asks what happened, in the words of the person, and says where the application is then. */
export function StatusDialog({ application, isSaving, error, onSave, onClose }: StatusDialogProps) {
  const { status, history, posting } = application;
  const steps = nextSteps(history);
  const waysOut = steps.filter(isWayOut);
  const waysForward = steps.filter((step) => !isWayOut(step));
  const { draft, edit, isChanged, isRestored, forget } = useKeptDraft<StatusDraft>({
    key: APPLICATION_DRAFT_KEY,
    kind: 'status',
    id: application.id,
    usual: {
      choice: '',
      other: '',
      date: today(),
      note: '',
      channel: application.channel,
      sent:
        application.sent_documents.length > 0
          ? application.sent_documents
          : documentsOf(application),
    },
  });
  const { date, note, channel, sent } = draft;
  // An answer that is kept from before may not fit the status any more.
  const choice =
    draft.choice === OTHER ? OTHER : (steps.find(({ key: step }) => step === draft.choice)?.key ?? '');
  const other = STATUS_KEYS.find((value) => value === draft.other) ?? '';
  const [isAsked, setAsked] = useState(false);
  const groupRef = useRef<HTMLFieldSetElement | null>(null);
  const baseId = useId();

  const key = choice === OTHER ? other : choice;
  const next = key ? statusOf(key) : null;
  const isSending = next !== null && asksWhatWasSent(history, next);
  const choiceError = isAsked && !choice ? 'Choose what happened.' : undefined;

  const handleSave = () => {
    if (!next) {
      setAsked(true);
      groupRef.current?.querySelector('input')?.focus();
      return;
    }
    onSave({
      ...next,
      date,
      note,
      ...(isSending ? { channel, sent_documents: sent } : {}),
    });
  };

  const card = (value: string, label: string, detail?: string) => (
    <label key={value} className={choiceCardClass(choice === value)}>
      <input
        type="radio"
        name={`${baseId}-step`}
        value={value}
        checked={choice === value}
        onChange={() => edit({ choice: value })}
        className="mt-0.5 shrink-0 accent-accent"
      />
      <span className="min-w-0">
        <span className="block font-medium text-text-primary">{label}</span>
        {detail && <span className="block text-[11px] text-text-muted">{detail}</span>}
      </span>
    </label>
  );
  const stepCard = ({ key: value, label, hint }: NextStep) =>
    card(value, label, `${statusLabel(statusOf(value), history)}${hint ? `, such as ${hint}` : ''}`);
  const group = (title: string, listed: readonly NextStep[]) =>
    listed.length > 0 && (
      <div role="group" aria-label={title} className="space-y-1.5">
        <p aria-hidden="true" className="cursor-text select-text text-[11px] text-text-muted">
          {title}
        </p>
        <div className="grid gap-1.5 sm:grid-cols-2">{listed.map(stepCard)}</div>
      </div>
    );

  return (
    <FormDialog
      title="Update Status"
      description={`${posting.title}, ${posting.company}. Now: ${currentLabel(application)}.`}
      widthClass="max-w-2xl"
      saveLabel="Save Status"
      isSaving={isSaving}
      error={error}
      isChanged={isChanged}
      onSave={handleSave}
      onClose={() => {
        forget();
        onClose();
      }}
    >
      {isRestored && <RestoredDraftNote />}
      <fieldset
        ref={groupRef}
        className="min-w-0 space-y-2.5"
        aria-describedby={choiceError ? `${baseId}-error` : undefined}
      >
        <legend className="mb-1.5 cursor-text select-text text-xs font-semibold text-text-primary">
          What happened?
        </legend>
        {group('It goes on', waysForward)}
        {group('It ends here', waysOut)}
        {card(OTHER, 'Something else')}
        <FieldError id={`${baseId}-error`} error={choiceError} />
      </fieldset>

      {choice === OTHER && (
        <StatusField
          label="New status"
          value={other}
          except={keyOf(status)}
          before={history}
          onChange={(next) => edit({ other: next })}
        />
      )}

      {isSending && (
        <>
          <SentDocumentsField application={application} value={sent} onChange={(next) => edit({ sent: next })} />
          <ChannelField value={channel} onChange={(next) => edit({ channel: next })} />
        </>
      )}

      <DayField
        label="Day (optional)"
        calendarLabel="Choose the day"
        value={date}
        range={
          next?.stage === 'preparation'
            ? {}
            : { after: dayBefore(history, history.length) }
        }
        onChange={(next) => edit({ date: next })}
      />
      <CheckedArea
        label="Note (optional)"
        value={note}
        max={MAX_TEXT_CHARS}
        rows={3}
        placeholder="Shown with this step in the history"
        onChange={(next) => edit({ note: next })}
      />
    </FormDialog>
  );
}
