import { ExternalLink, FileText, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type {
  ArchivedDocument,
  DocumentArchiveCollection,
} from '../../api/profileTypes';
import { openViaTauriIfAvailable } from '../../utils/pdfLinks';

interface ArchivedDocumentsViewProps {
  resumes: ArchivedDocument[];
  coverLetters: ArchivedDocument[];
  loading: boolean;
  onDelete: (
    collection: DocumentArchiveCollection,
    docId: string,
  ) => Promise<void>;
}

export function ArchivedDocumentsView({
  resumes,
  coverLetters,
  loading,
  onDelete,
}: ArchivedDocumentsViewProps) {
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const handleConfirmDelete = async (doc: ArchivedDocument) => {
    const key = `${doc.collection}:${doc.id}`;
    setBusyKey(key);
    try {
      await onDelete(doc.collection, doc.id);
      setConfirmKey(null);
    } finally {
      setBusyKey(null);
    }
  };

  const renderGroup = (
    heading: string,
    docs: ArchivedDocument[],
    emptyLabel: string,
  ) => (
    <section className="space-y-2.5">
      <h3 className="cursor-text select-text text-xs font-semibold uppercase tracking-wide text-text-muted">
        {heading} ({docs.length})
      </h3>
      {docs.length === 0 ? (
        <p className="cursor-text select-text rounded-xl border border-dashed border-border-subtle p-4 text-xs text-text-muted">
          {emptyLabel}
        </p>
      ) : (
        <div className="space-y-2">
          {docs.map((doc) => {
            const key = `${doc.collection}:${doc.id}`;
            const confirming = confirmKey === key;
            const deleting = busyKey === key;
            return (
              <div
                key={key}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface-panel p-3.5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-accent" />
                    <span className="cursor-text select-text text-xs font-semibold text-text-primary">
                      {doc.target_role || 'Untitled Document'}
                    </span>
                    {doc.target_language && (
                      <span className="rounded-full bg-surface-elevated px-2 py-0.5 font-mono text-[10px] uppercase text-text-secondary">
                        {doc.target_language}
                      </span>
                    )}
                    {doc.template_used && (
                      <span className="rounded-full border border-border-subtle px-2 py-0.5 font-mono text-[10px] text-text-muted">
                        {doc.template_used}
                      </span>
                    )}
                  </div>
                  <p className="cursor-text select-text text-[11px] text-text-muted">
                    {[doc.target_company, doc.target_country, doc.generated_at.slice(0, 10)]
                      .filter(Boolean)
                      .join(' • ')}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {doc.pdf_url && (
                    <a
                      href={doc.pdf_url}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => {
                        e.preventDefault();
                        void openViaTauriIfAvailable(doc.pdf_url);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1 text-[11px] font-medium text-text-primary hover:border-accent hover:text-accent"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Open PDF
                    </a>
                  )}
                  {confirming ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={deleting}
                        onClick={() => void handleConfirmDelete(doc)}
                        className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                      >
                        {deleting ? 'Deleting...' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmKey(null)}
                        className="rounded-lg border border-border-subtle px-2 py-1 text-[11px] text-text-secondary"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-label={`Delete ${doc.target_role || doc.id}`}
                      onClick={() => setConfirmKey(key)}
                      className="rounded-lg border border-border-subtle bg-surface-elevated p-1.5 text-text-muted hover:border-red-500/40 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-6">
      <div className="border-b border-border-subtle pb-3">
        <h2 className="cursor-text select-text text-base font-semibold text-text-primary">
          Saved Documents Archive
        </h2>
        <p className="cursor-text select-text text-xs text-text-muted">
          Persisted MongoDB records in `resumes` and `coverLetters`. Deleting a record also removes its Cloudinary PDF when configured.
        </p>
      </div>
      {loading ? (
        <p className="text-xs text-text-muted">Loading archived documents...</p>
      ) : (
        <>
          {renderGroup(
            'Resumes Collection',
            resumes,
            'No saved resumes found in MongoDB.',
          )}
          {renderGroup(
            'Cover Letters Collection',
            coverLetters,
            'No saved cover letters found in MongoDB.',
          )}
        </>
      )}
    </div>
  );
}
