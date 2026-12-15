import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  FileText,
  LayoutGrid,
  List,
  Mail,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import type {
  ArchivedDocument,
  DocumentArchiveCollection,
} from '../../api/profileTypes';
import { openViaTauriIfAvailable } from '../../utils/pdfLinks';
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
  onDelete: (
    collection: DocumentArchiveCollection,
    docId: string,
  ) => Promise<void>;
}

const FILTER_CONTROL_CLASS =
  'h-8 w-full rounded-lg border border-border-subtle bg-surface-base px-2 text-xs text-text-primary outline-none focus:border-accent';

export function ArchivedDocumentsView({
  resumes,
  coverLetters,
  loading,
  getPreviewUrl,
  onDelete,
}: ArchivedDocumentsViewProps) {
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
  const [failedPreviewKeys, setFailedPreviewKeys] = useState<Set<string>>(
    () => new Set(),
  );

  const isResumeTab = activeCollection === 'resumes';
  const sourceDocs = isResumeTab ? resumes : coverLetters;
  const activeFilters = filtersByTab[activeCollection];

  const updateFilter = (patch: Partial<ArchiveFilterState>) => {
    setFiltersByTab((prev) => ({
      ...prev,
      [activeCollection]: { ...prev[activeCollection], ...patch },
    }));
  };

  const resetFilters = () => {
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
    () => collectDistinctValues(sourceDocs, (d) => cleanArchiveField(d.target_company)),
    [sourceDocs],
  );
  const countryOptions = useMemo(
    () => collectDistinctValues(sourceDocs, (d) => cleanArchiveField(d.target_country)),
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

  const markPreviewFailed = (key: string) => {
    setFailedPreviewKeys((prev) => {
      if (prev.has(key)) {
        return prev;
      }
      const next = new Set(prev);
      next.add(key);
      return next;
    });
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
        className="rounded-lg border border-border-subtle bg-surface-elevated p-1.5 text-text-muted hover:border-red-500/40 hover:text-red-500"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    );
  };

  const renderMetadataLine = (doc: ArchivedDocument) => {
    const parts = [
      cleanArchiveField(doc.target_company),
      cleanArchiveField(doc.target_country),
      getDocumentIsoDate(doc),
    ].filter(Boolean);
    return parts.join(' • ');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-3">
        <div>
          <h2 className="cursor-text select-text text-base font-semibold text-text-primary">
            Saved Documents Archive
          </h2>
          <p className="cursor-text select-text text-xs text-text-muted">
            Persisted MongoDB records in `resumes` and `coverLetters`. Deleting
            a record also removes its Cloudinary PDF when configured.
          </p>
        </div>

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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Document collection tabs"
          className="inline-flex rounded-xl border border-border-subtle bg-surface-panel p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={isResumeTab}
            onClick={() => {
              setActiveCollection('resumes');
              setConfirmKey(null);
            }}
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
            onClick={() => {
              setActiveCollection('coverLetters');
              setConfirmKey(null);
            }}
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
            className="text-xs font-medium text-text-muted"
          >
            Sort by
          </label>
          <select
            id="archive-sort-by"
            aria-label="Sort documents by"
            value={activeFilters.sortBy}
            onChange={(e) =>
              updateFilter({ sortBy: e.target.value as ArchiveSortField })
            }
            className="h-8 rounded-lg border border-border-subtle bg-surface-panel px-2 text-xs text-text-primary outline-none focus:border-accent"
          >
            <option value="date">Date</option>
            <option value="language">Language</option>
            {isResumeTab && <option value="type">Type</option>}
            <option value="company">Enterprise</option>
            <option value="country">Country</option>
          </select>
          <button
            type="button"
            aria-label={
              activeFilters.sortDir === 'asc'
                ? 'Sort ascending (switch to descending)'
                : 'Sort descending (switch to ascending)'
            }
            onClick={() =>
              updateFilter({
                sortDir: activeFilters.sortDir === 'asc' ? 'desc' : 'asc',
              })
            }
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border-subtle bg-surface-panel px-2.5 text-xs font-medium text-text-secondary transition hover:border-accent hover:text-text-primary"
          >
            {activeFilters.sortDir === 'asc' ? (
              <>
                <ArrowUp className="h-3.5 w-3.5" />
                Asc
              </>
            ) : (
              <>
                <ArrowDown className="h-3.5 w-3.5" />
                Desc
              </>
            )}
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-border-subtle bg-surface-panel p-3">
        <div
          className={`grid grid-cols-1 items-end gap-2.5 sm:grid-cols-2 ${
            isResumeTab ? 'lg:grid-cols-6' : 'lg:grid-cols-5'
          }`}
        >
          <div className="space-y-1">
            <label
              htmlFor="archive-filter-lang"
              className="block text-[11px] font-medium text-text-muted"
            >
              Language
            </label>
            <select
              id="archive-filter-lang"
              value={activeFilters.language}
              onChange={(e) => updateFilter({ language: e.target.value })}
              className={FILTER_CONTROL_CLASS}
            >
              <option value="">All languages</option>
              {languageOptions.map((lang) => (
                <option key={lang} value={lang}>
                  {lang.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          {isResumeTab && (
            <div className="space-y-1">
              <label
                htmlFor="archive-filter-type"
                className="block text-[11px] font-medium text-text-muted"
              >
                Type
              </label>
              <select
                id="archive-filter-type"
                value={activeFilters.templateType}
                onChange={(e) => updateFilter({ templateType: e.target.value })}
                className={FILTER_CONTROL_CLASS}
              >
                <option value="">All types</option>
                {typeOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-1">
            <label
              htmlFor="archive-filter-company"
              className="block text-[11px] font-medium text-text-muted"
            >
              Enterprise
            </label>
            <select
              id="archive-filter-company"
              value={activeFilters.company}
              onChange={(e) => updateFilter({ company: e.target.value })}
              className={FILTER_CONTROL_CLASS}
            >
              <option value="">All enterprises</option>
              {companyOptions.map((company) => (
                <option key={company} value={company}>
                  {company}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="archive-filter-country"
              className="block text-[11px] font-medium text-text-muted"
            >
              Country
            </label>
            <select
              id="archive-filter-country"
              value={activeFilters.country}
              onChange={(e) => updateFilter({ country: e.target.value })}
              className={FILTER_CONTROL_CLASS}
            >
              <option value="">All countries</option>
              {countryOptions.map((country) => (
                <option key={country} value={country}>
                  {country}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="archive-filter-from"
              className="block text-[11px] font-medium text-text-muted"
            >
              From Date
            </label>
            <input
              id="archive-filter-from"
              type="date"
              value={activeFilters.dateFrom}
              onChange={(e) => updateFilter({ dateFrom: e.target.value })}
              className={`${FILTER_CONTROL_CLASS} font-mono`}
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="archive-filter-to"
              className="block text-[11px] font-medium text-text-muted"
            >
              To Date
            </label>
            <input
              id="archive-filter-to"
              type="date"
              value={activeFilters.dateTo}
              onChange={(e) => updateFilter({ dateTo: e.target.value })}
              className={`${FILTER_CONTROL_CLASS} font-mono`}
            />
          </div>
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-text-muted">
          <span className="cursor-text select-text">
            Showing {visibleDocs.length} of {sourceDocs.length}{' '}
            {isResumeTab ? 'resume(s)' : 'cover letter(s)'}
          </span>
          {filtersActive && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface-elevated px-2 py-0.5 font-medium text-text-secondary hover:border-accent hover:text-accent"
            >
              <RotateCcw className="h-3 w-3" />
              Clear filters
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <p className="text-xs text-text-muted">Loading archived documents...</p>
      ) : visibleDocs.length === 0 ? (
        <p className="cursor-text select-text rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted">
          {sourceDocs.length === 0
            ? isResumeTab
              ? 'No saved resumes found in MongoDB.'
              : 'No saved cover letters found in MongoDB.'
            : 'No documents match the current filters.'}
        </p>
      ) : viewMode === 'list' ? (
        <div className="space-y-2" data-testid="archive-list-view">
          {visibleDocs.map((doc) => {
            const key = `${doc.collection}:${doc.id}`;
            const typeLabel = getDocumentTypeLabel(doc);
            const metaLine = renderMetadataLine(doc);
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
          {visibleDocs.map((doc) => {
            const key = `${doc.collection}:${doc.id}`;
            const typeLabel = getDocumentTypeLabel(doc);
            const metaLine = renderMetadataLine(doc);
            const previewUrl =
              doc.pdf_url && getPreviewUrl
                ? getPreviewUrl(doc.collection, doc.id)
                : '';
            const showPreviewImg =
              Boolean(previewUrl) && !failedPreviewKeys.has(key);

            return (
              <article
                key={key}
                className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface-panel transition hover:border-accent/40"
              >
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
                      onError={() => markPreviewFailed(key)}
                      className="h-full w-full object-cover object-top transition duration-200 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-text-muted">
                      <FileText className="h-9 w-9 text-accent/60" />
                      <span className="text-xs font-medium text-text-secondary">
                        {typeLabel || 'PDF Document'}
                      </span>
                      <span className="text-[11px] text-text-muted">
                        {doc.pdf_url
                          ? 'Preview unavailable offline'
                          : 'No PDF attached'}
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
                      <span className="text-[11px] text-text-muted">
                        No PDF URL
                      </span>
                    )}
                    {renderDeleteControls(doc)}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
