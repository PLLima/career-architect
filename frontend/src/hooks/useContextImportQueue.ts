import { useCallback, useEffect, useRef, useState } from 'react';
import type { AttachmentChipItem, AttachmentStatus } from '../components/AttachmentChips';
import {
  basenameFromPath,
  getAttachmentCategory,
  getAttachmentKind,
} from '../utils/localAttachments';

/** The sidecar's vision endpoint accepts at most this many images per call. */
export const MAX_CONTEXT_IMAGES_PER_REQUEST = 5;

/** Status updates for an import retried outside the queue (e.g. Free Tier). */
export type ImportRetryReporter = (status: 'processing' | 'done' | 'error') => void;

export interface ContextImportHandlers {
  /** Extract context from up to 5 screenshots; resolves to success. */
  importImages: (files: File[], report: ImportRetryReporter) => Promise<boolean>;
  /** Extract the text of one PDF; resolves to success. */
  importPdfFile: (file: File) => Promise<boolean>;
  /** Browser-only fallback: up to 5 image paths read by the sidecar. */
  importLocalImagePaths: (paths: string[], report: ImportRetryReporter) => Promise<boolean>;
  /** Append a plain-text block (Markdown, code, notes) to the context. */
  appendText: (text: string) => void;
}

type ImportKind = 'image' | 'pdf' | 'text' | 'path';

interface ImportEntry {
  itemId: string;
  file?: File;
  path?: string;
}

interface ImportJob {
  kind: ImportKind;
  entries: ImportEntry[];
}

/**
 * Images go to the vision model together (one posting is often split over
 * several screenshots); PDFs and text files are read one at a time so each
 * card reports its own result.
 */
const BATCH_SIZE: Record<ImportKind, number> = {
  image: MAX_CONTEXT_IMAGES_PER_REQUEST,
  path: MAX_CONTEXT_IMAGES_PER_REQUEST,
  pdf: 1,
  text: 1,
};

export const IMPORT_DONE_DETAIL = 'Added to context';
export const IMPORT_EMPTY_DETAIL = 'No text found';

const PENDING: ReadonlySet<AttachmentStatus> = new Set(['queued', 'processing']);

function chunk<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

function createPreviewUrl(file: File): string | undefined {
  return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : undefined;
}

