import { FileText, LayoutGrid, List, Mail, Trash2 } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { useBrowse } from '../../hooks/useBrowse';
import { useFocusWhenGone } from '../../hooks/useFocusWhenGone';
import { useLocalSave } from '../../hooks/useLocalSave';
import { type LocalExportResult, hasArchivedPdf } from '../../utils/localExport';
import { BrowseBar } from '../ui/BrowseBar';
import { deleteHoverClass, iconButtonClass } from '../ui/dialogButtons';
import { DownloadAllButton, DownloadButton } from '../ui/DownloadButtons';
import { LayoutToggle, type LayoutOption } from '../ui/LayoutToggle';
import { DocumentLightbox } from '../ui/DocumentLightbox';
import { LocalSaveNotice } from '../ui/LocalSaveNotice';
import { SegmentedTabs, TabPanel } from '../ui/SegmentedTabs';
import { SortControls } from '../ui/SortControls';
import type {
  ArchivedDocument,
  DocumentArchiveCollection,
} from '../../api/profileTypes';
import { errorMessage } from '../../utils/errorMessage';
import { PAGE_SIZE_OPTIONS } from '../../utils/pagination';
import { PaginationControls } from '../PaginationControls';
import { ArchiveDocumentCard } from './ArchiveDocumentCard';
import { DeleteDocumentDialog } from './DeleteDocumentDialog';
import { DOCUMENT_BROWSE, documentText, documentTitle } from './documentBrowse';
import { DocumentRow } from './DocumentRow';

type ArchiveViewMode = 'list' | 'cards';

const ARCHIVE_LAYOUTS: readonly LayoutOption<ArchiveViewMode>[] = [
  { value: 'list', label: 'List', icon: List },
  { value: 'cards', label: 'Cards', icon: LayoutGrid },
];

interface ArchivedDocumentsViewProps {
  /** The section open first. */
  initialCollection?: DocumentArchiveCollection;
  resumes: ArchivedDocument[];
  coverLetters: ArchivedDocument[];
  loading: boolean;
  getPreviewUrl?: (
    collection: DocumentArchiveCollection,
    docId: string,
  ) => string;
  getPdfUrl?: (
    collection: DocumentArchiveCollection,
    docId: string,
  ) => string;
  /** What "Open PDF" opens; `getPdfUrl` is the local copy the enlarged view reads. */
  getOpenUrl?: (
    collection: DocumentArchiveCollection,
    docId: string,
  ) => string;
  /** One page as an image, and how many there are, for the enlarged view. */
  /** The picture of a page, with the dots per inch that it is shown with. */
  getPageUrl?: (
    collection: DocumentArchiveCollection,
    docId: string,
    page: number,
    dpi: number,
  ) => string;
  fetchPageCount?: (collection: DocumentArchiveCollection, docId: string) => Promise<number>;
  /** Rejects when the document is still there. */
  onDelete: (
    collection: DocumentArchiveCollection,
    docId: string,
  ) => Promise<void>;
  /** Saves documents to a folder the user picks; null when the picker is cancelled. */
  onSaveDocuments?: (docs: ArchivedDocument[]) => Promise<LocalExportResult | null>;
}

