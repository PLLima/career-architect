import { FileText, RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ArchivedDocument } from '../../api/profileTypes';
import { languageName } from '../../utils/languageNames';
import { StatusPill } from '../applications/StatusPill';
import { OpenLinkButton } from '../ui/OpenLinkButton';

interface ArchiveDocumentCardProps {
  doc: ArchivedDocument;
  typeLabel: string;
  metaLine: string;
  previewUrl: string;
  pdfOpenUrl: string;
  onEnlarge: () => void;
  /** The download button, when the document has a PDF. */
  downloadControl?: ReactNode;
  deleteControls: ReactNode;
}

export function ArchiveDocumentCard({
  doc,
  typeLabel,
  metaLine,
  previewUrl,
  pdfOpenUrl,
  onEnlarge,
  downloadControl,
  deleteControls,
}: ArchiveDocumentCardProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState(
    () => typeof IntersectionObserver === 'undefined',
  );
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (inView || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }
    const node = cardRef.current;
    if (!node) {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '250px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [inView]);

  const effectivePreviewSrc =
    previewUrl && inView
      ? retryCount > 0
        ? `${previewUrl}?r=${retryCount}`
        : previewUrl
      : '';

  const handleRetry = (e: React.MouseEvent) => {
    e.stopPropagation();
    setFailed(false);
    setLoaded(false);
    setRetryCount((prev) => prev + 1);
  };

  return (
    <article
      ref={cardRef}
      className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-panel transition hover:border-accent/40"
    >
      <div className="group relative aspect-[1/1.35] w-full overflow-hidden border-b border-border-subtle bg-surface-elevated">
        {effectivePreviewSrc && !failed ? (
          <button
            type="button"
            aria-label={`Enlarge ${doc.target_role || 'document'}`}
            onClick={onEnlarge}
            className="relative h-full w-full cursor-zoom-in text-left"
          >
            {!loaded && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface-elevated p-4 text-center text-text-muted">
                <FileText className="h-7 w-7 animate-pulse text-accent/50" />
                <span className="cursor-default select-none text-[11px] text-text-muted">
                  Rendering preview...
                </span>
              </div>
            )}
            <img
              src={effectivePreviewSrc}
              alt={`Page 1 preview of ${doc.target_role || 'document'}`}
              loading="lazy"
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
              className={`h-full w-full object-cover object-top transition duration-200 group-hover:scale-[1.02] ${
                loaded ? 'opacity-100' : 'opacity-0'
              }`}
            />
          </button>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-text-muted">
            <FileText className="h-9 w-9 text-accent/60" />
            <span className="cursor-text select-text text-xs font-medium text-text-secondary">
              {typeLabel || 'PDF Document'}
            </span>
            <span className="cursor-text select-text text-[11px] text-text-muted">
              {previewUrl
                ? failed
                  ? 'Preview unavailable'
                  : 'Scroll to load preview'
                : 'No PDF attached'}
            </span>
            {failed && previewUrl && (
              <button
                type="button"
                onClick={handleRetry}
                className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded-md border border-border-subtle bg-surface-panel px-2 py-1 text-[11px] font-medium text-text-primary hover:border-accent hover:text-accent"
              >
                <RefreshCw className="h-3 w-3" />
                Retry preview
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col justify-between gap-2.5 p-3.5">
        <div className="space-y-1.5">
          <h3 className="cursor-text select-text line-clamp-2 text-xs font-semibold text-text-primary">
            {doc.target_role || 'Untitled Document'}
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {doc.target_language && (
              <span className="cursor-text select-text rounded-full bg-surface-elevated px-2 py-0.5 text-[10px] font-medium text-text-secondary">
                {languageName(doc.target_language)}
              </span>
            )}
            {typeLabel && (
              <span className="cursor-text select-text rounded-full border border-border-subtle px-2 py-0.5 text-[10px] font-medium text-text-secondary">
                {typeLabel}
              </span>
            )}
            {doc.applications.map((application) => (
              <StatusPill key={application.id} status={application} />
            ))}
          </div>
          {metaLine && (
            <p className="cursor-text select-text text-[11px] text-text-muted">
              {metaLine}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border-subtle/70 pt-2.5">
          {pdfOpenUrl ? (
            <OpenLinkButton
              href={pdfOpenUrl}
              label="Open PDF"
              subject={doc.target_role || 'document'}
            />
          ) : (
            <span className="cursor-text select-text text-[11px] text-text-muted">
              No PDF URL
            </span>
          )}
          <span className="flex items-center gap-1.5">
            {downloadControl}
            {deleteControls}
          </span>
        </div>
      </div>
    </article>
  );
}
