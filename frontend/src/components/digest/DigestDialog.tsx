import type { StudioApiClient } from '../../api/client';
import type { Digest, SearchSite } from '../../api/digestTypes';
import type { JobDigest } from '../../hooks/useJobDigest';
import { CopiedPageDialog } from './CopiedPageDialog';
import { PostingTextDialog } from './PostingTextDialog';

export type OpenDialog = { form: 'page' } | { form: 'posting'; id: string };

interface DigestDialogProps extends Pick<JobDigest, 'replace' | 'replaceJob'> {
  api: StudioApiClient;
  digest: Digest;
  sites: readonly SearchSite[];
  open: OpenDialog;
  onShowNew: () => void;
  onClose: () => void;
}

/** The dialog of the Job Digest that is open. */
export function DigestDialog({
  api,
  digest,
  sites,
  open,
  replace,
  replaceJob,
  onShowNew,
  onClose,
}: DigestDialogProps) {
  switch (open.form) {
    case 'page':
      return (
        <CopiedPageDialog
          api={api}
          sites={sites}
          replace={replace}
          onShowNew={onShowNew}
          onClose={onClose}
        />
      );
    case 'posting': {
      const job = digest.jobs.find(({ id }) => id === open.id);
      return (
        job && <PostingTextDialog api={api} job={job} replaceJob={replaceJob} onClose={onClose} />
      );
    }
  }
}
