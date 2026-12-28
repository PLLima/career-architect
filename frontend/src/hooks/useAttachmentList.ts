import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReadLinkResponse } from '../api/types';
import type { AttachmentChipItem } from '../components/AttachmentChips';
import {
  SUPPORTED_ATTACHMENTS_HINT,
  basenameFromPath,
  getAttachmentCategory,
  getAttachmentKind,
  readLocalAttachmentPaths,
  type AttachmentCategory,
  type AttachmentKind,
} from '../utils/localAttachments';

/**
 * Lifecycle of a chat attachment. Attaching only checks and loads the file
 * (fast); `processing` happens later, when the user drafts or generates.
 */
export type AttachmentPhase =
  | 'attaching'
  | 'attached'
  | 'queued'
  | 'processing'
  | 'processed'
  | 'error';

export interface Attachment {
  id: string;
  name: string;
  kind: AttachmentKind;
  category: AttachmentCategory;
  size?: number;
  phase: AttachmentPhase;
  file?: File;
  /** Desktop path the file was attached from, re-read on Retry. */
  path?: string;
  /** Browser-only fallback: an image path the sidecar reads when processing. */
  sidecarPath?: string;
  previewUrl?: string;
  /** Why attaching or processing failed. */
  error?: string;
  /** Whether the failure happened while attaching (Retry re-reads the file). */
  attachFailed?: boolean;
  /** Processing output kept for later runs (e.g. extracted job context). */
  result?: string;
  /** Short note shown once processed (e.g. "Added to context"). */
  detail?: string;
  /** What to know about the result, such as that the file was too long to be used whole. */
  note?: string;
  /** Attachments processed together; removing one re-queues the others. */
  batchId?: string;
  /** The address of a page that was read, whose text is the `result`. It has no file. */
  link?: string;
}

export interface AttachmentLimits {
  maxImages?: number;
  maxDocuments?: number;
}

const PENDING_PHASES: ReadonlySet<AttachmentPhase> = new Set(['attaching', 'queued', 'processing']);

export function isAttachmentPending(item: Attachment): boolean {
  return PENDING_PHASES.has(item.phase);
}

/** Attachments that still need processing before the next draft/generation. */
export function needsProcessing(item: Attachment): boolean {
  return item.phase === 'attached' || (item.phase === 'error' && !item.attachFailed);
}

function createPreviewUrl(file: File): string | undefined {
  return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : undefined;
}

