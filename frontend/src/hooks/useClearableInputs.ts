import { type Dispatch, type SetStateAction, useState } from 'react';
import type { StudioFormState } from '../utils/formValidation';
import { withJobsOf, withoutPublishedJobs } from '../utils/finishedInputs';
import {
  type JobDetails,
  hasJobDetails,
  jobDetailsOf,
  withoutJobDetails,
} from '../utils/unsavedDocuments';
import type { CategoryWorkspace, WorkspaceCategory } from '../utils/workspaceState';
import type { Attachment, AttachmentList } from './useAttachmentList';

type Workspaces = Record<WorkspaceCategory, CategoryWorkspace>;

/** Why the inputs are empty: somebody asked for it, or their work is done and saved. */
export type ClearedBy = 'request' | 'saving';

interface ClearedInputs {
  by: ClearedBy;
  details: JobDetails;
  attachments: Attachment[];
  /** The workspaces as they were, when published documents went too. */
  workspaces: Workspaces | null;
}

/**
 * Empties what was typed and attached in the Studio, when it is asked to or when it has done
 * its work, and puts it back on request.
 */
export function useClearableInputs(
  [form, setForm]: [StudioFormState, Dispatch<SetStateAction<StudioFormState>>],
  [workspaces, setWorkspaces]: [Workspaces, Dispatch<SetStateAction<Workspaces>>],
  attachments: AttachmentList,
) {
  const [cleared, setCleared] = useState<ClearedInputs | null>(null);
  // What somebody brought back stays until something is written or published again.
  const [isWanted, setIsWanted] = useState(false);
  const isEmpty = !hasJobDetails(form) && attachments.items.length === 0;

  const clear = (by: ClearedBy, before: Workspaces | null = null) => {
    setCleared({
      by,
      ...(isEmpty && cleared
        ? { details: cleared.details, attachments: cleared.attachments }
        : { details: jobDetailsOf(form), attachments: attachments.items }),
      workspaces: before,
    });
    setIsWanted(false);
    setForm(withoutJobDetails);
    attachments.clear();
  };

  return {
    /** Why the inputs are empty, while they can be brought back. */
    clearedBy: isEmpty ? (cleared?.by ?? null) : null,
    isWanted,
    clearInputs: () => clear('request'),
    /** Whether anything was cleared: inputs that did their work, and published documents. */
    clearFinished: (isFinished: boolean): boolean => {
      const next = withoutPublishedJobs(workspaces);
      if (isWanted || next === workspaces || !(isEmpty || isFinished)) {
        return false;
      }
      clear('saving', workspaces);
      setWorkspaces(next);
      return true;
    },
    undoClear: () => {
      if (!cleared) {
        return;
      }
      const { details, attachments: files, workspaces: before } = cleared;
      setForm((prev) => ({ ...prev, ...details }));
      attachments.restore(files);
      if (before) {
        setWorkspaces((prev) => withJobsOf(prev, before));
      }
      setCleared(null);
      setIsWanted(true);
    },
    /** New work replaces what could be brought back. */
    forgetCleared: () => {
      setCleared(null);
      setIsWanted(false);
    },
  };
}
