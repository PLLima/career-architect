import { createContext, useContext, useEffect, useRef } from 'react';

/** Views that can receive files dropped anywhere on the window. */
export type FileDropTargetId = 'studio' | 'intake';

/** What was dropped: real files, file paths the desktop app can read, or text. */
export interface DroppedContent {
  files: File[];
  paths: string[];
  text: string;
}

/**
 * What a view does with a window-wide drop. Without `onDrop` the view is
 * shown as unavailable and `hint` explains why (e.g. "busy generating").
 */
export interface FileDropTarget {
  hint: string;
  onDrop?: (dropped: DroppedContent) => void;
}

type TargetGetter = () => FileDropTarget | null;

export interface FileDropRegistry {
  /** Register a view's target; returns the unregister function. */
  register: (id: FileDropTargetId, get: TargetGetter) => () => void;
}

export const FileDropContext = createContext<FileDropRegistry | null>(null);

/**
 * Let `FileDropLayer` route window-wide file drops to this view while it is
 * the active one. `target` is read when a drag starts, so it can change on
 * every render without re-registering.
 */
export function useFileDropTarget(id: FileDropTargetId, target: FileDropTarget | null): void {
  const registry = useContext(FileDropContext);
  const targetRef = useRef(target);
  useEffect(() => {
    targetRef.current = target;
  });
  useEffect(() => registry?.register(id, () => targetRef.current), [registry, id]);
}

/**
 * Whether a drag carries files (or file-manager URIs). Plain text drags are
 * left alone so text can still be dragged into inputs.
 */
export function dragCarriesFiles(data: DataTransfer | null): boolean {
  if (!data) {
    return false;
  }
  const types = Array.from(data.types ?? []);
  return (
    types.includes('Files') ||
    types.includes('text/uri-list') ||
    (data.files?.length ?? 0) > 0
  );
}