function revokePreviewUrl(url: string | undefined): void {
  if (url && typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

function forgetPreviews(previews: Map<string, string>, ids: Iterable<string>): void {
  for (const id of ids) {
    revokePreviewUrl(previews.get(id));
    previews.delete(id);
  }
}

async function runTextJob(file: File, appendText: (text: string) => void): Promise<string | true> {
  const text = (await file.text()).trim();
  if (!text) {
    return IMPORT_EMPTY_DETAIL;
  }
  appendText(text);
  return true;
}

/**
 * Sequential import queue for Job Description & Context attachments: every
 * file shows up at once as a chip, then batches are extracted one after the
 * other (so a slow local Ollama run never receives parallel requests) while
 * the user keeps typing or attaching more.
 */
export function useContextImportQueue(handlers: ContextImportHandlers) {
  const [items, setItems] = useState<AttachmentChipItem[]>([]);
  const jobsRef = useRef<ImportJob[]>([]);
  const pumpingRef = useRef(false);
  const nextIdRef = useRef(0);
  const previewUrlsRef = useRef(new Map<string, string>());
  const handlersRef = useRef(handlers);

  useEffect(() => {
    handlersRef.current = handlers;
  });

  useEffect(() => {
    const previews = previewUrlsRef.current;
    return () => forgetPreviews(previews, [...previews.keys()]);
  }, []);

  const setStatus = useCallback(
    (ids: string[], status: AttachmentStatus, detail?: string) => {
      setItems((prev) =>
        prev.map((item) =>
          ids.includes(item.id)
            ? { ...item, status, detail, removable: status !== 'processing' }
            : item,
        ),
      );
    },
    [],
  );

  const runJob = useCallback(
    async (job: ImportJob, ids: string[]): Promise<string | true> => {
      const current = handlersRef.current;
      const report: ImportRetryReporter = (status) =>
        setStatus(ids, status, status === 'done' ? IMPORT_DONE_DETAIL : undefined);
      const files = job.entries.flatMap((entry) => (entry.file ? [entry.file] : []));
      switch (job.kind) {
        case 'image':
          return (await current.importImages(files, report)) || 'Failed';
        case 'path':
          return (
            (await current.importLocalImagePaths(
              job.entries.flatMap((entry) => (entry.path ? [entry.path] : [])),
              report,
            )) || 'Failed'
          );
        case 'pdf':
          return (await current.importPdfFile(files[0])) || 'Failed';
        default:
          return runTextJob(files[0], current.appendText);
      }
    },
    [setStatus],
  );

  const pump = useCallback(async () => {
    if (pumpingRef.current) {
      return;
    }
    pumpingRef.current = true;
    try {
      let job = jobsRef.current.shift();
      while (job) {
        const ids = job.entries.map((entry) => entry.itemId);
        setStatus(ids, 'processing');
        let outcome: string | true;
        try {
          outcome = await runJob(job, ids);
        } catch (err) {
          outcome = err instanceof Error && err.message ? err.message : 'Failed';
        }
        if (outcome === true) {
          setStatus(ids, 'done', IMPORT_DONE_DETAIL);
        } else {
          setStatus(ids, 'error', outcome);
        }
        job = jobsRef.current.shift();
      }
    } finally {
      pumpingRef.current = false;
    }
  }, [runJob, setStatus]);

  const enqueue = useCallback(
    (kind: ImportKind, entries: ImportEntry[]) => {
      for (const group of chunk(entries, BATCH_SIZE[kind])) {
        jobsRef.current.push({ kind, entries: group });
      }
    },
    [],
  );

  const nextId = useCallback(() => {
    nextIdRef.current += 1;
    return `ctx-${nextIdRef.current}`;
  }, []);

  /** Queue supported files; returns the ones that cannot be imported. */
  const enqueueFiles = useCallback(
    (files: File[]): File[] => {
      const rejected: File[] = [];
      const created: AttachmentChipItem[] = [];
      const byKind: Record<'image' | 'pdf' | 'text', ImportEntry[]> = {
        image: [],
        pdf: [],
        text: [],
      };
      for (const file of files) {
        const kind = getAttachmentKind(file.name, file.type);
        const category = getAttachmentCategory(file.name, file.type);
        if (!kind || !category) {
          rejected.push(file);
          continue;
        }
        const itemId = nextId();
        const previewUrl = kind === 'image' ? createPreviewUrl(file) : undefined;
        if (previewUrl) {
          previewUrlsRef.current.set(itemId, previewUrl);
        }
        created.push({
          id: itemId,
          name: file.name,
          category,
          size: file.size,
          status: 'queued',
          previewUrl,
        });
        byKind[kind].push({ itemId, file });
      }
      if (created.length > 0) {
        setItems((prev) => [...prev, ...created]);
        enqueue('text', byKind.text);
        enqueue('pdf', byKind.pdf);
        enqueue('image', byKind.image);
        void pump();
      }
      return rejected;
    },
    [enqueue, nextId, pump],
  );

  /** Queue image paths for the sidecar to read (plain browser tab only). */
  const enqueueImagePaths = useCallback(
    (paths: string[]) => {
      if (paths.length === 0) {
        return;
      }
      const entries = paths.map((path) => ({ itemId: nextId(), path }));
      setItems((prev) => [
        ...prev,
        ...entries.map(
          (entry): AttachmentChipItem => ({
            id: entry.itemId,
            name: basenameFromPath(entry.path),
            category: 'image',
            status: 'queued',
          }),
        ),
      ]);
      enqueue('path', entries);
      void pump();
    },
    [enqueue, nextId, pump],
  );

  /** Drop a queued file before it runs, or dismiss a finished chip. */
  const remove = useCallback((id: string) => {
    jobsRef.current = jobsRef.current
      .map((job) => ({
        ...job,
        entries: job.entries.filter((entry) => entry.itemId !== id),
      }))
      .filter((job) => job.entries.length > 0);
    forgetPreviews(previewUrlsRef.current, [id]);
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  /** Dismiss every finished (added or failed) chip; queued ones stay. */
  const clearFinished = useCallback(() => {
    forgetPreviews(
      previewUrlsRef.current,
      items.filter((item) => !PENDING.has(item.status)).map((item) => item.id),
    );
    setItems((prev) => prev.filter((item) => PENDING.has(item.status)));
  }, [items]);

  return {
    items,
    pending: items.some((item) => PENDING.has(item.status)),
    enqueueFiles,
    enqueueImagePaths,
    remove,
    clearFinished,
  };
}
