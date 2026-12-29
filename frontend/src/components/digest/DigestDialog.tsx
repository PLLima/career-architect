import { useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { Digest, DigestSource } from '../../api/digestTypes';
import type { JobDigest } from '../../hooks/useJobDigest';
import { forgetDraft } from '../../hooks/useKeptDraft';
import { announce } from '../../utils/announce';
import { errorMessage } from '../../utils/errorMessage';
import { type DigestForm } from '../../utils/unsavedForms';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { AddSourceDialog } from './AddSourceDialog';
import { CopiedPageDialog } from './CopiedPageDialog';
import { PostingTextDialog } from './PostingTextDialog';
import { WantedDialog } from './WantedDialog';
import { DIGEST_DRAFT_KEY } from '../../utils/workKeys';

export type OpenDialog =
  | { [Form in DigestForm]: { form: Form } }[DigestForm]
  | { form: 'page' }
  | { form: 'posting'; id: string }
  | { form: 'remove'; source: DigestSource };

interface DigestDialogProps extends Pick<JobDigest, 'replace' | 'replaceJob'> {
  api: StudioApiClient;
  digest: Digest;
  open: OpenDialog;
  onShowNew: () => void;
  onClose: () => void;
}

/** The dialog of the Job Digest that is open. */
export function DigestDialog({
  api,
  digest,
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
    case 'source':
      return (
        <AddSourceDialog
          api={api}
          sources={digest.sources}
          onAdded={(next) => finish(next, 'List added.')}
          onClose={onClose}
        />
      );
    case 'page':
      return (
        <CopiedPageDialog
          api={api}
          searches={digest.searches}
          replace={replace}
          onShowNew={onShowNew}
          onClose={onClose}
        />
      );
    case 'remove':
      return (
        <ConfirmDialog
          title="Remove this list?"
          confirmLabel="Remove List"
          busy={isSaving}
          onConfirm={() =>
            void save(() => api.removeDigestSource(open.source.key), 'List removed.')
          }
          onCancel={onClose}
        >
          {error ??
            `The app no longer reads “${open.source.name}”. Jobs that you saved or added to Applications stay.`}
        </ConfirmDialog>
      );
    case 'posting': {
      const job = digest.jobs.find(({ id }) => id === open.id);
      return (
        job && <PostingTextDialog api={api} job={job} replaceJob={replaceJob} onClose={onClose} />
      );
    }
  }
}
