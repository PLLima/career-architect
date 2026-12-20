import {
  FileText,
  LayoutGrid,
  List,
  Mail,
  Trash2,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useLocalSave } from '../../hooks/useLocalSave';
import { type LocalExportResult, hasArchivedPdf } from '../../utils/localExport';
import { DownloadAllButton, DownloadButton } from '../ui/DownloadButtons';
import { Lightbox } from '../ui/Lightbox';
import { LocalSaveNotice } from '../ui/LocalSaveNotice';
import { OpenLinkButton } from '../ui/OpenLinkButton';
import { SelectMenu } from '../ui/SelectMenu';
import { SortDirectionButton } from '../ui/SortDirectionButton';
import type {
  ArchivedDocument,
  DocumentArchiveCollection,
} from '../../api/profileTypes';
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  paginate,
} from '../../utils/pagination';
import { handleTabListKeys } from '../../utils/tabListKeys';
import { PaginationControls } from '../PaginationControls';
import { ArchiveDocumentCard } from './ArchiveDocumentCard';
import { ArchiveFilterBar } from './ArchiveFilterBar';
import {
  DEFAULT_ARCHIVE_FILTERS,
  RESUME_TYPE_OPTIONS,
  cleanArchiveField,
  collectDistinctValues,
  filterAndSortArchivedDocuments,
  getDocumentIsoDate,
  getDocumentTypeKey,
  getDocumentTypeLabel,
  hasActiveArchiveFilters,
  type ArchiveFilterState,
  type ArchiveSortField,
} from './archivedDocumentsFilter';

type ArchiveViewMode = 'list' | 'cards';

interface ArchivedDocumentsViewProps {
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
  /** One page as an image, and how many there are, for the enlarged view. */
  getPageUrl?: (collection: DocumentArchiveCollection, docId: string, page: number) => string;
  fetchPageCount?: (collection: DocumentArchiveCollection, docId: string) => Promise<number>;
  onDelete: (
    collection: DocumentArchiveCollection,
    docId: string,
  ) => Promise<void>;
  /** Saves documents to a folder the user picks; null when the picker is cancelled. */
  onSaveDocuments?: (docs: ArchivedDocument[]) => Promise<LocalExportResult | null>;
}

function buildMetadataLine(doc: ArchivedDocument): string {
  return [
    cleanArchiveField(doc.target_company),
    cleanArchiveField(doc.target_country),
    getDocumentIsoDate(doc),
  ]
    .filter(Boolean)
    .join(' • ');
}

