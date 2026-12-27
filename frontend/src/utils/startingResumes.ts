import type { ResumeOutcome, StartingResume } from '../api/types';
import type { StudioFormState } from './formValidation';
import { isRecord } from './storedRecord';

/** What became of an earlier resume, in the words of the applications. */
export const OUTCOME_LABELS: Record<ResumeOutcome, string> = {
  offer: 'Led to an offer',
  interview: 'Led to an interview',
  assessment: 'Led to a test',
  waiting_list: 'Led to a waiting list',
  rejected: 'Rejected after document review',
  no_answer: 'No answer',
  waiting: 'Still waiting',
  withdrawn: 'Withdrawn after applying',
  canceled: 'Position canceled',
  not_sent: 'Not sent',
  unknown: 'Result not recorded',
};

/** Only a resume for a position can start from an earlier one: a handout answers an event. */
export const canStartFrom = (form: StudioFormState): boolean =>
  form.workflowMode === 'application' && form.includeResume && !form.networkingHandout;

/** The resume that the next one starts from, or nothing when AI chooses the entries. */
export const startsFrom = (form: StudioFormState): StartingResume | undefined =>
  canStartFrom(form) ? form.startFrom : undefined;

/** A chosen resume as it was kept, or nothing when it cannot be read. */
export function readStartingResume(stored: unknown): StartingResume | undefined {
  const { id, role, company, language, saved_at, outcome, removed } = isRecord(stored)
    ? stored
    : {};
  const areTexts = [role, company, language, saved_at].every((text) => typeof text === 'string');
  return areTexts &&
    typeof id === 'string' &&
    /^[\w-]{1,64}$/.test(id) &&
    typeof outcome === 'string' &&
    Object.hasOwn(OUTCOME_LABELS, outcome) &&
    typeof removed === 'number'
    ? ({ id, role, company, language, saved_at, outcome, removed } as StartingResume)
    : undefined;
}
