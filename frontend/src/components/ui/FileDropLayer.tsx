import { Ban, Upload } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileDropContext,
  dragCarriesFiles,
  type DroppedContent,
  type FileDropRegistry,
  type FileDropTarget,
  type FileDropTargetId,
} from '../../hooks/useFileDropTarget';
import { extractLocalFilePaths, getTransferAttachments } from '../../utils/localAttachments';
import { listenToNativeFileDrops } from '../../utils/nativeFileDrop';

/** A drop the other channel reports this soon after the first is the same drop. */
const SAME_DROP_MS = 500;

const NO_TARGET: FileDropTarget = {
  hint: 'Open Career Intake or the Document Studio to attach files.',
};

/**
 * Window-wide file drop handling. Every file drag is intercepted, so a drop
 * can never navigate the app to the file; while one is in progress a
 * full-window overlay says where the files will go, and the drop is routed
 * to the active view's registered target. Drops arrive from the page (files,
 * on Windows, macOS and in a browser) or from the desktop window (paths, on
 * Linux); should both report the same drop, only the first one counts.
 */
export function FileDropLayer({
  activeTarget,
  children,
}: {
  activeTarget: FileDropTargetId | null;
  children: ReactNode;
}) {
  const gettersRef = useRef(new Map<FileDropTargetId, () => FileDropTarget | null>());
  const activeTargetRef = useRef(activeTarget);
  const depthRef = useRef(0);
  const [dragTarget, setDragTarget] = useState<FileDropTarget | null>(null);

  useEffect(() => {
    activeTargetRef.current = activeTarget;
  }, [activeTarget]);

  const registry = useMemo<FileDropRegistry>(
    () => ({
      register: (id, get) => {
        gettersRef.current.set(id, get);
        return () => {
          if (gettersRef.current.get(id) === get) {
            gettersRef.current.delete(id);
          }
        };
      },
    }),
    [],
  );

  useEffect(() => {
    const currentTarget = (): FileDropTarget => {
      const id = activeTargetRef.current;
      return (id ? gettersRef.current.get(id)?.() : null) ?? NO_TARGET;
    };
    const reset = () => {
      depthRef.current = 0;
      setDragTarget(null);
    };
    let last: { channel: 'page' | 'window'; at: number } | null = null;
    const route = (channel: 'page' | 'window', dropped: DroppedContent) => {
      const now = performance.now();
      const repeated = last !== null && last.channel !== channel && now - last.at < SAME_DROP_MS;
      const { onDrop: accept } = currentTarget();
      const isEmpty = dropped.files.length + dropped.paths.length === 0 && !dropped.text;
      if (!accept || isEmpty || repeated) {
        return;
      }
      last = { channel, at: now };
      accept(dropped);
    };
    const onDragEnter = (event: DragEvent) => {
      if (!dragCarriesFiles(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      depthRef.current += 1;
      setDragTarget(currentTarget());
    };
    const onDragOver = (event: DragEvent) => {
      if (!dragCarriesFiles(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = currentTarget().onDrop ? 'copy' : 'none';
      }
    };
    const onDragLeave = (event: DragEvent) => {
      if (!dragCarriesFiles(event.dataTransfer)) {
        return;
      }
      depthRef.current = Math.max(0, depthRef.current - 1);
      if (depthRef.current === 0) {
        setDragTarget(null);
      }
    };
    const onDrop = (event: DragEvent) => {
      if (!dragCarriesFiles(event.dataTransfer)) {
        return;
      }
      event.preventDefault();
      reset();
      route('page', {
        ...getTransferAttachments(event.dataTransfer),
        text: event.dataTransfer?.getData('text/plain').trim() ?? '',
      });
    };
    const stopNativeDrops = listenToNativeFileDrops({
      onEnter: () => setDragTarget(currentTarget()),
      onLeave: reset,
      onDrop: (dropped) => {
        reset();
        // A link dragged from a browser is reported like a path: keep it as text.
        const paths = dropped.filter((path) => extractLocalFilePaths(path).length > 0);
        const text = dropped.filter((path) => /^https?:/i.test(path)).join('\n');
        route('window', { files: [], paths, text });
      },
    });
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    window.addEventListener('dragend', reset);
    return () => {
      stopNativeDrops();
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
      window.removeEventListener('dragend', reset);
    };
  }, []);

  const accepting = Boolean(dragTarget?.onDrop);

  return (
    <FileDropContext.Provider value={registry}>
      {children}
      {dragTarget && (
        <div
          data-testid="file-drop-overlay"
          role="presentation"
          className="pointer-events-none fixed inset-0 z-[90] flex flex-col items-center justify-center gap-3 bg-surface-base/55 backdrop-blur-sm"
        >
          <div
            className={`inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold shadow-xl ${
              accepting
                ? 'bg-accent text-white'
                : 'border border-border-subtle bg-surface-panel text-text-secondary'
            }`}
          >
            {accepting ? <Upload className="h-4 w-4" /> : <Ban className="h-4 w-4" />}
            {accepting ? 'Drop files here' : "Files can't be dropped here"}
          </div>
          <p
            role="status"
            className="max-w-sm rounded-lg bg-surface-panel/80 px-3 py-1 text-center text-xs text-text-secondary"
          >
            {dragTarget.hint}
          </p>
        </div>
      )}
    </FileDropContext.Provider>
  );
}