export function ArchivedDocumentsView({
  resumes,
  coverLetters,
  loading,
  getPreviewUrl,
  getPdfUrl,
  getPageUrl,
  fetchPageCount,
  onDelete,
  onSaveDocuments,
}: ArchivedDocumentsViewProps) {
  const saving = useLocalSave();
  const [activeCollection, setActiveCollection] =
    useState<DocumentArchiveCollection>('resumes');
  const [viewMode, setViewMode] = useState<ArchiveViewMode>('list');
  const [filtersByTab, setFiltersByTab] = useState<
    Record<DocumentArchiveCollection, ArchiveFilterState>
  >({
    resumes: { ...DEFAULT_ARCHIVE_FILTERS },
    coverLetters: { ...DEFAULT_ARCHIVE_FILTERS },
  });
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [enlarged, setEnlarged] = useState<{ doc: ArchivedDocument; pageCount: number } | null>(
    null,
  );
  const resultsTopRef = useRef<HTMLDivElement | null>(null);

  const isResumeTab = activeCollection === 'resumes';
  const sourceDocs = isResumeTab ? resumes : coverLetters;
  const activeFilters = filtersByTab[activeCollection];

  const updateFilter = (patch: Partial<ArchiveFilterState>) => {
    setPage(1);
    setFiltersByTab((prev) => ({
      ...prev,
      [activeCollection]: { ...prev[activeCollection], ...patch },
    }));
  };

  const resetFilters = () => {
    setPage(1);
    setFiltersByTab((prev) => ({
      ...prev,
      [activeCollection]: {
        ...DEFAULT_ARCHIVE_FILTERS,
        sortBy: prev[activeCollection].sortBy,
        sortDir: prev[activeCollection].sortDir,
      },
    }));
  };

  const languageOptions = useMemo(
    () =>
      collectDistinctValues(sourceDocs, (d) => d.target_language.toLowerCase()),
    [sourceDocs],
  );
  const companyOptions = useMemo(
    () =>
      collectDistinctValues(sourceDocs, (d) =>
        cleanArchiveField(d.target_company),
      ),
    [sourceDocs],
  );
  const countryOptions = useMemo(
    () =>
      collectDistinctValues(sourceDocs, (d) =>
        cleanArchiveField(d.target_country),
      ),
    [sourceDocs],
  );
  const typeOptions = useMemo(() => {
    const known = new Set(RESUME_TYPE_OPTIONS.map((opt) => opt.value));
    const extras = collectDistinctValues(resumes, (d) => getDocumentTypeKey(d))
      .filter((key) => !known.has(key))
      .map((key) => ({
        value: key,
        label: getDocumentTypeLabel({
          ...resumes[0],
          template_used: key,
        }),
      }));
    return [...RESUME_TYPE_OPTIONS, ...extras];
  }, [resumes]);

  const visibleDocs = useMemo(
    () =>
      filterAndSortArchivedDocuments(sourceDocs, activeFilters, isResumeTab),
    [sourceDocs, activeFilters, isResumeTab],
  );

  const filtersActive = hasActiveArchiveFilters(activeFilters, isResumeTab);
  // Every document the tab and filters show, on every page, that has a PDF.
  const downloadableDocs = useMemo(() => visibleDocs.filter(hasArchivedPdf), [visibleDocs]);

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

  // Only one page of rows/cards (and their preview PNGs) is rendered at once.
  const pageSlice = useMemo(
    () => paginate(visibleDocs, page, pageSize),
    [visibleDocs, page, pageSize],
  );

  const switchCollection = (collection: DocumentArchiveCollection) => {
    setActiveCollection(collection);
    setConfirmKey(null);
    setPage(1);
  };

  const goToPage = (nextPage: number) => {
    setPage(nextPage);
    setConfirmKey(null);
    resultsTopRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  };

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

  const resolvePdfOpenUrl = (doc: ArchivedDocument): string => {
    if ((doc.pdf_url || doc.has_latex) && getPdfUrl) {
      return getPdfUrl(doc.collection, doc.id);
    }
    return doc.pdf_url || '';
  };

  const enlarge = async (doc: ArchivedDocument) => {
    setEnlarged({ doc, pageCount: 1 });
    try {
      const pageCount = (await fetchPageCount?.(doc.collection, doc.id)) ?? 1;
      setEnlarged((open) => (open?.doc === doc ? { doc, pageCount } : open));
    } catch {
      // Page 1 still shows; only the page buttons are missing.
    }
  };

  const renderDeleteControls = (doc: ArchivedDocument) => {
    const key = `${doc.collection}:${doc.id}`;
    const confirming = confirmKey === key;
    const deleting = busyKey === key;
    if (confirming) {
      return (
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
      );
    }
    return (
      <button
        type="button"
        aria-label={`Delete ${doc.target_role || doc.id}`}
        onClick={() => setConfirmKey(key)}
        className="rounded-lg border border-border-subtle bg-surface-elevated p-1.5 text-text-muted hover:border-red-500/40 hover:text-danger"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-3">
        <div>
          <h2 className="cursor-text select-text text-base font-semibold text-text-primary">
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
          <div
            role="group"
            aria-label="Archive display layout"
            className="inline-flex rounded-lg border border-border-subtle bg-surface-elevated p-0.5"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                viewMode === 'list'
                  ? 'bg-accent text-white shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              List
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'cards'}
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                viewMode === 'cards'
                  ? 'bg-accent text-white shadow-xs'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Cards
            </button>
          </div>
        </div>
      </div>

      <LocalSaveNotice result={saving.result} error={saving.error} onDismiss={saving.dismiss} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Document collection tabs"
          onKeyDown={handleTabListKeys}
          className="inline-flex rounded-xl border border-border-subtle bg-surface-panel p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={isResumeTab}
            tabIndex={isResumeTab ? 0 : -1}
            onClick={() => switchCollection('resumes')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              isResumeTab
                ? 'bg-accent text-white shadow-xs'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Resumes &amp; CVs
            <span
              className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                isResumeTab
                  ? 'bg-white/20 text-white'
                  : 'bg-surface-elevated text-text-muted'
              }`}
            >
              {resumes.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!isResumeTab}
            tabIndex={isResumeTab ? -1 : 0}
            onClick={() => switchCollection('coverLetters')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              !isResumeTab
                ? 'bg-accent text-white shadow-xs'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            <Mail className="h-3.5 w-3.5" />
            Cover Letters
            <span
              className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                !isResumeTab
                  ? 'bg-white/20 text-white'
                  : 'bg-surface-elevated text-text-muted'
              }`}
            >
              {coverLetters.length}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="archive-sort-by"
            className="cursor-text select-text text-xs font-medium text-text-muted"
          >
            Sort by
          </label>
          <SelectMenu<ArchiveSortField>
            id="archive-sort-by"
            ariaLabel="Sort documents by"
            variant="toolbar"
            className="h-8 w-36"
            value={activeFilters.sortBy}
            onChange={(sortBy) => updateFilter({ sortBy })}
            options={[
              { value: 'date', label: 'Date' },
              { value: 'language', label: 'Language' },
              ...(isResumeTab ? [{ value: 'type' as const, label: 'Type' }] : []),
              { value: 'company', label: 'Enterprise' },
              { value: 'country', label: 'Country' },
            ]}
          />
          <SortDirectionButton
            direction={activeFilters.sortDir}
            onToggle={() =>
              updateFilter({ sortDir: activeFilters.sortDir === 'asc' ? 'desc' : 'asc' })
            }
          />
        </div>
      </div>

      <div ref={resultsTopRef} aria-hidden="true" />
      <ArchiveFilterBar
        isResumeTab={isResumeTab}
        filters={activeFilters}
        languageOptions={languageOptions}
        typeOptions={typeOptions}
        companyOptions={companyOptions}
        countryOptions={countryOptions}
        visibleCount={visibleDocs.length}
        totalCount={sourceDocs.length}
        filtersActive={filtersActive}
        onUpdate={updateFilter}
        onReset={resetFilters}
      />

      {loading ? (
        <p className="text-xs text-text-muted">Loading archived documents...</p>
      ) : visibleDocs.length === 0 ? (
        <p className="cursor-text select-text rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted">
          {sourceDocs.length === 0
            ? isResumeTab
              ? 'No saved resumes yet.'
              : 'No saved cover letters yet.'
            : 'No documents match the current filters.'}
        </p>
      ) : viewMode === 'list' ? (
        <div className="space-y-2" data-testid="archive-list-view">
          {pageSlice.items.map((doc) => {
            const key = `${doc.collection}:${doc.id}`;
            const typeLabel = getDocumentTypeLabel(doc);
            const metaLine = buildMetadataLine(doc);
            return (
              <div
                key={key}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface-panel p-3.5 transition hover:border-accent/40"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-accent" />
                    <span className="cursor-text select-text text-xs font-semibold text-text-primary">
                      {doc.target_role || 'Untitled Document'}
                    </span>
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

                <div className="flex items-center gap-2">
                  {resolvePdfOpenUrl(doc) && (
                    <OpenLinkButton
                      href={resolvePdfOpenUrl(doc)}
                      label="Open PDF"
                      subject={doc.target_role || 'document'}
                    />
                  )}
                  {renderDownloadControl(doc)}
                  {renderDeleteControls(doc)}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div
          data-testid="archive-cards-view"
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
        >
          {pageSlice.items.map((doc) => {
            const key = `${doc.collection}:${doc.id}`;
            const canPreview = Boolean(doc.pdf_url || doc.has_latex);
            const previewUrl =
              canPreview && getPreviewUrl
                ? getPreviewUrl(doc.collection, doc.id)
                : '';
            return (
              <ArchiveDocumentCard
                key={key}
                doc={doc}
                typeLabel={getDocumentTypeLabel(doc)}
                metaLine={buildMetadataLine(doc)}
                previewUrl={previewUrl}
                pdfOpenUrl={resolvePdfOpenUrl(doc)}
                onEnlarge={() => void enlarge(doc)}
                downloadControl={renderDownloadControl(doc)}
                deleteControls={renderDeleteControls(doc)}
              />
            );
          })}
        </div>
      )}

      {!loading && visibleDocs.length > PAGE_SIZE_OPTIONS[0] && (
        <PaginationControls
          label={isResumeTab ? 'Resumes pages' : 'Cover letters pages'}
          page={pageSlice.page}
          pageCount={pageSlice.pageCount}
          pageSize={pageSize}
          firstIndex={pageSlice.firstIndex}
          lastIndex={pageSlice.lastIndex}
          total={pageSlice.total}
          itemNoun={isResumeTab ? 'resumes' : 'cover letters'}
          onPageChange={goToPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}

      {enlarged && (
        <Lightbox
          title={enlarged.doc.target_role || 'Untitled Document'}
          pageCount={enlarged.pageCount}
          pdfUrl={
            hasArchivedPdf(enlarged.doc)
              ? getPdfUrl?.(enlarged.doc.collection, enlarged.doc.id)
              : undefined
          }
          pageSrc={(page) =>
            getPageUrl?.(enlarged.doc.collection, enlarged.doc.id, page) ??
            getPreviewUrl?.(enlarged.doc.collection, enlarged.doc.id) ??
            ''
          }
          onClose={() => setEnlarged(null)}
        />
      )}
    </div>
  );
}
