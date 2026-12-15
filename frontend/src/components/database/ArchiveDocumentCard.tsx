import { ExternalLink, FileText } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ArchivedDocument } from '../../api/profileTypes';
import { openViaTauriIfAvailable } from '../../utils/pdfLinks';

interface ArchiveDocumentCardProps {
  doc: ArchivedDocument;
  typeLabel: string;
  metaLine: string;
  previewUrl: string;
  previewFailed: boolean;
  onPreviewError: () => void;
  deleteControls: ReactNode;
}

export function ArchiveDocumentCard({
  doc,
  typeLabel,
  metaLine,
  previewUrl,
  previewFailed,
  onPreviewError,
  deleteControls,
}: ArchiveDocumentCardProps) {
  const showPreviewImg = Boolean(previewUrl) && !previewFailed;

  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-panel transition hover:border-accent/40">
      <button
        type="button"
        disabled={!doc.pdf_url}
        aria-label={`Open PDF preview for ${doc.target_role || doc.id}`}
        onClick={() => {
          if (doc.pdf_url) {
            void openViaTauriIfAvailable(doc.pdf_url);
          }
        }}
        className="group relative aspect-[1/1.35] w-full overflow-hidden border-b border-border-subtle bg-surface-elevated text-left disabled:cursor-default"
      >
        {showPreviewImg ? (
          <img
            src={previewUrl}
            alt={`Page 1 preview of ${doc.target_role || 'document'}`}
            loading="lazy"
            onError={onPreviewError}
            className="h-full w-full object-cover object-top transition duration-200 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-text-muted">
            <FileText className="h-9 w-9 text-accent/60" />
            <span className="text-xs font-medium text-text-secondary">
              {typeLabel || 'PDF Document'}
            </span>
            <span className="text-[11px] text-text-muted">
              {doc.pdf_url ? 'Preview unavailable offline' : 'No PDF attached'}
            </span>
          </div>
        )}
      </button>

      <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
        <div className="space-y-1.5">
          <h3 className="cursor-text select-text line-clamp-2 text-xs font-semibold text-text-primary">
            {doc.target_role || 'Untitled Document'}
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {doc.target_language && (
              <span className="cursor-text select-text rounded-full bg-surface-elevated px-2 py-0.5 font-mono text-[10px] uppercase text-text-secondary">
                {doc.target_language}
              </span>
            )}
            {typeLabel && (
              <span className="cursor-text select-text rounded-full border border-border-subtle px-2 py-0.5 text-[10px] font-medium text-text-secondary">
                {typeLabel}
              </span>
            )}
          </div>
          {metaLine && (
            <p className="cursor-text select-text text-[11px] text-text-muted">
              {metaLine}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border-subtle/70 pt-2.5">
          {doc.pdf_url ? (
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
          ) : (
            <span className="text-[11px] text-text-muted">No PDF URL</span>
          )}
          {deleteControls}
        </div>
      </div>
    </article>
  );
}
