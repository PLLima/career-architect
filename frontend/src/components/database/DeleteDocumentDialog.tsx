import type { ArchivedDocument } from '../../api/profileTypes';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { cleanName, documentTitle } from './documentBrowse';

interface DeleteDocumentDialogProps {
  doc: ArchivedDocument;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asks before a saved document is deleted, and says what goes and what stays. */
export function DeleteDocumentDialog({
  doc,
  busy,
  error,
  onConfirm,
  onCancel,
}: DeleteDocumentDialogProps) {
  const isLetter = doc.collection === 'coverLetters';
  const company = cleanName(doc.target_company);
  return (
    <ConfirmDialog
      title={`Delete this ${isLetter ? 'cover letter' : 'resume'}?`}
      confirmLabel={isLetter ? 'Delete Cover Letter' : 'Delete Resume'}
      busy={busy}
      error={error}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      “{documentTitle(doc)}”{company && ` (${company})`} is deleted for good
      {doc.pdf_url && ', and so is its published PDF'}.
      {doc.applications.length === 1 &&
        ' Its application stays, and says that the document was deleted.'}
      {doc.applications.length > 1 &&
        ' Its applications stay, and say that the document was deleted.'}
    </ConfirmDialog>
  );
}