function revokePreviewUrl(url: string | undefined): void {
  if (url && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

let nextAttachmentId = 0;
function newAttachmentId(): string {
  nextAttachmentId += 1;
  return `att-${Date.now().toString(36)}-${nextAttachmentId}`;
}

function unsupported(name: string): string {
  return `Unsupported file '${name}'. Attach ${SUPPORTED_ATTACHMENTS_HINT}.`;
}

/**
 * Attachment list shared by the chat boxes (Career Intake notes, Studio job
 * context). Files appear immediately; paths copied from a file manager are
 * read through the desktop app while their chip shows "Attaching…". Nothing
 * is extracted here: callers process `needsProcessing` items when the user
 * drafts or generates, and record the outcome with `patch`.
 */
export function useAttachmentList(limits: AttachmentLimits = {}) {
  const [items, setItems] = useState<Attachment[]>([]);
  const itemsRef = useRef<Attachment[]>([]);
  const [clearings, setClearings] = useState(0);

  const commit = useCallback((update: (prev: Attachment[]) => Attachment[]) => {
    const next = update(itemsRef.current);
    itemsRef.current = next;
    setItems(next);
  }, []);

  useEffect(
    () => () => {
      for (const item of itemsRef.current) {
        revokePreviewUrl(item.previewUrl);
      }
    },
    [],
  );

  /** Check type and per-list limits; returns the accepted entries and the errors. */
  const admit = useCallback(
    (candidates: { name: string; type?: string }[]) => {
      const active = itemsRef.current.filter((item) => !item.attachFailed && !item.link);
      let images = active.filter((item) => item.kind === 'image').length;
      let documents = active.length - images;
      const accepted: { index: number; kind: AttachmentKind; category: AttachmentCategory }[] = [];
      const errors: string[] = [];
      candidates.forEach(({ name, type }, index) => {
        const kind = getAttachmentKind(name, type);
        const category = getAttachmentCategory(name, type);
        if (!kind || !category) {
          errors.push(unsupported(name));
          return;
        }
        const isImage = kind === 'image';
        const limit = isImage ? limits.maxImages : limits.maxDocuments;
        if (limit !== undefined && (isImage ? images : documents) >= limit) {
          errors.push(
            `Skipped '${name}': attach up to ${limits.maxImages} images and ${limits.maxDocuments} documents.`,
          );
          return;
        }
        if (isImage) {
          images += 1;
        } else {
          documents += 1;
        }
        accepted.push({ index, kind, category });
      });
      return { accepted, errors };
    },
    [limits.maxImages, limits.maxDocuments],
  );

  /** Attach files the webview already holds (picker, drop, paste). */
  const addFiles = useCallback(
    (files: File[]): string[] => {
      const named = files.map((file) => ({
        file,
        name: file.name || (file.type.startsWith('image/') ? 'pasted-image.png' : 'document.txt'),
      }));
      const { accepted, errors } = admit(named.map(({ name, file }) => ({ name, type: file.type })));
      const added = accepted.map(({ index, kind, category }): Attachment => {
        const { file, name } = named[index];
        return {
          id: newAttachmentId(),
          name,
          kind,
          category,
          size: file.size,
          phase: 'attached',
          file,
          previewUrl: kind === 'image' ? createPreviewUrl(file) : undefined,
        };
      });
      if (added.length > 0) {
        commit((prev) => [...prev, ...added]);
      }
      return errors;
    },
    [admit, commit],
  );

  const readPath = useCallback(
    async (id: string, path: string) => {
      const { files, errors } = await readLocalAttachmentPaths([path]);
      const file = files[0];
      commit((prev) =>
        prev.map((item) => {
          if (item.id !== id) {
            return item;
          }
          if (!file) {
            return {
              ...item,
              phase: 'error',
              attachFailed: true,
              error: errors[0] ?? `Could not read '${item.name}'`,
            };
          }
          revokePreviewUrl(item.previewUrl);
          return {
            ...item,
            phase: 'attached',
            attachFailed: false,
            error: undefined,
            file,
            size: file.size,
            previewUrl: item.kind === 'image' ? createPreviewUrl(file) : undefined,
          };
        }),
      );
    },
    [commit],
  );

  /** Attach files by desktop path (file-manager copy/drop); reads them in the background. */
  const addPaths = useCallback(
    (paths: string[]): string[] => {
      const named = paths.map((path) => ({ path, name: basenameFromPath(path) }));
      const { accepted, errors } = admit(named.map(({ name }) => ({ name })));
      const added = accepted.map(({ index, kind, category }): Attachment => ({
        id: newAttachmentId(),
        name: named[index].name,
        kind,
        category,
        phase: 'attaching',
        path: named[index].path,
      }));
      if (added.length > 0) {
        commit((prev) => [...prev, ...added]);
        for (const item of added) {
          void readPath(item.id, item.path as string);
        }
      }
      return errors;
    },
    [admit, commit, readPath],
  );

  /** Browser fallback: image paths only the local sidecar can read. */
  const addSidecarImagePaths = useCallback(
    (paths: string[]) => {
      const added = paths.map((path): Attachment => {
        const name = basenameFromPath(path);
        return {
          id: newAttachmentId(),
          name,
          kind: 'image',
          category: 'image',
          phase: 'attached',
          sidecarPath: path,
        };
      });
      commit((prev) => [...prev, ...added]);
    },
    [commit],
  );

  /** Attach the text of a page. In the Studio that is all: it is `processed`. */
  const addPage = useCallback(
    (page: ReadLinkResponse, phase: 'attached' | 'processed') => {
      const added: Attachment = {
        id: newAttachmentId(),
        name: page.title || page.url,
        kind: 'text',
        category: 'text',
        phase,
        link: page.url,
        result: page.quote,
      };
      commit((prev) => [...prev.filter(({ link }) => link !== page.url), added]);
    },
    [commit],
  );

  /** Put back the attachments of an earlier session, before any attached since. */
  const restore = useCallback(
    (kept: readonly Attachment[]) => {
      commit((prev) => [
        ...kept.map((item) => ({
          ...item,
          previewUrl:
            item.kind === 'image' && item.file ? createPreviewUrl(item.file) : undefined,
        })),
        ...prev,
      ]);
    },
    [commit],
  );

  const patch = useCallback(
    (ids: readonly string[], update: Partial<Attachment>) => {
      commit((prev) => prev.map((item) => (ids.includes(item.id) ? { ...item, ...update } : item)));
    },
    [commit],
  );

  const remove = useCallback(
    (id: string) => {
      commit((prev) => {
        const removed = prev.find((item) => item.id === id);
        revokePreviewUrl(removed?.previewUrl);
        return prev
          .filter((item) => item.id !== id)
          .map((item) =>
            // Its batch mates were extracted together with it: extract them again.
            removed?.batchId && item.batchId === removed.batchId
              ? { ...item, phase: 'attached', batchId: undefined, result: undefined, detail: undefined }
              : item,
          );
      });
    },
    [commit],
  );

  const clear = useCallback(() => {
    commit((prev) => {
      for (const item of prev) {
        revokePreviewUrl(item.previewUrl);
      }
      return [];
    });
    setClearings((count) => count + 1);
  }, [commit]);

  /** Retry a failed attachment: re-read its file, or process it again next run. */
  const retry = useCallback(
    (id: string) => {
      const item = itemsRef.current.find((entry) => entry.id === id);
      if (!item || item.phase !== 'error') {
        return;
      }
      if (item.attachFailed && item.path) {
        patch([id], { phase: 'attaching', error: undefined });
        void readPath(id, item.path);
        return;
      }
      patch([id], { phase: 'attached', error: undefined });
    },
    [patch, readPath],
  );

  return {
    items,
    /** Current list for async processors (state may not have re-rendered yet). */
    getItems: () => itemsRef.current,
    addFiles,
    addPaths,
    addSidecarImagePaths,
    addPage,
    restore,
    patch,
    remove,
    clear,
    /** How many times the list was emptied, which also ends the reading of a page for it. */
    clearings,
    retry,
  };
}

export type AttachmentList = ReturnType<typeof useAttachmentList>;

/** How an attachment is shown by `AttachmentChips`. */
export function toAttachmentChip(item: Attachment): AttachmentChipItem {
  return {
    id: item.id,
    name: item.name,
    category: item.category,
    status: item.phase,
    size: item.size,
    previewUrl: item.previewUrl,
    detail: item.phase === 'error' ? item.error : item.detail,
    note: item.note,
    removable: item.phase !== 'processing',
  };
}
