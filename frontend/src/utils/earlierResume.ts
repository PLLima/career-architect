import type { EarlierResume } from '../api/types';
import type { StudioFormState } from './formValidation';

/** Only this resume can be made again with the same entries: a Master CV holds them all. */
export const canKeepEntries = (form: StudioFormState): boolean =>
  form.workflowMode === 'baseline' && form.baselineStrategy === 'generalist_online_resume';

/** Whether entries were added to, or deleted from, the Career Database since the resume. */
export const entriesChanged = (earlier: EarlierResume): boolean =>
  earlier.added.length > 0 || earlier.removed.length > 0;

/**
 * Whether the next resume keeps the entries of the last one: as chosen in the form, and
 * otherwise only while no entry came or went, so that a corrected text changes nothing else.
 */
export const keepsEntries = (form: StudioFormState, earlier: EarlierResume | null): boolean =>
  canKeepEntries(form) && earlier !== null && (form.keepEntries ?? !entriesChanged(earlier));
