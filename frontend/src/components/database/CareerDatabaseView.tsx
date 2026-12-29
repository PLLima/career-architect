import {
  Link2,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GeminiTier, LLMProvider } from '../../api/types';
import type { SectionMutationOptions, StudioApiClient } from '../../api/client';
import type {
  ArchivedDocument,
  DocumentArchiveCollection,
  LocalizedString,
  ProfessionalCoreUpdateRequest,
  ProfessionalProfile,
  ProfileLocale,
  ProfileSectionCounts,
  ProfileSectionName,
  SimilarEntry,
  SkillItem,
} from '../../api/profileTypes';
import {
  availableFilters as listAvailableFilters,
  browseItems,
  defaultState,
  hasActiveFilters,
  type BrowseState,
} from '../../utils/browse';
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  paginate,
} from '../../utils/pagination';
import { PaginationControls } from '../PaginationControls';
import { BrowseBar } from '../ui/BrowseBar';
import { SortControls } from '../ui/SortControls';
import { ArchivedDocumentsView } from './ArchivedDocumentsView';
import type { BaselineRebuildStrategy } from './baselineImpact';
import { LocaleToggleGroup } from './LocalizedFields';
import { MediaManagerView } from './MediaManagerView';
import { resolveProfileLocale } from '../../utils/translationReference';
import { ReferenceLocaleContext } from './referenceLocaleContext';
import { SavedChangesNotice } from './SavedChangesNotice';
import { PHOTO_CHANGE, type SavedChange, coreChange, sectionChange } from './savedChanges';
import { ProfileCoreEditor } from './ProfileCoreEditor';
import { SECTION_BROWSE_CONFIG } from './sectionBrowse';
import { SectionItemCard } from './SectionItemCard';
import { SectionItemModal } from './SectionItemModal';
import { WebsiteSlotDialog } from './WebsiteSlotDialog';
import { DatabaseSidebar } from './DatabaseSidebar';
import { GitHubSyncView } from '../sync/GitHubSyncView';
import { LinkedInExportView } from '../sync/LinkedInExportView';
import { DuplicateEntryDialog } from './DuplicateEntryDialog';
import { lookupSimilarEntries, mergeEntries } from '../../utils/similarEntries';
import {
  type WebsiteSlotConflict,
  findWebsiteSlotConflict,
  getShownWebsiteProjects,
  getWebsiteMaxProjects,
  withoutWebsite,
} from '../../utils/websiteSlots';
import {
  PROFILE_SECTIONS,
  createEmptySectionItem,
  getSectionLabel,
  itemMatchesSearch,
  pickLocalized,
  summarizeSectionItem,
  type DatabaseNavKey,
} from './sectionMeta';
import { forgetDraft, keptDraftOf } from '../../hooks/useKeptDraft';
import { errorMessage } from '../../utils/errorMessage';
import { ENTRY_DRAFT_KEY } from '../../utils/unsavedForms';
import { saveArchivedDocuments } from '../../utils/localExport';

interface CareerDatabaseViewProps {
  api: StudioApiClient;
  /** The open section when the app remembers it; otherwise the view keeps its own. */
  section?: DatabaseNavKey;
  onSectionChange?: (section: DatabaseNavKey) => void;
  /** The section Saved Documents opens at. */
  documentsCollection?: DocumentArchiveCollection;
  githubDeployConfigured: boolean;
  /** The model that writes suggestions in External Profiles. */
  provider?: LLMProvider;
  geminiTier?: GeminiTier | null;
  onOpenStudio: () => void;
  onRequestBaselineRebuild?: (strategy: BaselineRebuildStrategy) => void;
  onProfileSynced?: (
    profile: ProfessionalProfile,
    counts: ProfileSectionCounts,
  ) => void;
}

/** The form of an entry: a stored one, or a new one without an ID. */
interface EntryForm {
  section: ProfileSectionName;
  itemId: string | null;
  initialItem: Record<string, unknown>;
  startItem?: Record<string, unknown>;
}

const storedItem = (
  profile: ProfessionalProfile | null,
  section: ProfileSectionName,
  itemId: string,
) =>
  ((profile?.[section] ?? []) as unknown as Record<string, unknown>[]).find(
    (item) => item._id === itemId,
  );

