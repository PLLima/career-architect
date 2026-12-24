import { useId, useRef, useState } from 'react';
import type { Application, Channel, SentDocument, StatusInput } from '../../api/applicationTypes';
import {
  STATUS_KEYS,
  type StatusKey,
  dayBefore,
  keyOf,
  nextSteps,
  statusLabel,
  statusOf,
} from '../../utils/applicationStatus';
import { today } from '../../utils/days';
import { ChosenField } from '../ui/ChosenField';
import { choiceCardClass } from '../ui/choiceCard';
import { CheckedArea, FieldError } from '../ui/CheckedField';
import { DayField } from '../ui/DayField';
import { FormDialog } from '../ui/FormDialog';
import { SelectMenu } from '../ui/SelectMenu';
import { MAX_TEXT_CHARS, documentsOf } from './applicationMeta';
import { ChannelField, SentDocumentsField } from './SentFields';

const OTHER = 'other';

interface StatusDialogProps {
  application: Application;
  isSaving: boolean;
  error: string | null;
  onSave: (step: StatusInput) => void;
  onClose: () => void;
}

/** Asks what happened, in the words of the person, and says where the application is then. */
export function StatusDialog({ application, isSaving, error, onSave, onClose }: StatusDialogProps) {
  const { status, posting } = application;
  const steps = nextSteps(status);
  const [choice, setChoice] = useState<StatusKey | typeof OTHER | ''>('');
  const [other, setOther] = useState<StatusKey | ''>('');
  const [isAsked, setAsked] = useState(false);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [channel, setChannel] = useState<Channel | null>(application.channel);
  const [sent, setSent] = useState<SentDocument[]>(() => documentsOf(application));
  const groupRef = useRef<HTMLFieldSetElement | null>(null);
  const baseId = useId();

  const key = choice === OTHER ? other : choice;
  const next = key ? statusOf(key) : null;
  const isApplying = status.stage === 'preparation' && next !== null && next.stage !== 'preparation';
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
      ...(isApplying ? { channel, sent_documents: sent } : {}),
    });
  };

  const options = [...steps, { key: OTHER, label: 'Something else' } as const];

  return (
    <FormDialog
      title="Update Status"
      description={`${posting.title}, ${posting.company}. Now: ${statusLabel(status)}.`}
      widthClass="max-w-lg"
      saveLabel="Save Status"
      isSaving={isSaving}
      error={error}
      isChanged={choice !== '' || note.trim() !== ''}
      onSave={handleSave}
      onClose={onClose}
    >
      <fieldset
        ref={groupRef}
        className="min-w-0 space-y-1.5"
        aria-describedby={choiceError ? `${baseId}-error` : undefined}
      >
        <legend className="mb-1.5 cursor-text select-text text-xs font-semibold text-text-primary">
          What happened?
        </legend>
        {options.map(({ key: value, label }) => (
          <label key={value} className={choiceCardClass(choice === value)}>
            <input
              type="radio"
              name={`${baseId}-step`}
              value={value}
              checked={choice === value}
              onChange={() => setChoice(value)}
              className="mt-0.5 shrink-0 accent-accent"
            />
            <span className="min-w-0">
              <span className="block font-medium text-text-primary">{label}</span>
              {value !== OTHER && (
                <span className="block text-[11px] text-text-muted">
                  {statusLabel(statusOf(value))}
                </span>
              )}
            </span>
          </label>
        ))}
        <FieldError id={`${baseId}-error`} error={choiceError} />
      </fieldset>

      {choice === OTHER && (
        <ChosenField label="New status" value={other} error={other ? undefined : 'Choose a status.'}>
          {({ describedBy, ...list }) => (
            <SelectMenu<StatusKey | ''>
              {...list}
              ariaLabel="New status"
              ariaDescribedBy={describedBy}
              value={other}
              placeholder="Choose a status"
              onChange={setOther}
              options={STATUS_KEYS.filter((value) => value !== keyOf(status)).map((value) => ({
                value,
                label: statusLabel(statusOf(value)),
              }))}
            />
          )}
        </ChosenField>
      )}

      {isApplying && (
        <>
          <SentDocumentsField application={application} value={sent} onChange={setSent} />
          <ChannelField value={channel} onChange={setChannel} />
        </>
      )}

      <DayField
        label="Day (optional)"
        calendarLabel="Choose the day"
        value={date}
        range={
          next?.stage === 'preparation'
            ? {}
            : { after: dayBefore(application.history, application.history.length) }
        }
        onChange={setDate}
      />
      <CheckedArea
        label="Note (optional)"
        value={note}
        max={MAX_TEXT_CHARS}
        rows={3}
        placeholder="Shown with this step in the history"
        onChange={setNote}
      />
    </FormDialog>
  );
}
