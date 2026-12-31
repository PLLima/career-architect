import { useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { Digest, SearchSite } from '../../api/digestTypes';
import type { JobDigest } from '../../hooks/useJobDigest';
import { forgetDraft } from '../../hooks/useKeptDraft';
import { announce } from '../../utils/announce';
import { errorMessage } from '../../utils/errorMessage';
import { CopiedPageDialog } from './CopiedPageDialog';
import { PostingTextDialog } from './PostingTextDialog';
import { WantedDialog } from './WantedDialog';
import { DIGEST_DRAFT_KEY } from '../../utils/workKeys';

export type OpenDialog = { form: 'wanted' } | { form: 'page' } | { form: 'posting'; id: string };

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
  const [isSaving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const finish = (next: Digest, done: string) => {
    replace(next);
    forgetDraft(DIGEST_DRAFT_KEY);
    onClose();
    announce(done);
  };
  /** Saves a form; what was typed stays in it when that fails. */
  const save = async (work: () => Promise<Digest>, done: string) => {
    setSaving(true);
    setError(null);
    try {
      finish(await work(), done);
    } catch (err) {
      setError(errorMessage(err, 'The change could not be saved.'));
      setSaving(false);
    }
  };

  switch (open.form) {
    case 'wanted':
      return (
        <WantedDialog
          digest={digest}
          isSaving={isSaving}
          error={error}
          onSave={(settings) => void save(() => api.updateDigestSettings(settings), 'Saved.')}
          onClose={onClose}
        />
      );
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
