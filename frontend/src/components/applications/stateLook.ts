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
import { type Situation, situationOf } from '../../utils/applicationStatus';
import type { Tone } from '../ui/tones';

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

/** Whose turn it is, as a color. */
export const SITUATION_TONES: Record<Situation, Tone> = {
  mine: 'yours',
  theirs: 'theirs',
  closed: 'neutral',
};

/** What the color of a state says. */
export function stateTone({ state }: Pick<StatusStep, 'state'>): Tone {
  if (state === 'accepted') {
    return 'good';
  }
  return state === 'rejected' ? 'bad' : SITUATION_TONES[situationOf({ state })];
}

export const stateIcon = ({ state }: Pick<StatusStep, 'state'>): LucideIcon =>
  STATE_ICONS[state] ?? CircleHelp;
