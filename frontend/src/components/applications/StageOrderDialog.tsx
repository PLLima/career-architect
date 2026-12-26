import { useId } from 'react';
import type { Application, Stage } from '../../api/applicationTypes';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import {
  PRESET_KEYS,
  type PresetKey,
  STAGE_ORDERS,
  expectedOrder,
  isPossibleOrder,
  isSameOrder,
} from '../../utils/stageTrack';
import { APPLICATION_DRAFT_KEY } from '../../utils/unsavedForms';
import { choiceCardClass } from '../ui/choiceCard';
import { FormDialog } from '../ui/FormDialog';
import { RestoredDraftNote } from '../ui/RestoredDraftNote';
import { OwnOrderFields } from './OwnOrderFields';
import { StageIcons } from './StageIcons';

const OWN = 'own';
/** What can be chosen. */
type Choice = PresetKey | typeof OWN;
const CHOICES: readonly Choice[] = [...PRESET_KEYS, OWN];
const OWN_ORDER = { label: 'Your own order', example: 'Anything else, arranged by hand' };

interface OrderDraft {
  choice: string;
  own: Stage[];
}

interface StageOrderDialogProps {
  application: Application;
  isSaving: boolean;
  error: string | null;
  /** Saves an order, or none when it is the one the application has by itself. */
  onSave: (stages: Stage[]) => void;
  onClose: () => void;
}

/** Chooses which stages are expected and in which order; the icons say what each choice means. */
export function StageOrderDialog({
  application,
  isSaving,
  error,
  onSave,
  onClose,
}: StageOrderDialogProps) {
  const { history, stage_order: chosen, posting } = application;
  const now = expectedOrder(history, chosen);
  const presetOf = (stages: readonly Stage[]): Choice =>
    PRESET_KEYS.find((key) => isSameOrder(STAGE_ORDERS[key].stages, stages)) ?? OWN;
  const { draft, edit, isChanged, isRestored, forget } = useKeptDraft<OrderDraft>({
    key: APPLICATION_DRAFT_KEY,
    kind: 'stages',
    id: application.id,
    usual: { choice: presetOf(now), own: [...now] },
  });
  // What is kept from before may not be readable any more.
  const own = isPossibleOrder(draft.own) ? draft.own : [...now];
  const choice = CHOICES.find((key) => key === draft.choice) ?? presetOf(now);
  const baseId = useId();

  const card = (key: string, label: string, example: string, stages: readonly Stage[]) => {
    const id = `${baseId}-${key}`;
    return (
      <label
        key={key}
        className={`@container ${choiceCardClass(choice === key)} ${key === OWN ? 'sm:col-span-2' : ''}`}
      >
        <input
          type="radio"
          name={`${baseId}-order`}
          value={key}
          checked={choice === key}
          onChange={() => edit({ choice: key })}
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-example ${id}-stages`}
          className="mt-1.5 shrink-0 accent-accent"
        />
        <span className="min-w-0 space-y-1.5">
          <StageIcons id={`${id}-stages`} stages={stages} />
          <span className="block">
            <span id={`${id}-label`} className="block font-medium text-text-primary">
              {label}
            </span>
            <span id={`${id}-example`} className="block text-[11px] text-text-muted">
              {example}
            </span>
          </span>
        </span>
      </label>
    );
  };

  return (
    <FormDialog
      title="Change the Order"
      description={`${posting.title}, ${posting.company}. What happened already stays where it is.`}
      widthClass="max-w-2xl"
      saveLabel="Save Order"
      isSaving={isSaving}
      error={error}
      isChanged={isChanged}
      onSave={() => {
        const stages = choice === OWN ? own : [...STAGE_ORDERS[choice].stages];
        onSave(isSameOrder(stages, expectedOrder(history)) ? [] : stages);
      }}
      onClose={() => {
        forget();
        onClose();
      }}
    >
      {isRestored && <RestoredDraftNote />}
      <fieldset className="min-w-0">
        <legend className="mb-1.5 cursor-text select-text text-xs font-semibold text-text-primary">
          How do they hire?
        </legend>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {PRESET_KEYS.map((key) => {
            const { label, example, stages } = STAGE_ORDERS[key];
            return card(key, label, example, stages);
          })}
          {card(OWN, OWN_ORDER.label, OWN_ORDER.example, own)}
        </div>
      </fieldset>
      {choice === OWN && (
        <OwnOrderFields stages={own} onChange={(stages) => edit({ own: stages })} />
      )}
    </FormDialog>
  );
}
