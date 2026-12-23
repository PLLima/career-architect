import { documentsLeft, hasText, isPublished, isRunPublished } from './studioRun';
import {
  type CategoryWorkspace,
  type WorkspaceCategory,
  type WorkspaceSlotKey,
  createInitialWorkspaces,
} from './workspaceState';

type Workspaces = Record<WorkspaceCategory, CategoryWorkspace>;

/** The workspaces whose documents are written from what somebody types and attaches. */
const TYPED_FOR = ['targeted', 'networking'] as const;

export const isTypedFor = (category: WorkspaceCategory): boolean =>
  (TYPED_FOR as readonly WorkspaceCategory[]).includes(category);

const unpublishedSlots = ({ docs }: CategoryWorkspace): WorkspaceSlotKey[] =>
  (Object.keys(docs) as WorkspaceSlotKey[]).filter(
    (slot) => hasText(docs[slot]) && !isPublished(docs[slot]),
  );

/** Whether something of this workspace may still be written again for `company`. */
const isOpenFor = (workspace: CategoryWorkspace, company: string): boolean =>
  (documentsLeft(workspace).length > 0 && workspace.run?.request.company === company) ||
  unpublishedSlots(workspace).some((slot) => workspace.docs[slot].target?.company === company);

/**
 * Whether what is typed and attached has done its work: every document it asked for, which
 * `key` tells, is published, and no other one for the same company is still open. Exporting
 * a PDF does not count, and neither does a document that was edited since.
 */
export function isJobFinished(
  workspaces: Workspaces,
  category: 'targeted' | 'networking',
  key: string,
): boolean {
  const workspace = workspaces[category];
  const company = workspace.run?.request.company ?? '';
  return (
    isRunPublished(workspace, key) &&
    !TYPED_FOR.some((typedFor) => isOpenFor(workspaces[typedFor], company))
  );
}

/** The workspace without its published documents, which stay in Saved Documents. */
function withoutPublished(
  workspace: CategoryWorkspace,
  category: WorkspaceCategory,
): CategoryWorkspace {
  // A run that can go on needs its finished documents too.
  if (documentsLeft(workspace).length > 0 || !Object.values(workspace.docs).some(isPublished)) {
    return workspace;
  }
  const left = unpublishedSlots(workspace);
  const empty = createInitialWorkspaces()[category];
  return left.length === 0
    ? empty
    : {
        ...workspace,
        run: null,
        batchSaveSummary: null,
        activeSlot: left[0],
        docs: {
          ...empty.docs,
          ...Object.fromEntries(left.map((slot) => [slot, workspace.docs[slot]])),
        },
      };
}

/** All workspaces without what is published, or the same ones when nothing is. */
export function withoutPublishedJobs(workspaces: Workspaces): Workspaces {
  const next = { ...workspaces };
  for (const category of TYPED_FOR) {
    next[category] = withoutPublished(workspaces[category], category);
  }
  return TYPED_FOR.some((category) => next[category] !== workspaces[category])
    ? next
    : workspaces;
}

/** Put back the documents of `before`, next to what was written since. */
export function withJobsOf(workspaces: Workspaces, before: Workspaces): Workspaces {
  const next = { ...workspaces };
  for (const category of TYPED_FOR) {
    const now = workspaces[category];
    const written = Object.entries(now.docs).filter(([, doc]) => hasText(doc));
    next[category] = {
      ...before[category],
      docs: {
        ...before[category].docs,
        ...(Object.fromEntries(written) as Partial<typeof now.docs>),
      } as typeof now.docs,
    };
  }
  return next;
}
