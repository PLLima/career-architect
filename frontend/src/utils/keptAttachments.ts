/**
 * The files attached to unfinished work, kept on this computer until that work is saved,
 * published or discarded. The browser's database holds them: they are too large for the
 * storage that keeps the texts. When it is full or disabled they last for this session only.
 */
import type { Attachment } from '../hooks/useAttachmentList';
import { getAttachmentCategory, getAttachmentKind } from './localAttachments';
import { isRecord } from './storedRecord';

/** Which work the files belong to. */
export type AttachmentOwner = 'studio' | 'intake';

export type AttachedFile = Attachment & { file: File };

export const ATTACHMENTS_DATABASE = 'career-architect';
const STORE = 'attachments';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(ATTACHMENTS_DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** One change, which is on the disk once this ends: all of it, or nothing. */
async function inStore<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await open();
  try {
    return await new Promise((resolve, reject) => {
      const change = database.transaction(STORE, mode, { durability: 'strict' });
      const request = action(change.objectStore(STORE));
      change.oncomplete = () => resolve(request.result);
      change.onabort = () => reject(change.error);
    });
  } finally {
    database.close();
  }
}

/** Changes are made in the order they were asked for, so the last one stays. */
let lastChange: Promise<unknown> = Promise.resolve();

/** Keep these files for `owner`, in place of the ones kept before. */
export function keepAttachments(
  owner: AttachmentOwner,
  items: readonly AttachedFile[],
): Promise<unknown> {
  const change = async () => {
    const files = await Promise.all(
      items.map(async ({ id, name, file, phase, result, detail, batchId }) => ({
        id,
        name,
        type: file.type,
        bytes: await file.arrayBuffer(),
        isProcessed: phase === 'processed',
        result,
        detail,
        batchId,
      })),
    );
    if (files.length > 0) {
      await inStore('readwrite', (store) => store.put(files, owner));
    } else {
      await inStore('readwrite', (store) => store.delete(owner));
    }
  };
  // Nothing else depends on the kept copy.
  lastChange = lastChange.then(change).catch(() => undefined);
  return lastChange;
}

const isBytes = (value: unknown): value is ArrayBuffer =>
  Object.prototype.toString.call(value) === '[object ArrayBuffer]';

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

/** The attachment as it was, or nothing when it cannot be read. */
function readAttachment(stored: unknown): AttachedFile[] {
  if (!isRecord(stored) || !isBytes(stored.bytes)) {
    return [];
  }
  const { bytes, isProcessed } = stored;
  const [id, name, type] = [stored.id, stored.name, stored.type].map(textOf);
  const kind = name && getAttachmentKind(name, type);
  const category = name && getAttachmentCategory(name, type);
  if (!id || !name || !kind || !category) {
    return [];
  }
  const file = new File([bytes], name, { type });
  return [
    {
      id,
      name,
      kind,
      category,
      size: file.size,
      file,
      phase: isProcessed === true ? 'processed' : 'attached',
      result: textOf(stored.result),
      detail: textOf(stored.detail),
      batchId: textOf(stored.batchId),
    },
  ];
}

/** The files kept for `owner` when the app ended. */
export async function loadKeptAttachments(owner: AttachmentOwner): Promise<AttachedFile[]> {
  try {
    await lastChange;
    const stored = await inStore<unknown>('readonly', (store) => store.get(owner));
    return Array.isArray(stored) ? stored.flatMap(readAttachment) : [];
  } catch {
    return [];
  }
}