export function ArchivedDocumentsView({
  initialCollection = 'resumes',
  resumes,
  coverLetters,
  loading,
  getPreviewUrl,
  getPdfUrl,
  getOpenUrl,
  getPageUrl,
  fetchPageCount,
  onDelete,
  onSaveDocuments,
}: ArchivedDocumentsViewProps) {
  const saving = useLocalSave();
  const [activeCollection, setActiveCollection] =
    useState<DocumentArchiveCollection>(initialCollection);
  const [viewMode, setViewMode] = useState<ArchiveViewMode>('list');
  const [toDelete, setToDelete] = useState<ArchivedDocument | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  // The button that asked is gone with its document.
  useFocusWhenGone(toDelete !== null, headingRef);
  const [enlarged, setEnlarged] = useState<{ doc: ArchivedDocument; pageCount: number } | null>(
    null,
  );
  const resultsTopRef = useRef<HTMLDivElement | null>(null);

  const tabsId = useId();
  const isResumeTab = activeCollection === 'resumes';
  const sourceDocs = isResumeTab ? resumes : coverLetters;
  const itemNoun = isResumeTab ? 'resumes' : 'cover letters';
  const shared = { config: DOCUMENT_BROWSE, ctx: null, searchText: documentText };
  // Each tab keeps its own search, filters and order.
  const browseResumes = useBrowse({ ...shared, items: resumes });
  const browseLetters = useBrowse({ ...shared, items: coverLetters });
  const { pageItems, visible, sortProps, barProps, paginationProps } = isResumeTab
    ? browseResumes
    : browseLetters;

  // Every document the tab and filters show, on every page, that has a PDF.
  const downloadableDocs = useMemo(() => visible.filter(hasArchivedPdf), [visible]);

  const renderDownloadControl = (doc: ArchivedDocument) => {
    if (!onSaveDocuments || !hasArchivedPdf(doc)) {
      return null;
    }
    const key = `${doc.collection}:${doc.id}`;
    return (
      <DownloadButton
        subject={doc.target_role || 'document'}
        busy={saving.busyKey === key}
        disabled={saving.busyKey !== null}
        onClick={() => void saving.save(key, () => onSaveDocuments([doc]))}
      />
    );
  };

  const switchCollection = (collection: DocumentArchiveCollection) => {
    setActiveCollection(collection);
    // Only one page of rows or cards, and their pictures, is there at once.
    (collection === 'resumes' ? browseResumes : browseLetters).paginationProps.onPageChange(1);
  };

  const goToPage = (nextPage: number) => {
    paginationProps.onPageChange(nextPage);
    resultsTopRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  };

  const handleDelete = async (doc: ArchivedDocument) => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await onDelete(doc.collection, doc.id);
      setToDelete(null);
    } catch (err) {
      setDeleteError(errorMessage(err, 'The document could not be deleted.'));
    } finally {
      setDeleting(false);
    }
  };

  const resolvePdfOpenUrl = (doc: ArchivedDocument): string => {
    if (hasArchivedPdf(doc) && getOpenUrl) {
      return getOpenUrl(doc.collection, doc.id);
    }
    return doc.pdf_url || '';
  };

  /** The picture of its first page; empty for a document without a PDF or its source. */
  const previewOf = (doc: ArchivedDocument): string =>
    doc.pdf_url || doc.has_latex ? (getPreviewUrl?.(doc.collection, doc.id) ?? '') : '';

  const enlarge = async (doc: ArchivedDocument) => {
    setEnlarged({ doc, pageCount: 1 });
    try {
      const pageCount = (await fetchPageCount?.(doc.collection, doc.id)) ?? 1;
      setEnlarged((open) => (open?.doc === doc ? { doc, pageCount } : open));
    } catch {
      // Page 1 still shows; only the page buttons are missing.
    }
  };

  const renderControls = (doc: ArchivedDocument) => (
    <>
      {renderDownloadControl(doc)}
      <button
        type="button"
        aria-label={`Delete ${doc.target_role || doc.id}`}
        title={`Delete ${doc.target_role || doc.id}`}
        onClick={() => {
          setDeleteError(null);
          setToDelete(doc);
        }}
        className={`${iconButtonClass} ${deleteHoverClass}`}
      >
        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
      </button>
    </>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-3">
        <div>
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="cursor-text select-text text-base font-semibold text-text-primary"
          >
            Saved Documents Archive
          </h2>
          <p className="cursor-text select-text text-xs text-text-muted">
            Every resume and cover letter you have saved. Deleting one also
            removes its published PDF.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onSaveDocuments && (
            <DownloadAllButton
              count={downloadableDocs.length}
              busy={saving.busyKey === 'all'}
              disabled={saving.busyKey !== null}
              onClick={() => void saving.save('all', () => onSaveDocuments(downloadableDocs))}
            />
          )}
          <LayoutToggle
            label="Archive display layout"
            options={ARCHIVE_LAYOUTS}
            value={viewMode}
            onChange={setViewMode}
          />
        </div>
      </div>

      <LocalSaveNotice result={saving.result} error={saving.error} onDismiss={saving.dismiss} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs<DocumentArchiveCollection>
          label="Document collection tabs"
          idBase={tabsId}
          value={activeCollection}
          onChange={switchCollection}
          tabs={[
            { value: 'resumes', label: 'Resumes & CVs', icon: FileText, count: resumes.length },
            { value: 'coverLetters', label: 'Cover Letters', icon: Mail, count: coverLetters.length },
          ]}
        />

        <SortControls {...sortProps} />
      </div>

      <TabPanel idBase={tabsId} value={activeCollection} className="space-y-4">
        <div ref={resultsTopRef} aria-hidden="true" />
        <BrowseBar key={activeCollection} itemNoun={itemNoun} {...barProps} />

        {loading ? (
          <p className="text-xs text-text-muted">Loading archived documents...</p>
        ) : visible.length === 0 ? (
          <p className="cursor-text select-text rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted">
            {sourceDocs.length === 0
              ? isResumeTab
                ? 'No saved resumes yet.'
                : 'No saved cover letters yet.'
              : 'No documents match the current filters.'}
          </p>
        ) : viewMode === 'list' ? (
          <div className="space-y-2.5" data-testid="archive-list-view">
            {pageItems.map((doc) => (
              <DocumentRow
                key={doc.id}
                doc={doc}
                pdfOpenUrl={resolvePdfOpenUrl(doc)}
                onPreview={previewOf(doc) ? () => void enlarge(doc) : undefined}
                controls={renderControls(doc)}
              />
            ))}
          </div>
        ) : (
          <div
            data-testid="archive-cards-view"
            className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-4"
          >
            {pageItems.map((doc) => (
              <ArchiveDocumentCard
                key={doc.id}
                doc={doc}
                previewUrl={previewOf(doc)}
                pdfOpenUrl={resolvePdfOpenUrl(doc)}
                onEnlarge={() => void enlarge(doc)}
                controls={renderControls(doc)}
              />
            ))}
          </div>
        )}

        {!loading && visible.length > PAGE_SIZE_OPTIONS[0] && (
          <PaginationControls
            label={isResumeTab ? 'Resumes pages' : 'Cover letters pages'}
            itemNoun={itemNoun}
            {...paginationProps}
            onPageChange={goToPage}
          />
        )}
      </TabPanel>

      {toDelete && (
        <DeleteDocumentDialog
          doc={toDelete}
          busy={deleting}
          error={deleteError}
          onConfirm={() => void handleDelete(toDelete)}
          onCancel={() => setToDelete(null)}
        />
      )}

      {enlarged && (
        <DocumentLightbox
          title={documentTitle(enlarged.doc)}
          pageCount={enlarged.pageCount}
          pdfUrl={
            hasArchivedPdf(enlarged.doc)
              ? getPdfUrl?.(enlarged.doc.collection, enlarged.doc.id)
              : undefined
          }
          pageSrc={(page, dpi) =>
            getPageUrl?.(enlarged.doc.collection, enlarged.doc.id, page, dpi) ??
            getPreviewUrl?.(enlarged.doc.collection, enlarged.doc.id) ??
            ''
          }
          onClose={() => setEnlarged(null)}
        />
      )}
    </div>
  );
}
