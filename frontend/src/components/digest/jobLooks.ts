/** The icons and colors of a found job. */
import {
  Archive,
  Bookmark,
  Building2,
  ClipboardCheck,
  EyeOff,
  House,
  type LucideIcon,
  Sparkles,
  Split,
} from 'lucide-react';
import type { MatchLevel } from '../../api/applicationTypes';
import type { FoundJob, Workplace } from '../../api/digestTypes';
import type { Tone } from '../ui/tones';
import { type JobPart, PART_TONES, isInPart } from './digestMeta';

/** The states that a job can be in, the one that counts most first. */
const STATES: { part: JobPart; label: string; icon: LucideIcon }[] = [
  { part: 'dismissed', label: 'Not for me', icon: EyeOff },
  { part: 'closed', label: 'Closed', icon: Archive },
  { part: 'applications', label: 'In Applications', icon: ClipboardCheck },
  { part: 'saved', label: 'Saved', icon: Bookmark },
  { part: 'new', label: 'New', icon: Sparkles },
];

export const FIT_TONES: Record<MatchLevel, Tone> = {
  strong: 'good',
  good: 'good',
  partial: 'neutral',
  weak: 'neutral',
};

export const WORKPLACE_ICONS: Record<Workplace, LucideIcon> = {
  on_site: Building2,
  hybrid: Split,
  remote: House,
};

export const statesOf = (job: FoundJob) => STATES.filter(({ part }) => isInPart(job, part));

/** The color of the edge of a job: that of its first state, or else of its fit. */
export function toneOf(job: FoundJob): Tone | undefined {
  const [first] = statesOf(job);
  return first ? PART_TONES[first.part] : FIT_TONES[job.fit.level];
}
