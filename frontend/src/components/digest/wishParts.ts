import type { HiddenReason } from '../../api/digestTypes';

/** The parts of the form of what a person looks for, which a button elsewhere can lead to. */
export type WishPart =
  | 'fields'
  | 'levels'
  | 'words'
  | 'places'
  | 'workplace'
  | 'posted'
  | 'contract'
  | 'hours'
  | 'pay'
  | 'start'
  | 'duration'
  | 'experience'
  | 'language'
  | 'permit'
  | 'company';

/** The part where somebody can change why a job is hidden. */
export const partOfReason = (why: HiddenReason): WishPart =>
  why === 'region' ? 'places' : why === 'age' ? 'posted' : why;

/** Those that are seldom needed, and stay behind a button. */
export const isDetail = (part: WishPart): boolean =>
  !['fields', 'levels', 'words', 'places', 'workplace', 'posted'].includes(part);
