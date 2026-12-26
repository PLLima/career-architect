import type { FinishedWork, GenerateRequest, LanguageCode } from '../api/types';
import { isRecord } from './storedRecord';
import {
  type CategoryWorkspace,
  type DocumentSlotState,
  type WorkspaceSlotKey,
  getSlotDocumentType,
  getSlotLanguage,
} from './workspaceState';

/**
 * What a run was asked to write, kept so that it can go on after it was stopped, failed or
 * lost its app, without paying again for what is already written.
 */
export interface StudioRun {
  /** The settings it was started with: other ones ask for other documents. */
  key: string;
  slots: WorkspaceSlotKey[];
  request: GenerateRequest;
  /** The application its documents are for, or "" while none is known. */
  applicationId: string;
  /** It ended by itself, with every document written. */
  isComplete: boolean;
}

/** Tells two runs apart by what they write; any model can go on with a run. */
export function runKey(request: GenerateRequest): string {
  return JSON.stringify({ ...request, provider: undefined, gemini_tier: undefined });
}

export const hasLatex = (doc: Pick<DocumentSlotState, 'latexCode'>): boolean =>
  doc.latexCode.trim() !== '';

export const hasText = (doc: Pick<DocumentSlotState, 'latexCode' | 'blueprint'>): boolean =>
  hasLatex(doc) || doc.blueprint.trim() !== '';

/** Only an application has its company researched, by a model that may cost money. */
const researchOf = ({ run, strategyResolution }: CategoryWorkspace) =>
  run?.request.languages ? null : strategyResolution;

/** The documents without a PDF that a run ended early can go on with, if it left anything. */
export function documentsLeft(workspace: CategoryWorkspace): WorkspaceSlotKey[] {
  const { run, docs } = workspace;
  if (!run || run.isComplete) {
    return [];
  }
  const left = run.slots.filter((slot) => docs[slot].compileResult === null);
  const leftSomething =
    left.length < run.slots.length ||
    left.some((slot) => hasText(docs[slot])) ||
    researchOf(workspace) !== null;
  return leftSomething ? left : [];
}

export const isPublished = (doc: DocumentSlotState): boolean =>
  doc.savedArtifactId !== null &&
  doc.savedArtifactId === doc.compileResult?.artifact_id &&
  doc.savedBlueprint === doc.blueprint &&
  doc.latexCode === doc.compileResult.sanitized_latex;

/** Whether everything that the settings of `key` ask for was written and published. */
export const isRunPublished = ({ run, docs }: CategoryWorkspace, key: string): boolean =>
  run !== null && run.key === key && run.slots.every((slot) => isPublished(docs[slot]));

/** What the service must not write again, or `undefined` when that is nothing. */
export function finishedWork(workspace: CategoryWorkspace): FinishedWork | undefined {
  const research = researchOf(workspace);
  const fallback: LanguageCode = research?.resolved_language ?? 'en';
  const documents = (workspace.run?.slots ?? [])
    .filter((slot) => hasText(workspace.docs[slot]))
    .map((slot) => {
      const doc = workspace.docs[slot];
      return {
        document_type: getSlotDocumentType(slot),
        language: getSlotLanguage(slot, fallback),
        blueprint: doc.blueprint,
        entry_ids: doc.entryIds,
        is_written: hasLatex(doc),
      };
    });
  return documents.length > 0 || research
    ? { strategy_resolution: research, documents }
    : undefined;
}

/** A run kept on this computer, or `null` when it cannot be read. */
export function readRun(
  stored: unknown,
  known: readonly WorkspaceSlotKey[],
): StudioRun | null {
  if (!isRecord(stored) || !isRecord(stored.request) || !Array.isArray(stored.slots)) {
    return null;
  }
  const { key, slots, request, applicationId, isComplete } = stored;
  const kept = known.filter((slot) => slots.includes(slot));
  return typeof key === 'string' && kept.length > 0
    ? {
        key,
        slots: kept,
        request: request as unknown as GenerateRequest,
        applicationId: typeof applicationId === 'string' ? applicationId : '',
        isComplete: isComplete === true,
      }
    : null;
}
