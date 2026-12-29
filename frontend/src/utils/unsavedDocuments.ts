import type { LanguageCode, StrategyResolution } from '../api/types';
import { readTarget, targetOf } from './documentDetails';
import {
  ALL_BASELINE_LANGUAGES,
  type FormApplication,
  type StudioFormState,
} from './formValidation';
import { isRecord, loadStoredObject } from './storedRecord';
import { readStartingResume } from './startingResumes';
import { INITIAL_FORM } from './studioRequests';
import { type StudioRun, documentsLeft, hasText, isPublished, readRun } from './studioRun';
import {
  type CategoryWorkspace,
  type DocumentSlotState,
  type WorkspaceCategory,
  type WorkspaceSlotKey,
  createEmptyDocSlot,
  createInitialWorkspaces,
} from './workspaceState';
import { UNSAVED_DOCUMENTS_KEY } from './workKeys';

/**
 * The unfinished work of the Studio, kept on this computer: documents a model wrote and
 * nobody has published yet, which take minutes and may cost money to write again, and the
 * details of a position that somebody typed.
 */
export { UNSAVED_DOCUMENTS_KEY };

type KeptDocument = Pick<
  DocumentSlotState,
  'blueprint' | 'latexCode' | 'entryIds' | 'strategyResolution' | 'target'
>;

interface KeptWorkspace {
  docs: Partial<Record<WorkspaceSlotKey, KeptDocument>>;
  run: StudioRun | null;
  resolvedRole: string;
  strategyResolution: StrategyResolution | null;
}

export interface UnsavedDocuments {
  /** The settings the documents were written for, or are still to be. */
  form: StudioFormState;
  workspaces: Partial<Record<WorkspaceCategory, KeptWorkspace>>;
}

const NO_DETAILS = {
  role: '',
  company: '',
  country: '',
  eventName: '',
  jobDescription: '',
} satisfies Partial<StudioFormState>;

/** What somebody types about a position or an event, and what its resume starts from. */
export type JobDetails = Record<keyof typeof NO_DETAILS, string> &
  Pick<StudioFormState, 'startFrom'>;

export const jobDetailsOf = ({
  role,
  company,
  country,
  eventName,
  jobDescription,
  startFrom,
}: StudioFormState): JobDetails => ({
  role,
  company,
  country,
  eventName,
  jobDescription,
  startFrom,
});

/** Whether somebody described a position or an event, or chose what its resume starts from. */
export const hasJobDetails = (form: StudioFormState): boolean => {
  const { startFrom, ...texts } = jobDetailsOf(form);
  return startFrom !== undefined || Object.values(texts).some((text) => text.trim() !== '');
};

export const withoutJobDetails = (form: StudioFormState): StudioFormState => ({
  ...form,
  ...NO_DETAILS,
  startFrom: undefined,
});

const entriesOf = <K extends string, V>(record: Partial<Record<K, V>>) =>
  Object.entries(record) as [K, V][];

/**
 * What would be lost if the app ended now, or `null`. The details of a position are not once
 * its documents are published (`isJobFinished`).
 */
export function collectUnsavedDocuments(
  form: StudioFormState,
  workspaces: Record<WorkspaceCategory, CategoryWorkspace>,
  isJobFinished = false,
): UnsavedDocuments | null {
  const kept: UnsavedDocuments['workspaces'] = {};
  for (const [category, workspace] of entriesOf(workspaces)) {
    const { resolvedRole, run, strategyResolution: research } = workspace;
    // A run that can go on needs its finished documents too, published or not.
    const canGoOn = documentsLeft(workspace).length > 0;
    const docs: KeptWorkspace['docs'] = {};
    for (const [slot, doc] of entriesOf(workspace.docs)) {
      if (hasText(doc) && (!isPublished(doc) || (canGoOn && run?.slots.includes(slot)))) {
        const { blueprint, latexCode, entryIds, strategyResolution, target } = doc;
        docs[slot] = { blueprint, latexCode, entryIds, strategyResolution, target };
      }
    }
    if (canGoOn || Object.keys(docs).length > 0) {
      kept[category] = { docs, run, resolvedRole, strategyResolution: research };
    }
  }
  const keptForm = isJobFinished ? withoutJobDetails(form) : form;
  return Object.keys(kept).length > 0 || hasJobDetails(keptForm)
    ? { form: keptForm, workspaces: kept }
    : null;
}

/** The application that filled in the position, or nothing when it cannot be read. */
function readApplication(stored: unknown): FormApplication | undefined {
  const { id, role, company, country, eventName } = isRecord(stored) ? stored : {};
  const texts = [id, role, company, country, eventName];
  return texts.every((text) => typeof text === 'string')
    ? ({ id, role, company, country, eventName } as FormApplication)
    : undefined;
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
  return {
    ...form,
    baselineLanguages: [...languages],
    keepEntries: typeof values.keepEntries === 'boolean' ? values.keepEntries : undefined,
    startFrom: readStartingResume(values.startFrom),
    application: readApplication(values.application),
  };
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
    workspace.run = readRun(
      keptWorkspace.run,
      Object.keys(workspace.docs) as WorkspaceSlotKey[],
    );
    const { run } = workspace;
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
          // One kept by an earlier version does not say its position, but its run does.
          ...createEmptyDocSlot(
            readTarget(doc.target) ?? (run?.slots.includes(slot) ? targetOf(run.request, run.applicationId) : null),
          ),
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
