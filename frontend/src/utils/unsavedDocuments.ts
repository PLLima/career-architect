import type { LanguageCode, StrategyResolution } from '../api/types';
import { ALL_BASELINE_LANGUAGES, type StudioFormState } from './formValidation';
import { isRecord, loadStoredObject } from './storedRecord';
import { INITIAL_FORM } from './studioRequests';
import { type StudioRun, documentsLeft, hasText, readRun } from './studioRun';
import {
  type CategoryWorkspace,
  type DocumentSlotState,
  type WorkspaceCategory,
  type WorkspaceSlotKey,
  createEmptyDocSlot,
  createInitialWorkspaces,
} from './workspaceState';

/**
 * Documents a model wrote and nobody has published yet, kept on this computer:
 * writing them again takes minutes and may cost money.
 */
export const UNSAVED_DOCUMENTS_KEY = 'career-architect:unsaved-documents:v1';

type KeptDocument = Pick<
  DocumentSlotState,
  'blueprint' | 'latexCode' | 'entryIds' | 'strategyResolution'
>;

interface KeptWorkspace {
  docs: Partial<Record<WorkspaceSlotKey, KeptDocument>>;
  run: StudioRun | null;
  resolvedRole: string;
  strategyResolution: StrategyResolution | null;
}

export interface UnsavedDocuments {
  /** The settings the documents were written for. */
  form: StudioFormState;
  workspaces: Partial<Record<WorkspaceCategory, KeptWorkspace>>;
}

const isPublished = (doc: DocumentSlotState): boolean =>
  doc.savedArtifactId !== null &&
  doc.savedArtifactId === doc.compileResult?.artifact_id &&
  doc.latexCode === doc.compileResult.sanitized_latex;

const entriesOf = <K extends string, V>(record: Partial<Record<K, V>>) =>
  Object.entries(record) as [K, V][];

/** What would be lost if the app ended now, or `null`. */
export function collectUnsavedDocuments(
  form: StudioFormState,
  workspaces: Record<WorkspaceCategory, CategoryWorkspace>,
): UnsavedDocuments | null {
  const kept: UnsavedDocuments['workspaces'] = {};
  for (const [category, workspace] of entriesOf(workspaces)) {
    const { resolvedRole, run, strategyResolution: research } = workspace;
    // A run that can go on needs its finished documents too, published or not.
    const canGoOn = documentsLeft(workspace).length > 0;
    const docs: KeptWorkspace['docs'] = {};
    for (const [slot, doc] of entriesOf(workspace.docs)) {
      if (hasText(doc) && (!isPublished(doc) || (canGoOn && run?.slots.includes(slot)))) {
        const { blueprint, latexCode, entryIds, strategyResolution } = doc;
        docs[slot] = { blueprint, latexCode, entryIds, strategyResolution };
      }
    }
    if (canGoOn || Object.keys(docs).length > 0) {
      kept[category] = { docs, run, resolvedRole, strategyResolution: research };
    }
  }
  return Object.keys(kept).length > 0 ? { form, workspaces: kept } : null;
}

/** The kept settings, with the usual value for anything missing or of another type. */
function readForm(stored: unknown): StudioFormState {
  const values = isRecord(stored) ? stored : {};
  const form = Object.fromEntries(
    Object.entries(INITIAL_FORM).map(([key, usual]) => [
      key,
      typeof values[key] === typeof usual ? values[key] : usual,
    ]),
  ) as unknown as StudioFormState;
  const languages: readonly LanguageCode[] = Array.isArray(form.baselineLanguages)
    ? ALL_BASELINE_LANGUAGES.filter((language) => form.baselineLanguages.includes(language))
    : ALL_BASELINE_LANGUAGES;
  return { ...form, baselineLanguages: [...languages] };
}

const readResolution = (stored: unknown): StrategyResolution | null =>
  isRecord(stored) ? (stored as unknown as StrategyResolution) : null;

export interface RestoredStudio {
  form: StudioFormState;
  workspaces: Record<WorkspaceCategory, CategoryWorkspace>;
  /** How many documents came back. */
  count: number;
}

/** The Studio as it starts: empty, or with the documents that were not published. */
export function restoreStudio(): RestoredStudio {
  const stored = loadStoredObject(UNSAVED_DOCUMENTS_KEY);
  const kept = isRecord(stored.workspaces) ? stored.workspaces : {};
  const workspaces = createInitialWorkspaces();
  let count = 0;
  for (const [category, workspace] of entriesOf(workspaces)) {
    const keptWorkspace = kept[category];
    if (!isRecord(keptWorkspace) || !isRecord(keptWorkspace.docs)) {
      continue;
    }
    const restored: WorkspaceSlotKey[] = [];
    for (const slot of Object.keys(workspace.docs) as WorkspaceSlotKey[]) {
      const doc = keptWorkspace.docs[slot];
      if (
        isRecord(doc) &&
        typeof doc.blueprint === 'string' &&
        typeof doc.latexCode === 'string' &&
        hasText({ blueprint: doc.blueprint, latexCode: doc.latexCode })
      ) {
        workspace.docs[slot] = {
          ...createEmptyDocSlot(),
          status: doc.latexCode.trim() ? 'ready' : 'idle',
          blueprint: doc.blueprint,
          latexCode: doc.latexCode,
          entryIds: Array.isArray(doc.entryIds)
            ? doc.entryIds.filter((id) => typeof id === 'string')
            : [],
          strategyResolution: readResolution(doc.strategyResolution),
        };
        restored.push(slot);
      }
    }
    workspace.run = readRun(
      keptWorkspace.run,
      Object.keys(workspace.docs) as WorkspaceSlotKey[],
    );
    if (restored.length > 0) {
      count += restored.length;
      workspace.activeSlot = restored[0];
      workspace.activeTab = workspace.docs[restored[0]].latexCode.trim() ? 'latex' : 'blueprint';
    }
    if (typeof keptWorkspace.resolvedRole === 'string') {
      workspace.resolvedRole = keptWorkspace.resolvedRole;
    }
    workspace.strategyResolution = readResolution(keptWorkspace.strategyResolution);
  }
  return { form: isRecord(stored.form) ? readForm(stored.form) : INITIAL_FORM, workspaces, count };
}
