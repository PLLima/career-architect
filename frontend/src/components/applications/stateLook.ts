import {
  Ban,
  CircleCheck,
  CircleHelp,
  CircleX,
  Hourglass,
  ListOrdered,
  type LucideIcon,
  MailQuestion,
  PencilLine,
  Undo2,
} from 'lucide-react';
import type { State, StatusStep } from '../../api/applicationTypes';
import { situationOf } from '../../utils/applicationStatus';

/** The same icon wherever a state is shown, so that color is never the only sign. */
const STATE_ICONS: Record<State, LucideIcon> = {
  to_do: PencilLine,
  waiting: Hourglass,
  waitlisted: ListOrdered,
  accepted: CircleCheck,
  rejected: CircleX,
  declined: Undo2,
  withdrawn: Undo2,
  canceled: Ban,
  no_answer: MailQuestion,
};

/** Text, border and background of a state. */
export function stateTone({ state }: Pick<StatusStep, 'state'>): string {
  if (state === 'accepted') {
    return 'border-emerald-500/40 bg-emerald-500/10 text-success';
  }
  if (state === 'rejected') {
    return 'border-red-500/35 bg-red-500/10 text-danger';
  }
  return {
    mine: 'border-amber-500/40 bg-amber-500/10 text-warning',
    theirs: 'border-sky-500/40 bg-sky-500/10 text-info',
    closed: 'border-border-subtle bg-surface-elevated text-text-secondary',
  }[situationOf({ state })];
}

export const stateIcon = ({ state }: Pick<StatusStep, 'state'>): LucideIcon =>
  STATE_ICONS[state] ?? CircleHelp;
