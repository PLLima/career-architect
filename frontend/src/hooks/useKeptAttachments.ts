import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type AttachedFile,
  type AttachmentOwner,
  keepAttachments,
  loadKeptAttachments,
} from '../utils/keptAttachments';
import type { AttachmentList } from './useAttachmentList';

/** What a kept copy holds: another value means that it has to be written again. */
const contentOf = (items: readonly AttachedFile[]): string =>
  JSON.stringify(
    items.map(({ id, phase, result, batchId }) => [id, phase === 'processed', result, batchId]),
  );

/**
 * Keeps a copy of the attached files on this computer, and puts them back in `list` when the
 * app starts. Returns how many came back. Once `isFinished`, nothing would be missed, and the
 * copy is removed.
 */
export function useKeptAttachments(
  owner: AttachmentOwner,
  list: AttachmentList,
  isFinished = false,
): number {
  const [restoredCount, setRestoredCount] = useState(0);
  const { items, restore } = list;
  const wanted = useRef<AttachedFile[]>([]);
  // Nothing is written before the copy was read, which would replace it.
  const kept = useRef<string | null>(null);

  const keep = useCallback(() => {
    const content = contentOf(wanted.current);
    if (kept.current !== null && kept.current !== content) {
      kept.current = content;
      void keepAttachments(owner, wanted.current);
    }
  }, [owner]);

  useEffect(() => {
    wanted.current = isFinished
      ? []
      : items.filter((item): item is AttachedFile => item.file !== undefined);
    keep();
  }, [items, isFinished, keep]);

  useEffect(() => {
    let isCurrent = true;
    void loadKeptAttachments(owner).then((files) => {
      if (!isCurrent) {
        return;
      }
      kept.current = contentOf(files);
      if (files.length > 0) {
        restore(files);
        setRestoredCount(files.length);
      } else {
        keep();
      }
    });
    return () => {
      isCurrent = false;
    };
  }, [owner, restore, keep]);

  return restoredCount;
}