/** The form that holds changes nobody saved, or `null` when its entry is gone. */
function formToReopen(
  { kind, id }: { kind: string; id: string },
  profile: ProfessionalProfile,
): EntryForm | null {
  const section = PROFILE_SECTIONS.find(({ key }) => key === kind)?.key;
  const initialItem =
    section && (id ? storedItem(profile, section, id) : createEmptySectionItem(section));
  return section && initialItem ? { section, itemId: id || null, initialItem } : null;
}

/** Answers already given while saving an entry (see `handleSaveModalItem`). */
interface SaveDecisions {
  /** The user chose to add the entry even though a similar one exists. */
  duplicatesChecked?: boolean;
  /** Shown projects to hide so the website stays within its project cap. */
  hideOnWebsite?: string[];
}

export function CareerDatabaseView({
  api,
  section: openSection = 'core',
  onSectionChange,
  documentsCollection,
  githubDeployConfigured,
  provider,
  geminiTier,
  onOpenStudio,
  onRequestBaselineRebuild,
  onProfileSynced,
}: CareerDatabaseViewProps) {
  const [activeNav, setActiveNav] = useState<DatabaseNavKey>(openSection);
  const [sectionsOpen, setSectionsOpen] = useState(false);
  const [viewLocale, setViewLocale] = useState<ProfileLocale>('en');
  const [profile, setProfile] = useState<ProfessionalProfile | null>(null);
  const [counts, setCounts] = useState<ProfileSectionCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Saved since the notice was last dismissed; it offers what to do next.
  const [savedChanges, setSavedChanges] = useState<SavedChange[]>([]);
  const recordChange = (change: SavedChange) => setSavedChanges((prev) => [...prev, change]);
  const [searchQuery, setSearchQuery] = useState('');
  const [browseBySection, setBrowseBySection] = useState<
    Partial<Record<ProfileSectionName, BrowseState>>
  >({});
  const [sectionPage, setSectionPage] = useState(1);
  const [sectionPageSize, setSectionPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const sectionTopRef = useRef<HTMLDivElement>(null);
  const [savingCore, setSavingCore] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [expandedWebsiteIds, setExpandedWebsiteIds] = useState<Set<string>>(
    () => new Set(),
  );

  const [modalState, setModalState] = useState<EntryForm | null>(null);
  const [modalSaving, setModalSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  // A project that would exceed the website's project cap, awaiting a choice.
  const [slotPrompt, setSlotPrompt] = useState<{
    payload: Record<string, unknown>;
    conflict: WebsiteSlotConflict;
    decisions: SaveDecisions;
  } | null>(null);
  // A new entry that is already (or nearly) in the database, awaiting a choice.
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    section: ProfileSectionName;
    payload: Record<string, unknown>;
    matches: SimilarEntry[];
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [archivedResumes, setArchivedResumes] = useState<ArchivedDocument[]>(
    [],
  );
  const [archivedLetters, setArchivedLetters] = useState<ArchivedDocument[]>(
    [],
  );
  const [loadingDocs, setLoadingDocs] = useState(false);

  useEffect(() => {
    setActiveNav(openSection);
  }, [openSection]);

  const applySyncedProfile = useCallback(
    (nextProfile: ProfessionalProfile, nextCounts: ProfileSectionCounts) => {
      setProfile(nextProfile);
      setCounts(nextCounts);
      onProfileSynced?.(nextProfile, nextCounts);
    },
    [onProfileSynced],
  );

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await api.fetchProfile();
      applySyncedProfile(resp.profile, resp.counts);
      const kept = keptDraftOf(ENTRY_DRAFT_KEY);
      if (kept) {
        const form = formToReopen(kept, resp.profile);
        if (form) {
          setModalState((open) => open ?? form);
        } else {
          forgetDraft(ENTRY_DRAFT_KEY);
          setNotice('The entry you were changing no longer exists, so your unsaved changes are gone.');
        }
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load your career profile.',
      );
    } finally {
      setLoading(false);
    }
  }, [api, applySyncedProfile]);

  const loadDocuments = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const resp = await api.fetchArchivedDocuments();
      setArchivedResumes(resp.resumes);
      setArchivedLetters(resp.cover_letters);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load archived documents.',
      );
    } finally {
      setLoadingDocs(false);
    }
  }, [api]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    if (activeNav === 'documents') {
      void loadDocuments();
    }
  }, [activeNav, loadDocuments]);

  const skillById = useMemo(() => {
    const map = new Map<string, SkillItem>();
    for (const skill of profile?.skills ?? []) {
      map.set(skill._id, skill);
    }
    return map;
  }, [profile?.skills]);

  const skillNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const skill of profile?.skills ?? []) {
      map.set(skill._id, pickLocalized(skill.name, viewLocale) || skill._id);
    }
    return map;
  }, [profile?.skills, viewLocale]);

  const skillUsageCountById = useMemo(() => {
    const usage = new Map<string, number>();
    for (const exp of profile?.experiences ?? []) {
      for (const refId of exp.techStackRefs ?? []) {
        usage.set(refId, (usage.get(refId) ?? 0) + 1);
      }
    }
    for (const proj of profile?.projects ?? []) {
      for (const refId of proj.techStackRefs ?? []) {
        usage.set(refId, (usage.get(refId) ?? 0) + 1);
      }
    }
    return usage;
  }, [profile?.experiences, profile?.projects]);

  const toggleWebsiteDetails = (id: string) => {
    setExpandedWebsiteIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSaveCore = async (
    payload: ProfessionalCoreUpdateRequest,
  ): Promise<boolean> => {
    setSavingCore(true);
    setError(null);
    setNotice(null);
    try {
      const prevProfile = profile;
      const resp = await api.updateProfileCore(payload);
      applySyncedProfile(resp.profile, resp.counts);
      if (prevProfile) {
        recordChange(coreChange(prevProfile, payload));
      }
      return true;
    } catch (err) {
      setError(
        errorMessage(err, 'Failed to update profile core.'),
      );
      return false;
    } finally {
      setSavingCore(false);
    }
  };

  const handleCreateLinkedSkill = async (
    payload: Record<string, unknown>,
  ): Promise<string | null> => {
    const resp = await api.createProfileSectionItem('skills', payload);
    applySyncedProfile(resp.profile, resp.counts);
    return resp.item_id ?? null;
  };

  const findStoredItem = (section: ProfileSectionName, itemId: string) =>
    storedItem(profile, section, itemId);

  /**
   * Save the modal's entry, asking first when needed: a new entry that is
   * already in the database offers to update the existing one, and a project
   * that would exceed the website's project cap asks which shown project to
   * hide. `decisions` carries the answers already given.
   */
  const handleSaveModalItem = async (
    payload: Record<string, unknown>,
    decisions: SaveDecisions = {},
  ) => {
    if (!modalState) {
      return;
    }
    if (!modalState.itemId && !decisions.duplicatesChecked) {
      setModalSaving(true);
      const matches = await lookupSimilarEntries(api, modalState.section, payload);
      setModalSaving(false);
      if (matches.length > 0) {
        setDuplicatePrompt({ section: modalState.section, payload, matches });
        return;
      }
    }
    const { hideOnWebsite } = decisions;
    if (modalState.section === 'projects' && hideOnWebsite === undefined) {
      const conflict = findWebsiteSlotConflict(profile, payload, modalState.itemId);
      if (conflict) {
        setSlotPrompt({ payload, conflict, decisions: { ...decisions, duplicatesChecked: true } });
        return;
      }
    }
    setModalSaving(true);
    setModalError(null);
    setNotice(null);
    try {
      // Only a resolved website-cap question passes options along.
      const options: [SectionMutationOptions] | [] = hideOnWebsite ? [{ hideOnWebsite }] : [];
      const resp = modalState.itemId
        ? await api.updateProfileSectionItem(
            modalState.section,
            modalState.itemId,
            payload,
            ...options,
          )
        : await api.createProfileSectionItem(modalState.section, payload, ...options);
      const wasEditing = Boolean(modalState.itemId);
      const sectionKey = modalState.section;
      const hiddenNames = (profile?.projects ?? [])
        .filter((project) => hideOnWebsite?.includes(project._id))
        .map((project) => pickLocalized(project.name, viewLocale));
      applySyncedProfile(resp.profile, resp.counts);
      forgetDraft(ENTRY_DRAFT_KEY);
      setModalState(null);
      recordChange(
        sectionChange(sectionKey, wasEditing ? 'updated' : 'added', payload, {
          note:
            hiddenNames.length > 0
              ? `Hidden from the website: ${hiddenNames.join(', ')}.`
              : undefined,
        }),
      );
    } catch (err) {
      setModalError(
        errorMessage(err, 'Validation or save failed.'),
      );
    } finally {
      setModalSaving(false);
    }
  };

  const handleDeleteSectionItem = async (
    section: ProfileSectionName,
    itemId: string,
  ) => {
    setError(null);
    setNotice(null);
    // Its category says whether a skill was in the one-page resume.
    const stored = findStoredItem(section, itemId) ?? {};
    try {
      const resp = await api.deleteProfileSectionItem(section, itemId);
      applySyncedProfile(resp.profile, resp.counts);
      setConfirmDeleteId(null);
      const unlinked = resp.cleaned_skill_refs;
      recordChange(
        sectionChange(section, 'removed', stored, {
          note:
            unlinked > 0
              ? `Unlinked it from ${unlinked} ${unlinked === 1 ? 'experience or project' : 'experiences and projects'}.`
              : undefined,
        }),
      );
    } catch (err) {
      setError(errorMessage(err, 'Failed to delete entry.'));
    }
  };

  const handleDeleteArchiveDoc = async (
    collection: DocumentArchiveCollection,
    docId: string,
  ) => {
    setError(null);
    setNotice(null);
    try {
      await api.deleteArchivedDocument(collection, docId);
      await loadDocuments();
      await loadProfile();
      setNotice(
        collection === 'coverLetters' ? 'Deleted the saved cover letter.' : 'Deleted the saved resume.',
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to delete archived document.',
      );
    }
  };

  const handleDeployPortfolio = async () => {
    setDeploying(true);
    setError(null);
    setNotice(null);
    try {
      const resp = await api.deployPortfolio();
      (resp.triggered ? setNotice : setError)(resp.detail);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'The website update did not start.',
      );
    } finally {
      setDeploying(false);
    }
  };

  const activeSectionConfig = PROFILE_SECTIONS.find((s) => s.key === activeNav) ?? null;

  /** Open a sidebar view; a career section starts unfiltered on its first page. */
  const selectNav = (key: DatabaseNavKey) => {
    setActiveNav(key);
    onSectionChange?.(key);
    setConfirmDeleteId(null);
    if (PROFILE_SECTIONS.some((section) => section.key === key)) {
      setSearchQuery('');
      setSectionPage(1);
    }
  };

  const sectionItems = useMemo(() => {
    if (!profile || !activeSectionConfig) {
      return [];
    }
    return profile[activeSectionConfig.key] as unknown as Record<string, unknown>[];
  }, [profile, activeSectionConfig]);

  const browseState = useMemo(
    () =>
      activeSectionConfig
        ? (browseBySection[activeSectionConfig.key] ??
          defaultState(SECTION_BROWSE_CONFIG[activeSectionConfig.key]))
        : null,
    [activeSectionConfig, browseBySection],
  );

  const browseContext = useMemo(
    () => ({ locale: viewLocale, skillNameById, skillUsageCountById }),
    [viewLocale, skillNameById, skillUsageCountById],
  );

  const availableFilters = useMemo(
    () =>
      activeSectionConfig && browseState
        ? listAvailableFilters(
            SECTION_BROWSE_CONFIG[activeSectionConfig.key],
            sectionItems,
            browseState,
            browseContext,
          )
        : [],
    [activeSectionConfig, sectionItems, browseState, browseContext],
  );

  const activeItems = useMemo(() => {
    if (!activeSectionConfig || !browseState) {
      return [];
    }
    const searched = sectionItems.filter((item) =>
      itemMatchesSearch(item, searchQuery, skillNameById),
    );
    return browseItems(
      SECTION_BROWSE_CONFIG[activeSectionConfig.key],
      searched,
      browseState,
      browseContext,
    );
  }, [activeSectionConfig, sectionItems, searchQuery, skillNameById, browseState, browseContext]);

  // Only one page of cards is rendered at a time.
  const sectionSlice = useMemo(
    () => paginate(activeItems, sectionPage, sectionPageSize),
    [activeItems, sectionPage, sectionPageSize],
  );

  const updateBrowseState = (next: BrowseState) => {
    if (!activeSectionConfig) {
      return;
    }
    setSectionPage(1);
    setConfirmDeleteId(null);
    setBrowseBySection((prev) => ({ ...prev, [activeSectionConfig.key]: next }));
  };

  const goToSectionPage = (nextPage: number) => {
    setSectionPage(nextPage);
    setConfirmDeleteId(null);
    sectionTopRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  };


  const referenceLocale = resolveProfileLocale(profile?.metadata?.defaultLanguage);

  return (
    <ReferenceLocaleContext.Provider value={referenceLocale}>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        <DatabaseSidebar
          ownerName={profile?.name}
          activeNav={activeNav}
          counts={counts}
          onSelect={selectNav}
          open={sectionsOpen}
          onOpenChange={setSectionsOpen}
          onDeploy={githubDeployConfigured ? () => void handleDeployPortfolio() : undefined}
          deploying={deploying}
          onOpenStudio={onOpenStudio}
        />

        <main
          className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-surface-base ${
            sectionsOpen ? 'max-md:flex-none max-md:*:hidden' : ''
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-panel px-3 py-2.5 sm:px-5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadProfile()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1 text-xs font-medium text-text-secondary hover:text-text-primary disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
                />
                Refresh
              </button>
              {activeSectionConfig && (
                <LocaleToggleGroup
                  value={viewLocale}
                  onChange={setViewLocale}
                  ariaLabel="Preview language"
                  compact
                />
              )}
            </div>

            {activeSectionConfig && (
              <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
                <div className="relative min-w-32 max-sm:flex-1 sm:w-56">
                  <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-text-muted" />
                  <input
                    type="search"
                    aria-label={`Search ${activeSectionConfig.label}`}
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setSectionPage(1);
                    }}
                    placeholder={`Search ${activeSectionConfig.label.toLowerCase()}...`}
                    className="w-full rounded-lg border border-border-subtle bg-surface-base py-1.5 pr-2.5 pl-8 text-xs text-text-primary outline-none focus:border-accent"
                  />
                </div>
                {activeSectionConfig.key === 'skills' ? (
                  <span className="cursor-text select-text inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1.5 text-[11px] text-text-muted">
                    <Link2 className="h-3 w-3 text-accent" />
                    Add skills via Experiences or Projects
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setModalError(null);
                      setModalState({
                        section: activeSectionConfig.key,
                        itemId: null,
                        initialItem: createEmptySectionItem(
                          activeSectionConfig.key,
                        ),
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add {activeSectionConfig.singular}
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-3 sm:p-5">
            {error && (
              <div role="alert" className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-xs text-danger">
                {error}
              </div>
            )}
            {notice && (
              <div role="status" className="cursor-text select-text rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-success">
                {notice}
              </div>
            )}

            {savedChanges.length > 0 && (
              <SavedChangesNotice
                testId="baseline-rebuild-prompt"
                changes={savedChanges}
                currentView={activeNav}
                onDismiss={() => setSavedChanges([])}
                onRequestBaselineRebuild={(strategy) =>
                  onRequestBaselineRebuild ? onRequestBaselineRebuild(strategy) : onOpenStudio()
                }
                onOpen={selectNav}
              />
            )}

            {loading && !profile ? (
              <p className="text-xs text-text-muted">
                Loading your career profile...
              </p>
            ) : !profile ? (
              <div className="rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted">
                No career profile loaded. Check that your database is set up (see the
                README) and online, then click Refresh.
              </div>
            ) : activeNav === 'core' ? (
              <ProfileCoreEditor
                profile={profile}
                saving={savingCore}
                onSave={handleSaveCore}
              />
            ) : activeNav === 'media' ? (
              <MediaManagerView
                api={api}
                onProfilePhotoUpdated={() => {
                  void loadProfile();
                  recordChange(PHOTO_CHANGE);
                }}
              />
            ) : activeNav === 'github' ? (
              <GitHubSyncView
                api={api}
                profile={profile}
                provider={provider}
                geminiTier={geminiTier}
                onProfileChanged={() => void loadProfile()}
              />
            ) : activeNav === 'linkedin' ? (
              <LinkedInExportView
                api={api}
                profile={profile}
                provider={provider}
                geminiTier={geminiTier}
              />
            ) : activeNav === 'documents' ? (
              <ArchivedDocumentsView
                initialCollection={documentsCollection}
                onSaveDocuments={(docs) => saveArchivedDocuments(api, docs)}
                resumes={archivedResumes}
                coverLetters={archivedLetters}
                loading={loadingDocs}
                getPreviewUrl={(collection, docId) =>
                  api.getArchivedDocumentPreviewUrl(collection, docId)
                }
                getPdfUrl={(collection, docId) =>
                  api.getArchivedDocumentPdfUrl(collection, docId)
                }
                getOpenUrl={(collection, docId) =>
                  api.getArchivedDocumentOpenUrl(collection, docId)
                }
                getPageUrl={(collection, docId, page, dpi) =>
                  api.getArchivedDocumentPageUrl(collection, docId, page, dpi)
                }
                fetchPageCount={(collection, docId) =>
                  api.fetchArchivedDocumentPageCount(collection, docId)
                }
                onDelete={handleDeleteArchiveDoc}
              />
            ) : activeSectionConfig && browseState ? (
              <div className="space-y-4">
                <div
                  ref={sectionTopRef}
                  className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2.5 border-b border-border-subtle pb-3"
                >
                  <div className="min-w-0 flex-1 basis-64">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                      <h2 className="cursor-text select-text text-base font-semibold text-text-primary">
                        {activeSectionConfig.label} ({activeItems.length})
                      </h2>
                      {activeSectionConfig.key === 'projects' && (
                        <span
                          data-testid="website-project-usage"
                          title="Projects shown on the portfolio website / the most it shows (Profile Core)"
                          className="cursor-text select-text text-[11px] text-text-muted"
                        >
                          On website: {getShownWebsiteProjects(profile).length} /{' '}
                          {getWebsiteMaxProjects(profile)}
                        </span>
                      )}
                    </div>
                    <p className="cursor-text select-text text-xs text-text-muted">
                      {activeSectionConfig.description}
                    </p>
                  </div>
                  {sectionItems.length > 1 && (
                    <SortControls
                      sorts={SECTION_BROWSE_CONFIG[activeSectionConfig.key].sorts}
                      state={browseState}
                      onChange={updateBrowseState}
                    />
                  )}
                </div>

                {(sectionItems.length > 1 || hasActiveFilters(browseState)) && (
                  <BrowseBar
                    key={activeSectionConfig.key}
                    itemNoun={activeSectionConfig.label.toLowerCase()}
                    filters={availableFilters}
                    state={browseState}
                    visibleCount={activeItems.length}
                    totalCount={sectionItems.length}
                    onChange={updateBrowseState}
                  />
                )}

                {activeItems.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted">
                    {sectionItems.length === 0
                      ? `Nothing in ${activeSectionConfig.label} yet.`
                      : `No matching entries in ${activeSectionConfig.label}.`}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {sectionSlice.items.map((rawItem) => {
                      const id = String(rawItem._id ?? '');
                      const summary = summarizeSectionItem(
                        activeSectionConfig.key,
                        rawItem,
                        viewLocale,
                      );
                      return (
                        <SectionItemCard
                          key={id}
                          id={id}
                          summary={summary}
                          locale={viewLocale}
                          skillById={skillById}
                          skillNameById={skillNameById}
                          skillUsageCount={
                            activeSectionConfig.key === 'skills'
                              ? (skillUsageCountById.get(id) ?? 0)
                              : null
                          }
                          websiteOpen={expandedWebsiteIds.has(id)}
                          isConfirmingDelete={confirmDeleteId === id}
                          onToggleWebsite={() => toggleWebsiteDetails(id)}
                          onEdit={() => {
                            setModalError(null);
                            setModalState({
                              section: activeSectionConfig.key,
                              itemId: id,
                              initialItem: rawItem,
                            });
                          }}
                          onRequestDelete={() => setConfirmDeleteId(id)}
                          onConfirmDelete={() =>
                            void handleDeleteSectionItem(
                              activeSectionConfig.key,
                              id,
                            )
                          }
                          onCancelDelete={() => setConfirmDeleteId(null)}
                        />
                      );
                    })}
                  </div>
                )}

                {activeItems.length > PAGE_SIZE_OPTIONS[0] && (
                  <PaginationControls
                    label={`${activeSectionConfig.label} pages`}
                    page={sectionSlice.page}
                    pageCount={sectionSlice.pageCount}
                    pageSize={sectionPageSize}
                    firstIndex={sectionSlice.firstIndex}
                    lastIndex={sectionSlice.lastIndex}
                    total={sectionSlice.total}
                    itemNoun={activeSectionConfig.label.toLowerCase()}
                    onPageChange={goToSectionPage}
                    onPageSizeChange={(size) => {
                      setSectionPageSize(size);
                      setSectionPage(1);
                    }}
                  />
                )}
              </div>
            ) : null}
          </div>
        </main>

        {modalState && (
          <SectionItemModal
            key={`${modalState.section}:${modalState.itemId ?? 'new'}`}
            section={modalState.section}
            initialItem={modalState.initialItem}
            startItem={modalState.startItem}
            itemId={modalState.itemId}
            keepsDraft
            skills={profile?.skills ?? []}
            saving={modalSaving}
            error={modalError}
            onSave={(payload) => handleSaveModalItem(payload)}
            onCreateSkill={handleCreateLinkedSkill}
            onClose={() => setModalState(null)}
          />
        )}
        {slotPrompt && (
          <WebsiteSlotDialog
            conflict={slotPrompt.conflict}
            projectName={pickLocalized(
              slotPrompt.payload.name as LocalizedString | undefined,
              viewLocale,
            )}
            locale={viewLocale}
            onConfirm={(hideIds) => {
              setSlotPrompt(null);
              void handleSaveModalItem(slotPrompt.payload, {
                ...slotPrompt.decisions,
                hideOnWebsite: hideIds,
              });
            }}
            onKeepOffWebsite={() => {
              setSlotPrompt(null);
              void handleSaveModalItem(withoutWebsite(slotPrompt.payload), {
                ...slotPrompt.decisions,
                hideOnWebsite: [],
              });
            }}
            onCancel={() => setSlotPrompt(null)}
          />
        )}
        {duplicatePrompt && (
          <DuplicateEntryDialog
            sectionLabel={getSectionLabel(duplicatePrompt.section)}
            matches={duplicatePrompt.matches}
            onUpdate={(match) => {
              const stored = findStoredItem(duplicatePrompt.section, match.item_id) ?? {};
              setDuplicatePrompt(null);
              setModalError(null);
              setModalState({
                section: duplicatePrompt.section,
                itemId: match.item_id,
                initialItem: stored,
                startItem: mergeEntries(stored, duplicatePrompt.payload),
              });
              setNotice(
                `Review “${match.label}” with your new details merged in, then save it.`,
              );
            }}
            onAddAnyway={() => {
              setDuplicatePrompt(null);
              void handleSaveModalItem(duplicatePrompt.payload, { duplicatesChecked: true });
            }}
            onOpenExisting={(match) => {
              setDuplicatePrompt(null);
              setModalError(null);
              setModalState({
                section: duplicatePrompt.section,
                itemId: match.item_id,
                initialItem: findStoredItem(duplicatePrompt.section, match.item_id) ?? {},
              });
            }}
            onClose={() => setDuplicatePrompt(null)}
          />
        )}
      </div>
    </ReferenceLocaleContext.Provider>
  );
}
