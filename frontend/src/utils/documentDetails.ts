import type {
  ApplicationContext,
  DocumentType,
  GenerateRequest,
  LanguageCode,
  StrategyType,
} from '../api/types';
import { splitClarifications } from './clarification';
import { type StudioFormState, applicationIdOf, isSamePosition } from './formValidation';
import { isRecord } from './storedRecord';
import {
  type CategoryWorkspace,
  type DocumentSlotState,
  type WorkspaceSlotKey,
  getSlotDocumentType,
  getSlotLanguage,
  isBaselineSlot,
} from './workspaceState';

/** The position or event a document was written for. */
export interface DocumentTarget {
  /** Empty when the assistant chose the role. */
  role: string;
  company: string;
  country: string;
  eventName: string;
  /** What the model read about it, with the answers given before writing. */
  jobDescription: string;
  /** The application it belongs to, or "" while none is known. */
  applicationId: string;
}

export const targetOf = (
  { role, company, country, event_name, job_description }: GenerateRequest,
  applicationId = '',
): DocumentTarget => ({
  role: role ?? '',
  company,
  country,
  eventName: event_name ?? '',
  // Missing in a run that an earlier version kept.
  jobDescription: job_description ?? '',
  applicationId,
});

/** A target kept on this computer, or `null` when it cannot be read. */
export function readTarget(stored: unknown): DocumentTarget | null {
  if (!isRecord(stored)) {
    return null;
  }
  const { role, company, country, eventName, jobDescription, applicationId } = stored;
  return typeof role === 'string' && typeof company === 'string' && typeof country === 'string'
    ? {
        role,
        company,
        country,
        // An earlier version did not keep these.
        eventName: typeof eventName === 'string' ? eventName : '',
        jobDescription: typeof jobDescription === 'string' ? jobDescription : '',
        applicationId: typeof applicationId === 'string' ? applicationId : '',
      }
    : null;
}

type Documents = Record<WorkspaceSlotKey, DocumentSlotState>;

/**
 * The documents once the one in `slot` was saved for an application: the others that were
 * written for the same position belong to it too, also when its name is corrected before they
 * are saved. One that is known to belong to another application stays there.
 */
export function withApplication(
  docs: Documents,
  slot: WorkspaceSlotKey,
  applicationId: string,
): Documents {
  const { target } = docs[slot];
  if (!target) {
    return docs;
  }
  const belongs = (other: DocumentTarget) =>
    isSamePosition(other, target) && ['', target.applicationId].includes(other.applicationId);
  const known = Object.entries(docs).map(([key, doc]) => [
    key,
    doc.target && belongs(doc.target)
      ? { ...doc, target: { ...doc.target, applicationId } }
      : doc,
  ]);
  return Object.fromEntries(known) as Documents;
}

interface DocumentDetails extends Pick<DocumentTarget, 'role' | 'company' | 'country'> {
  document_type: DocumentType;
  language: LanguageCode;
  strategy: StrategyType;
}

/**
 * What a document is named, compiled and stored as. It is the position it was written for,
 * because by then the form may describe the next one, or nothing.
 */
export function documentDetails(
  slot: WorkspaceSlotKey,
  doc: DocumentSlotState,
  workspace: CategoryWorkspace,
  form: StudioFormState,
): DocumentDetails {
  const { resolvedRole } = workspace;
  const resolution = doc.strategyResolution ?? workspace.strategyResolution;
  const about = {
    document_type: getSlotDocumentType(slot),
    language: getSlotLanguage(slot, resolution?.resolved_language ?? 'en'),
  };
  if (isBaselineSlot(slot)) {
    return {
      ...about,
      strategy: form.baselineStrategy,
      role: resolvedRole,
      company: 'none',
      country: 'none',
    };
  }
  const { role, company, country } = doc.target ?? form;
  return {
    ...about,
    strategy:
      resolution?.strategy ?? (form.networkingHandout ? 'networking_resume' : 'targeted_resume'),
    role: role.trim() || resolvedRole,
    company: company.trim() || 'unknown-company',
    country: country.trim() || 'unknown-country',
  };
}

/** What is known about the position of a document, for its application; a CV has none. */
export function applicationContext(
  slot: WorkspaceSlotKey,
  doc: DocumentSlotState,
  workspace: CategoryWorkspace,
  form: StudioFormState,
): { application?: ApplicationContext } {
  if (isBaselineSlot(slot)) {
    return {};
  }
  const { eventName, jobDescription, applicationId } = doc.target ?? {
    ...form,
    eventName: form.networkingHandout ? form.eventName : '',
    applicationId: applicationIdOf(form),
  };
  const { description, answers } = splitClarifications(jobDescription);
  const research = doc.strategyResolution ?? workspace.strategyResolution;
  return {
    application: {
      application_id: applicationId,
      description,
      event_name: eventName,
      company_research: [research?.company_summary, research?.engineering_focus]
        .map((text) => text?.trim())
        .filter(Boolean)
        .join('\n\n'),
      answers,
    },
  };
}
