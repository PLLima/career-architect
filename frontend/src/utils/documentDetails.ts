import type { DocumentType, GenerateRequest, LanguageCode, StrategyType } from '../api/types';
import type { StudioFormState } from './formValidation';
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
}

export const targetOf = ({ role, company, country }: GenerateRequest): DocumentTarget => ({
  role: role ?? '',
  company,
  country,
});

/** A target kept on this computer, or `null` when it cannot be read. */
export function readTarget(stored: unknown): DocumentTarget | null {
  if (!isRecord(stored)) {
    return null;
  }
  const { role, company, country } = stored;
  return typeof role === 'string' && typeof company === 'string' && typeof country === 'string'
    ? { role, company, country }
    : null;
}

interface DocumentDetails extends DocumentTarget {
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
