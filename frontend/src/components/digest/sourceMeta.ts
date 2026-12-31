import { CircleHelp, type LucideIcon } from 'lucide-react';
import {
  type DigestSource,
  type LeftOutReason,
  OWN_SECTOR,
  type SourceStatus,
} from '../../api/digestTypes';
import { listOf } from '../../utils/listOf';
import { longDay } from '../../utils/localTime';
import { countOfJobs } from '../../utils/pastedLinks';
import { VERDICT_LOOKS } from '../ui/verdictLooks';
import { someOf } from './digestMeta';

/** Said where the service gives no sentence of its own. */
const STATUS_TEXTS: Record<SourceStatus, string> = {
  read: 'Read.',
  partly: 'Only a part of this list could be read.',
  refused: 'This site did not let the app read its list.',
  failed: 'This list could not be read.',
  gone: 'This list is no longer there.',
  never: 'Not read yet.',
};

export const STATUS_LOOKS: Record<SourceStatus, { icon: LucideIcon; tone: string }> = {
  read: VERDICT_LOOKS.met,
  partly: VERDICT_LOOKS.partly,
  refused: VERDICT_LOOKS.missing,
  failed: VERDICT_LOOKS.missing,
  gone: VERDICT_LOOKS.missing,
  never: { icon: CircleHelp, tone: 'text-text-muted' },
};

export const WHY_LEFT_OUT: Record<LeftOutReason, string> = {
  level: 'Another kind of job',
  field: 'Another field of work',
  word: 'One of your words that never fit',
  country: 'Another country',
  company: 'A company that you do not want to see',
  region: 'Another region',
  workplace: 'Another workplace',
  age: 'Posted too long ago',
  contract: 'Another contract',
  hours: 'Other working hours',
  pay: 'It pays less',
  start: 'Another start',
  duration: 'It lasts longer or shorter',
  experience: 'It asks for more experience',
  language: 'It asks for a language that you do not have',
  permit: 'It does not help with a permit',
};

/** "none fit", "1 fits" or "3 fit". */
const countOfFitting = (count: number): string =>
  count === 1 ? '1 fits' : `${count === 0 ? 'none' : count.toLocaleString('en-US')} fit`;

/** What the last look found in a list, or why it found nothing. */
export function describeSource(source: DigestSource): string {
  const { status, message, read_at: readAt, read, total, fitting, is_newest: isNewest } = source;
  const why = message || STATUS_TEXTS[status];
  if (!readAt || !['read', 'partly'].includes(status)) {
    return why;
  }
  const part = `${isNewest ? 'the newest ' : ''}${read.toLocaleString('en-US')}`;
  const count = total > read ? `${part} of ${countOfJobs(total)}` : countOfJobs(read);
  const found = `Read on ${longDay(readAt)}: ${count}, ${countOfFitting(fitting)}.`;
  return status === 'read' && !message ? found : `${why} ${found}`;
}

/** Where a list had jobs, or "" when nobody knows yet. */
export function describeCountries({
  countries,
  is_everywhere: isEverywhere,
}: Pick<DigestSource, 'countries' | 'is_everywhere'>): string {
  if (!isEverywhere) {
    return someOf(countries);
  }
  return countries.length > 0 ? listOf([...countries.slice(0, 3), 'more countries']) : 'Many countries';
}

/** Whether a list could not be read, or not to its end. */
export const hasProblem = ({ status }: DigestSource): boolean =>
  status !== 'read' && status !== 'never';

/** The parts of the lists, each a tile above them. "" are all of them. */
export type SourcePart = '' | 'wanted' | 'problem' | 'own' | 'off';
export const SOURCE_PARTS: Record<SourcePart, string> = {
  '': 'All lists',
  wanted: 'Fit what you look for',
  problem: 'With a problem',
  own: 'Added by you',
  off: 'Not in use',
};

/** Whether a list belongs to one part of them. */
export function isInSourcePart(source: DigestSource, part: string): boolean {
  switch (part as SourcePart) {
    case 'wanted':
      return source.is_wanted;
    case 'problem':
      return source.is_on && hasProblem(source);
    case 'own':
      return source.sector === OWN_SECTOR;
    case 'off':
      return !source.is_on;
    default:
      return true;
  }
}
