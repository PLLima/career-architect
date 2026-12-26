import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import type { StatusStep } from '../../api/applicationTypes';
import { announce } from '../../utils/announce';
import { dayAfter, dayBefore, keyOf, statusOf } from '../../utils/applicationStatus';
import { CheckedArea } from '../ui/CheckedField';
import { DayField } from '../ui/DayField';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { MAX_TEXT_CHARS } from './applicationMeta';
import { StatusField } from './StatusField';

const MAX_STEPS = 100;
/** Without a status, which has to be chosen before the form can be saved. */
const NEW_STEP = { stage: '', state: '', date: '', note: '' } as unknown as StatusStep;
const SMALL_BUTTON_CLASS =
  'inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle px-2 text-xs text-text-muted transition enabled:hover:border-accent/50 enabled:hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45';

interface HistoryFieldsProps {
  steps: StatusStep[];
  onChange: (change: (steps: StatusStep[]) => StatusStep[]) => void;
}

/** Corrects every step of an application: its status, day, note and place. */
export function HistoryFields({ steps, onChange }: HistoryFieldsProps) {
  const addRef = useRef<HTMLButtonElement | null>(null);

  const editStep = (index: number, patch: Partial<StatusStep>) =>
    onChange((now) => now.map((step, at) => (at === index ? { ...step, ...patch } : step)));

  const move = (index: number, by: 1 | -1) => {
    onChange((now) => {
      const next = [...now];
      [next[index], next[index + by]] = [next[index + by], next[index]];
      return next;
    });
    announce(`Step ${index + 1} is now step ${index + by + 1}.`);
  };

  const remove = (index: number) => {
    onChange((now) => now.filter((_, at) => at !== index));
    // The button that was pressed is gone.
    addRef.current?.focus();
    announce(`Step ${index + 1} removed.`);
  };

  return (
    <>
      <p className="cursor-text select-text text-[11px] leading-relaxed text-text-muted">
        For corrections: when something new happens, use Update Status. The oldest step comes first,
        and the last one is where the application stands.
      </p>
      <ol className="space-y-2.5">
        {steps.map((step, index) => (
          // The position is what a step without an ID has.
          <li key={index}>
            <div
              role="group"
              aria-label={`Step ${index + 1}`}
              className="space-y-3 rounded-xl border border-border-subtle bg-surface-panel p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="cursor-text select-text text-xs font-semibold text-text-primary">
                  Step {index + 1}
                  {index === steps.length - 1 && (
                    <span className="font-normal text-text-muted"> (where it stands)</span>
                  )}
                </span>
                <span className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    aria-label={`Move step ${index + 1} up`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                    className={SMALL_BUTTON_CLASS}
                  >
                    <ArrowUp aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move step ${index + 1} down`}
                    disabled={index === steps.length - 1}
                    onClick={() => move(index, 1)}
                    className={SMALL_BUTTON_CLASS}
                  >
                    <ArrowDown aria-hidden="true" className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove step ${index + 1}`}
                    disabled={steps.length === 1}
                    onClick={() => remove(index)}
                    className={SMALL_BUTTON_CLASS}
                  >
                    <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                    Remove
                  </button>
                </span>
              </div>
              <div className="grid items-start gap-3 sm:grid-cols-2">
                <StatusField
                  label="Status"
                  value={keyOf(step)}
                  before={steps.slice(0, index)}
                  onChange={(next) => editStep(index, statusOf(next))}
                />
                <DayField
                  label="Day (optional)"
                  calendarLabel={`Choose the day of step ${index + 1}`}
                  value={step.date}
                  // The preparation is not compared: its day is when the app heard of the job.
                  range={
                    step.stage === 'preparation'
                      ? {}
                      : { after: dayBefore(steps, index), before: dayAfter(steps, index) }
                  }
                  onChange={(date) => editStep(index, { date })}
                />
              </div>
              <CheckedArea
                label="Note (optional)"
                value={step.note}
                max={MAX_TEXT_CHARS}
                rows={2}
                onChange={(note) => editStep(index, { note })}
              />
            </div>
          </li>
        ))}
      </ol>
      <button
        ref={addRef}
        type="button"
        disabled={steps.length >= MAX_STEPS}
        onClick={() => onChange((now) => [...now, NEW_STEP])}
        className={secondaryButtonClass}
      >
        <Plus aria-hidden="true" className="h-3.5 w-3.5" />
        Add Step
      </button>
    </>
  );
}
