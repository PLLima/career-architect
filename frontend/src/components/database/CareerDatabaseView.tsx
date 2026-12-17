import {
  Archive,
  ArrowRight,
  BriefcaseBusiness,
  Database,
  FolderGit2,
  Image as ImageIcon,
  Link2,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
  paginate,
} from '../../utils/pagination';
import { PaginationControls } from '../PaginationControls';
import { ArchivedDocumentsView } from './ArchivedDocumentsView';
import {
  evaluateCoreBaselineImpact,
  evaluateSectionBaselineImpact,
  type BaselineRebuildRecommendation,
  type BaselineRebuildStrategy,
} from './baselineImpact';
import { LocaleToggleGroup } from './LocalizedFields';
import { MediaManagerView } from './MediaManagerView';
import { resolveProfileLocale } from '../../utils/translationReference';
import { ReferenceLocaleContext } from './referenceLocaleContext';
import { ProfileCoreEditor } from './ProfileCoreEditor';
import { SectionBrowseBar } from './SectionBrowseBar';
import {
  browseSectionItems,
  defaultBrowseState,
  getAvailableFilters,
  hasActiveBrowseFilters,
  type SectionBrowseState,
} from './sectionBrowse';
import { SectionItemCard } from './SectionItemCard';
import { SectionItemModal } from './SectionItemModal';
import { WebsiteSlotDialog } from './WebsiteSlotDialog';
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

