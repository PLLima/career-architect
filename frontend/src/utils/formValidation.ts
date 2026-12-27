import type { LanguageCode, StartingResume } from '../api/types';
import { findCountry } from './countries';

export type WorkflowMode = 'application' | 'baseline';
export type BaselineStrategyType = 'generalist_online_resume' | 'master_cv';

export const ALL_BASELINE_LANGUAGES: readonly LanguageCode[] = [
  'en',
  'fr',
  'pt-br',
];

export interface StudioFormState {
  workflowMode: WorkflowMode;
  includeResume: boolean;
  includeCoverLetter: boolean;
  networkingHandout: boolean;
  baselineStrategy: BaselineStrategyType;
  baselineLanguages: LanguageCode[];
  /** Keep the entries of the last resume saved; not chosen yet when absent. */
  keepEntries?: boolean;
  /** The earlier resume whose entries the next one shows; AI chooses them when absent. */
  startFrom?: StartingResume;
  role: string;
  company: string;
  country: string;
  eventName: string;
  jobDescription: string;
  /** The application that filled in the position, as long as it is still that position. */
  application?: FormApplication;
}

type Position = Pick<StudioFormState, 'role' | 'company' | 'country' | 'eventName'>;

/** An application, with its position as it was written into the form. */
export interface FormApplication extends Position {
  id: string;
}

const POSITION_FIELDS = ['role', 'company', 'country', 'eventName'] as const;

export const isSamePosition = (one: Position, other: Position): boolean =>
  POSITION_FIELDS.every((field) => one[field].trim() === other[field].trim());

/** The application the form still describes, or "". */
export const applicationIdOf = (form: StudioFormState): string =>
  form.application && isSamePosition(form, form.application) ? form.application.id : '';

export function isNetworkingMode(form: StudioFormState): boolean {
  return form.workflowMode === 'application' && form.networkingHandout;
}

export function isContextOptional(form: StudioFormState): boolean {
  return isNetworkingMode(form);
}

const EMBEDDED_URL_RE = /(?:https?:\/\/|www\.)[^\s<>'"()]+/gi;
const TRAILING_URL_PUNCT_RE = /[.,;:!?)>\]}"']+$/;

/**
 * Extract explicit `http://`, `https://`, and `www.` URLs pasted anywhere inside
 * the unified networking context/notes box without matching tech tokens or
 * filenames such as `Node.js` or `brochure.pdf`.
 */
export function extractUrlsFromText(raw: string): string[] {
  if (!raw.trim()) {
    return [];
  }
  const unique: string[] = [];
  for (const match of raw.matchAll(EMBEDDED_URL_RE)) {
    const stripped = match[0].replace(TRAILING_URL_PUNCT_RE, '');
    if (!stripped) {
      continue;
    }
    const normalized = /^https?:\/\//i.test(stripped)
      ? stripped
      : `https://${stripped}`;
    if (!unique.includes(normalized)) {
      unique.push(normalized);
      if (unique.length >= 5) {
        break;
      }
    }
  }
  return unique;
}

/** What the country is called: of the position, or of the event. */
export const getCountryLabel = (form: StudioFormState): string =>
  isNetworkingMode(form) ? 'Event Country' : 'Country';

/**
 * Return the list of required fields missing before generation can start.
 * Baseline CVs require at least one language; Networking Handouts are
 * resume-only and strictly require Company + Event Country
 * (Event/Occasion, Target Role Focus, and the unified Context/Links/Notes box
 * are all optional). Attached files count as job context.
 */
export function getMissingRequiredFields(
  form: StudioFormState,
  options: { contextAttached?: boolean } = {},
): string[] {
  if (form.workflowMode === 'baseline') {
    return form.baselineLanguages.length === 0 ? ['Target Languages'] : [];
  }

  const networking = isNetworkingMode(form);
  const missing: string[] = [];
  if (!networking && !form.role.trim()) {
    missing.push('Job Title');
  }
  if (!form.company.trim()) {
    missing.push('Company');
  }
  if (!findCountry(form.country)) {
    missing.push(getCountryLabel(form));
  }
  if (!isContextOptional(form) && !form.jobDescription.trim() && !options.contextAttached) {
    missing.push('Job Description & Context');
  }
  return missing;
}
