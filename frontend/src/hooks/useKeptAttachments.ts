import { useCallback, useEffect, useRef, useState } from 'react';
import { countOf } from '../utils/countOf';
import {
  type AttachmentOwner,
  type KeptAttachment,
  isKept,
  keepAttachments,
  loadKeptAttachments,
} from '../utils/keptAttachments';
import { noteChange } from '../utils/workAge';
import type { AttachmentList } from './useAttachmentList';
import { UNSAVED_DOCUMENTS_KEY } from '../utils/workKeys';

/** What a kept copy holds: another value means that it has to be written again. */
const contentOf = (items: readonly KeptAttachment[]): string =>
  JSON.stringify(
    items.map(({ id, phase, result, batchId }) => [id, phase === 'processed', result, batchId]),
  );

/** What came back, as a sentence names it. */
function partsOf(items: readonly KeptAttachment[]): string[] {
  const pages = items.filter(({ link }) => link).length;
  const files = items.length - pages;
  return [
    ...(files > 0 ? [countOf(files, 'attachment')] : []),
    ...(pages > 0 ? [`the text of ${countOf(pages, 'link')}`] : []),
  ];
}

const NOTHING: readonly string[] = [];

/**
 * Keeps a copy of the attached files and pages on this computer, and puts them back in `list`
 * when the app starts. Names what came back. Once `isFinished`, nothing would be missed, and
 * the copy is removed.
 */
export function useKeptAttachments(
  owner: AttachmentOwner,
  list: AttachmentList,
  isFinished = false,
): readonly string[] {
  const [restored, setRestored] = useState(NOTHING);
  const { items, restore } = list;
  const wanted = useRef<KeptAttachment[]>([]);
  // Nothing is written before the copy was read, which would replace it.
  const kept = useRef<string | null>(null);

  const keep = useCallback(() => {
    const content = contentOf(wanted.current);
    if (kept.current !== null && kept.current !== content) {
      kept.current = content;
      if (owner === 'studio') {
        noteChange(UNSAVED_DOCUMENTS_KEY);
      }
      void keepAttachments(owner, wanted.current);
    }
  }, [owner]);

  useEffect(() => {
    wanted.current = isFinished ? [] : items.filter(isKept);
    keep();
  }, [items, isFinished, keep]);

  useEffect(() => {
    let isCurrent = true;
    void loadKeptAttachments(owner).then((back) => {
      if (!isCurrent) {
        return;
      }
      kept.current = contentOf(back);
      if (back.length > 0) {
        restore(back);
        setRestored(partsOf(back));
      } else {
        keep();
      }
    });
    return () => {
      isCurrent = false;
    };
  }, [owner, restore, keep]);

  return restored;
}
