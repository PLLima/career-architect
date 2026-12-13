import type { LanguageCode } from '../api/types';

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
  role: string;
  company: string;
  country: string;
  eventName: string;
  eventUrls: string;
  jobDescription: string;
}

export function isNetworkingMode(form: StudioFormState): boolean {
  return (
    form.workflowMode === 'application' &&
    form.includeResume &&
    form.networkingHandout
  );
}

export function isContextOptional(form: StudioFormState): boolean {
  return isNetworkingMode(form) && !form.includeCoverLetter;
}

export function parseEventUrls(raw: string): string[] {
  const unique: string[] = [];
  for (const part of raw.split(/[\r\n,]+/)) {
    const trimmed = part.trim();
    if (trimmed && !unique.includes(trimmed)) {
      unique.push(trimmed);
      if (unique.length >= 5) {
        break;
      }
    }
  }
  return unique;
}

/**
 * Return the list of required fields missing before generation or Stage 1
 * blueprint drafting can start. Baseline CVs require at least one language;
 * Networking Handouts require Company + Event Location/Country (Job Title,
 * Event Name, URLs, and brochure/notes are optional because open roles are
 * inferred from the web or supplied links/files).
 */
export function getMissingRequiredFields(form: StudioFormState): string[] {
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
  if (!form.country.trim()) {
    missing.push(networking ? 'Event Location / Country' : 'Country');
  }
  if (!isContextOptional(form) && !form.jobDescription.trim()) {
    missing.push('Job Description & Context');
  }
  return missing;
}