interface CareerDatabaseViewProps {
  api: StudioApiClient;
  initialSection?: DatabaseNavKey;
  githubDeployConfigured: boolean;
  onOpenStudio: () => void;
  onRequestBaselineRebuild?: (strategy: BaselineRebuildStrategy) => void;
  onProfileSynced?: (
    profile: ProfessionalProfile,
    counts: ProfileSectionCounts,
  ) => void;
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
  initialSection = 'core',
  githubDeployConfigured,
  onOpenStudio,
  onRequestBaselineRebuild,
  onProfileSynced,
}: CareerDatabaseViewProps) {
  const [activeNav, setActiveNav] = useState<DatabaseNavKey>(initialSection);
  const [viewLocale, setViewLocale] = useState<ProfileLocale>('en');
  const [profile, setProfile] = useState<ProfessionalProfile | null>(null);
  const [counts, setCounts] = useState<ProfileSectionCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rebuildPrompt, setRebuildPrompt] =
    useState<BaselineRebuildRecommendation | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [browseBySection, setBrowseBySection] = useState<
    Partial<Record<ProfileSectionName, SectionBrowseState>>
  >({});
  const [sectionPage, setSectionPage] = useState(1);
  const [sectionPageSize, setSectionPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const sectionTopRef = useRef<HTMLDivElement>(null);
  const [savingCore, setSavingCore] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [expandedWebsiteIds, setExpandedWebsiteIds] = useState<Set<string>>(
    () => new Set(),
  );

  const [modalState, setModalState] = useState<{
    section: ProfileSectionName;
    itemId: string | null;
    initialItem: Record<string, unknown>;
  } | null>(null);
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
    setActiveNav(initialSection);
  }, [initialSection]);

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
      setNotice('Profile Core saved.');
      if (prevProfile) {
        const impact = evaluateCoreBaselineImpact(prevProfile, payload);
        if (impact) {
          setRebuildPrompt(impact);
        }
      }
      return true;
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update profile core.',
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
    ((profile?.[section] ?? []) as unknown as Record<string, unknown>[]).find(
      (item) => item._id === itemId,
    );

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
      setModalState(null);
      setNotice(
        (wasEditing
          ? `Updated entry in ${sectionKey}.`
          : `Added new entry to ${sectionKey}.`) +
          (hiddenNames.length > 0
            ? ` Hidden from the website: ${hiddenNames.join(', ')}.`
            : ''),
      );
      const impact = evaluateSectionBaselineImpact(
        sectionKey,
        payload,
        wasEditing ? 'updated' : 'added',
      );
      if (impact) {
        setRebuildPrompt(impact);
      }
    } catch (err) {
      setModalError(
        err instanceof Error ? err.message : 'Validation or save failed.',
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
    try {
      const resp = await api.deleteProfileSectionItem(section, itemId);
      applySyncedProfile(resp.profile, resp.counts);
      setConfirmDeleteId(null);
      const refNote =
        resp.cleaned_skill_refs > 0
          ? ` Unlinked from ${resp.cleaned_skill_refs} experience/project record(s).`
          : '';
      setNotice(`Removed entry from ${section}.${refNote}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete entry.');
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
      setNotice(`Removed archived record from ${collection}.`);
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
      setNotice(resp.detail);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Portfolio deploy request failed.',
      );
    } finally {
      setDeploying(false);
    }
  };

  const activeSectionConfig = PROFILE_SECTIONS.find((s) => s.key === activeNav) ?? null;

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
          defaultBrowseState(activeSectionConfig.key))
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
        ? getAvailableFilters(activeSectionConfig.key, sectionItems, browseState, browseContext)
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
    return browseSectionItems(activeSectionConfig.key, searched, browseState, browseContext);
  }, [activeSectionConfig, sectionItems, searchQuery, skillNameById, browseState, browseContext]);

  // Only one page of cards is rendered at a time.
  const sectionSlice = useMemo(
    () => paginate(activeItems, sectionPage, sectionPageSize),
    [activeItems, sectionPage, sectionPageSize],
  );

  const updateBrowseState = (next: SectionBrowseState) => {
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

  const totalDocsCount = (counts?.resumes ?? 0) + (counts?.coverLetters ?? 0);

  const referenceLocale = resolveProfileLocale(profile?.metadata?.defaultLanguage);

  return (
    <ReferenceLocaleContext.Provider value={referenceLocale}>
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="flex w-60 shrink-0 flex-col border-r border-border-subtle bg-surface-panel">
          <div className="border-b border-border-subtle px-3.5 py-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
              <Database className="h-4 w-4 shrink-0 text-accent" />
              <span
                data-testid="career-database-title"
                className="cursor-text select-text"
              >
                Career Database
              </span>
            </div>
            <p className="mt-0.5 cursor-text select-text truncate text-[11px] text-text-muted">
              {profile?.name ?? 'Career portfolio'}
            </p>
          </div>

          <nav
            className="flex-1 space-y-0.5 overflow-y-auto p-2"
            aria-label="Database sections"
          >
            <button
              type="button"
              onClick={() => {
                setActiveNav('core');
                setConfirmDeleteId(null);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                activeNav === 'core'
                  ? 'bg-accent text-white'
                  : 'text-text-secondary hover:bg-surface-elevated hover:text-text-primary'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <User className="h-3.5 w-3.5" />
                Profile Core
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveNav('media');
                setConfirmDeleteId(null);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                activeNav === 'media'
                  ? 'bg-accent text-white'
                  : 'text-text-secondary hover:bg-surface-elevated hover:text-text-primary'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <ImageIcon className="h-3.5 w-3.5" />
                Visual Media
              </span>
            </button>

            <div className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              Career Sections
            </div>

            {PROFILE_SECTIONS.map((sec) => {
              const count = counts?.[sec.key] ?? 0;
              const active = activeNav === sec.key;
              return (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => {
                    setActiveNav(sec.key);
                    setSearchQuery('');
                    setSectionPage(1);
                    setConfirmDeleteId(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
                    active
                      ? 'bg-accent text-white'
                      : 'text-text-secondary hover:bg-surface-elevated hover:text-text-primary'
                  }`}
                >
                  <span className="truncate">{sec.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-surface-elevated text-text-muted'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}

            <div className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              Generated History
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveNav('documents');
                setConfirmDeleteId(null);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                activeNav === 'documents'
                  ? 'bg-accent text-white'
                  : 'text-text-secondary hover:bg-surface-elevated hover:text-text-primary'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <Archive className="h-3.5 w-3.5" />
                Saved Documents
              </span>
              <span
                className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                  activeNav === 'documents'
                    ? 'bg-white/20 text-white'
                    : 'bg-surface-elevated text-text-muted'
                }`}
              >
                {totalDocsCount}
              </span>
            </button>

            <div className="px-2 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
              External Profiles
            </div>

            <button
              type="button"
              onClick={() => {
                setActiveNav('github');
                setConfirmDeleteId(null);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                activeNav === 'github'
                  ? 'bg-accent text-white'
                  : 'text-text-secondary hover:bg-surface-elevated hover:text-text-primary'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <FolderGit2 className="h-3.5 w-3.5" />
                GitHub
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveNav('linkedin');
                setConfirmDeleteId(null);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                activeNav === 'linkedin'
                  ? 'bg-accent text-white'
                  : 'text-text-secondary hover:bg-surface-elevated hover:text-text-primary'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <BriefcaseBusiness className="h-3.5 w-3.5" />
                LinkedIn
              </span>
            </button>
          </nav>

          <div className="space-y-1.5 border-t border-border-subtle p-2.5">
            {githubDeployConfigured && (
              <button
                type="button"
                disabled={deploying}
                onClick={() => void handleDeployPortfolio()}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1.5 text-[11px] font-semibold text-text-primary transition hover:border-accent hover:text-accent disabled:opacity-50"
              >
                <Rocket className="h-3.5 w-3.5" />
                {deploying ? 'Deploying...' : 'Deploy pllima.com'}
              </button>
            )}
            <button
              type="button"
              onClick={onOpenStudio}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent/10 px-2.5 py-1.5 text-[11px] font-semibold text-accent transition hover:bg-accent hover:text-white"
            >
              <span>Open Document Studio</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-surface-base">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-panel px-5 py-2.5">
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
              <div className="flex items-center gap-2">
                <div className="relative w-56">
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

          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {error && (
              <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            {notice && (
              <div className="cursor-text select-text rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                {notice}
              </div>
            )}

            {rebuildPrompt && (
              <div
                role="region"
                aria-label="Baseline CV rebuild suggestion"
                data-testid="baseline-rebuild-prompt"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/35 bg-accent/5 px-4 py-3"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                  <div className="min-w-0 space-y-0.5">
                    <p className="cursor-text select-text text-xs font-semibold text-text-primary">
                      Recreate updated baseline resume(s)?
                    </p>
                    <p className="cursor-text select-text text-[11px] text-text-secondary">
                      {rebuildPrompt.reason}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {rebuildPrompt.affectGeneralist && (
                    <button
                      type="button"
                      onClick={() => {
                        setRebuildPrompt(null);
                        if (onRequestBaselineRebuild) {
                          onRequestBaselineRebuild('generalist_online_resume');
                        } else {
                          onOpenStudio();
                        }
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-accent-hover"
                    >
                      Recreate Generalist Resume
                    </button>
                  )}
                  {rebuildPrompt.affectMasterCv && (
                    <button
                      type="button"
                      onClick={() => {
                        setRebuildPrompt(null);
                        if (onRequestBaselineRebuild) {
                          onRequestBaselineRebuild('master_cv');
                        } else {
                          onOpenStudio();
                        }
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-accent/40 bg-surface-panel px-2.5 py-1.5 text-[11px] font-semibold text-accent hover:bg-accent hover:text-white"
                    >
                      Recreate Master CV
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Dismiss rebuild prompt"
                    onClick={() => setRebuildPrompt(null)}
                    className="rounded-lg p-1 text-text-muted hover:bg-surface-elevated hover:text-text-primary"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {loading && !profile ? (
              <p className="text-xs text-text-muted">
                Loading your career profile...
              </p>
            ) : !profile ? (
              <div className="rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted">
                No career profile loaded. Check the database connection settings in
                your .env file, then click Refresh.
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
                  setRebuildPrompt({
                    sourceLabel: 'Profile Photo',
                    affectGeneralist: true,
                    affectMasterCv: true,
                    reason:
                      'Your profile photo changed — recreate Continental Generalist Resumes and Master CVs to embed the new photo.',
                  });
                }}
              />
            ) : activeNav === 'github' ? (
              <GitHubSyncView api={api} profile={profile} />
            ) : activeNav === 'linkedin' ? (
              <LinkedInExportView profile={profile} />
            ) : activeNav === 'documents' ? (
              <ArchivedDocumentsView
                resumes={archivedResumes}
                coverLetters={archivedLetters}
                loading={loadingDocs}
                getPreviewUrl={(collection, docId) =>
                  api.getArchivedDocumentPreviewUrl(collection, docId)
                }
                getPdfUrl={(collection, docId) =>
                  api.getArchivedDocumentPdfUrl(collection, docId)
                }
                onDelete={handleDeleteArchiveDoc}
              />
            ) : activeSectionConfig && browseState ? (
              <div className="space-y-4">
                <div ref={sectionTopRef} className="border-b border-border-subtle pb-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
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

                {(sectionItems.length > 1 || hasActiveBrowseFilters(browseState)) && (
                  <SectionBrowseBar
                    section={activeSectionConfig.key}
                    itemNoun={activeSectionConfig.label.toLowerCase()}
                    filters={availableFilters}
                    state={browseState}
                    visibleCount={activeItems.length}
                    totalCount={sectionItems.length}
                    onChange={updateBrowseState}
                    onReset={() => updateBrowseState({ ...browseState, filters: {} })}
                  />
                )}

                {activeItems.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted">
                    No matching entries in {activeSectionConfig.label}.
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
            isEditing={Boolean(modalState.itemId)}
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
                initialItem: mergeEntries(stored, duplicatePrompt.payload),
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
