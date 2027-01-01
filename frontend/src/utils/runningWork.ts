/**
 * What the app is doing right now, so that closing it can say what would be
 * interrupted. The API client reports every request; `src/api/safe_to_stop.py`
 * makes the same distinction on the service's side.
 */
import { useSyncExternalStore } from 'react';

/**
 * A `save` is always finished, even after closing; a `run` is lost when stopped, and a `look`
 * goes on another time where it was.
 */
export type WorkKind = 'save' | 'run' | 'look';

export interface RunningTask {
  id: number;
  kind: WorkKind;
  label: string;
}

type Description = Pick<RunningTask, 'kind' | 'label'>;

/** The first match describes a request. `null`: too short to be worth a question. */
const DESCRIPTIONS: ReadonlyArray<[RegExp, Description | null]> = [
  [/ \/api\/(strategy\/resolve|pipeline\/(clarify|starting-resumes)|profile\/.+\/similar)$/, null],
  // The link stays in its field, and reading it again costs nothing.
  [/ \/api\/links\/read$/, null],
  // So does the address of a list, and what was read of a job is only its page.
  [/^POST \/api\/digest\/(sources(\/.+)?|jobs\/[^/]+\/text)$/, null],
  [/ \/api\/digest\/look$/, { kind: 'look', label: 'Looking for jobs' }],
  [/ \/api\/pipeline\//, { kind: 'run', label: 'Writing a document' }],
  [/ \/api\/latex\/fix$/, { kind: 'run', label: 'Repairing a document' }],
  [/ \/api\/latex\//, { kind: 'run', label: 'Creating a PDF' }],
  [/ \/api\/linkedin\//, { kind: 'run', label: 'Writing for LinkedIn' }],
  [/ \/api\/intake\/draft$/, { kind: 'run', label: 'Drafting entries from your notes' }],
  [/ \/api\/jd\//, { kind: 'run', label: 'Reading a job posting' }],
  [
    / \/api\/applications\/.+\/suggestions$/,
    { kind: 'run', label: 'Putting an application in English' },
  ],
  [
    / \/api\/applications\/.+\/match$/,
    { kind: 'run', label: 'Checking how well a position matches' },
  ],
  [/ \/api\/github\/.+\/suggestions$/, { kind: 'run', label: 'Writing repository suggestions' }],
  [/ \/api\/documents\/save$/, { kind: 'save', label: 'Saving a document' }],
  [/\/(save|export)-local$/, { kind: 'save', label: 'Saving files to a folder' }],
  [/ \/api\/profile\/deploy-portfolio$/, { kind: 'save', label: 'Updating your website' }],
  [/ \/api\/github\/profile-readme$/, { kind: 'save', label: 'Publishing your GitHub profile' }],
  [/ \/api\/github\//, { kind: 'save', label: 'Updating a GitHub repository' }],
  [/^DELETE \/api\/media\//, { kind: 'save', label: 'Deleting a media file' }],
  [/ \/api\/media\//, { kind: 'save', label: 'Updating your photo and signature' }],
  [/^DELETE \/api\/profile\/documents\//, { kind: 'save', label: 'Deleting a document' }],
  [/^DELETE \/api\/applications\/[^/]+$/, { kind: 'save', label: 'Deleting an application' }],
  [
    /^POST \/api\/(applications|digest\/jobs\/[^/]+\/application)$/,
    { kind: 'save', label: 'Adding an application' },
  ],
  [/ \/api\/digest\//, { kind: 'save', label: 'Updating your Job Digest' }],
  [/ \/api\/applications\//, { kind: 'save', label: 'Updating an application' }],
  [/ \/api\/(profile|intake)\//, { kind: 'save', label: 'Saving to your Career Database' }],
];

/** What a request does for the person, or `null` when nobody would miss it. */
export function describeWork(method: string, path: string): Description | null {
  if (method === 'GET') {
    return null;
  }
  const request = `${method} ${path.split('?', 1)[0]}`;
  const match = DESCRIPTIONS.find(([pattern]) => pattern.test(request));
  return match ? match[1] : { kind: 'save', label: 'Saving your changes' };
}

let tasks: readonly RunningTask[] = [];
let lastId = 0;
const listeners = new Set<() => void>();

function update(next: readonly RunningTask[]): void {
  tasks = next;
  listeners.forEach((listener) => listener());
}

/** Do `work` and list it as running until it ends, well or not. */
export async function trackWork<T>(
  method: string,
  path: string,
  work: () => Promise<T>,
): Promise<T> {
  const description = describeWork(method, path);
  if (!description) {
    return work();
  }
  lastId += 1;
  const task: RunningTask = { id: lastId, ...description };
  update([...tasks, task]);
  try {
    return await work();
  } finally {
    update(tasks.filter((other) => other.id !== task.id));
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The work under way, oldest first. */
export function useRunningWork(): readonly RunningTask[] {
  return useSyncExternalStore(subscribe, () => tasks);
}
