import {
  Archive,
  ArrowRight,
  Database,
  ExternalLink,
  Pencil,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import {
  PROFILE_LOCALES,
  type ArchivedDocument,
  type DocumentArchiveCollection,
  type ProfessionalCoreUpdateRequest,
  type ProfessionalProfile,
  type ProfileLocale,
  type ProfileSectionCounts,
  type ProfileSectionName,
} from '../../api/profileTypes';
import { openViaTauriIfAvailable } from '../../utils/pdfLinks';
import { ArchivedDocumentsView } from './ArchivedDocumentsView';
import { ProfileCoreEditor } from './ProfileCoreEditor';
import { SectionItemModal } from './SectionItemModal';
import {
  PROFILE_SECTIONS,
  createEmptySectionItem,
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
  onProfileSynced?: (
    profile: ProfessionalProfile,
    counts: ProfileSectionCounts,
  ) => void;
}

export function CareerDatabaseView({
  api,
  initialSection = 'core',
  githubDeployConfigured,
  onOpenStudio,
  onProfileSynced,
}: CareerDatabaseViewProps) {
  const [activeNav, setActiveNav] = useState<DatabaseNavKey>(initialSection);
  const [viewLocale, setViewLocale] = useState<ProfileLocale>('en');
  const [profile, setProfile] = useState<ProfessionalProfile | null>(null);
  const [counts, setCounts] = useState<ProfileSectionCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [savingCore, setSavingCore] = useState(false);
  const [deploying, setDeploying] = useState(false);

  const [modalState, setModalState] = useState<{
    section: ProfileSectionName;
    itemId: string | null;
    initialItem: Record<string, unknown>;
  } | null>(null);
  const [modalSaving, setModalSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [archivedResumes, setArchivedResumes] = useState<ArchivedDocument[]>([]);
  const [archivedLetters, setArchivedLetters] = useState<ArchivedDocument[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);

  useEffect(() => {
    setActiveNav(initialSection);
  }, [initialSection]);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const resp = await api.fetchProfile();
      setProfile(resp.profile);
      setCounts(resp.counts);
      onProfileSynced?.(resp.profile, resp.counts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load profile from MongoDB.');
    } finally {
      setLoading(false);
    }
  }, [api, onProfileSynced]);

  const loadDocuments = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const resp = await api.fetchArchivedDocuments();
      setArchivedResumes(resp.resumes);
      setArchivedLetters(resp.cover_letters);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load archived documents.');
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

  const skillNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const skill of profile?.skills ?? []) {
      map.set(skill._id, pickLocalized(skill.name, viewLocale) || skill._id);
    }
    return map;
  }, [profile?.skills, viewLocale]);

  const handleSaveCore = async (payload: ProfessionalCoreUpdateRequest) => {
    setSavingCore(true);
    setError(null);
    setNotice(null);
    try {
      const resp = await api.updateProfileCore(payload);
      setProfile(resp.profile);
      setCounts(resp.counts);
      onProfileSynced?.(resp.profile, resp.counts);
      setNotice('Profile core saved to MongoDB.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile core.');
    } finally {
      setSavingCore(false);
    }
  };

  const handleSaveModalItem = async (payload: Record<string, unknown>) => {
    if (!modalState) {
      return;
    }
    setModalSaving(true);
    setModalError(null);
    setNotice(null);
    try {
      const resp = modalState.itemId
        ? await api.updateProfileSectionItem(
            modalState.section,
            modalState.itemId,
            payload,
          )
        : await api.createProfileSectionItem(modalState.section, payload);
      setProfile(resp.profile);
      setCounts(resp.counts);
      onProfileSynced?.(resp.profile, resp.counts);
      setModalState(null);
      setNotice(
        modalState.itemId
          ? `Updated entry in ${modalState.section}.`
          : `Added new entry to ${modalState.section}.`,
      );
    } catch (err) {
      setModalError(err instanceof Error ? err.message : 'Validation or save failed.');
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
      setProfile(resp.profile);
      setCounts(resp.counts);
      onProfileSynced?.(resp.profile, resp.counts);
      setConfirmDeleteId(null);
      const refNote =
        resp.cleaned_skill_refs > 0
          ? ` Cleaned ${resp.cleaned_skill_refs} dangling skill reference(s).`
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
      setError(err instanceof Error ? err.message : 'Failed to delete archived document.');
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
      setError(err instanceof Error ? err.message : 'Portfolio deploy request failed.');
    } finally {
      setDeploying(false);
    }
  };

  const activeSectionConfig =
    activeNav !== 'core' && activeNav !== 'documents'
      ? PROFILE_SECTIONS.find((s) => s.key === activeNav) ?? null
      : null;

  const activeItems = useMemo(() => {
    if (!profile || !activeSectionConfig) {
      return [];
    }
    const rawList = profile[activeSectionConfig.key] as unknown as Record<
      string,
      unknown
    >[];
    return rawList.filter((item) =>
      itemMatchesSearch(item, searchQuery, skillNameById),
    );
  }, [profile, activeSectionConfig, searchQuery, skillNameById]);

  const totalDocsCount = (counts?.resumes ?? 0) + (counts?.coverLetters ?? 0);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <aside className="flex w-60 shrink-0 flex-col border-r border-border-subtle bg-surface-panel">
        <div className="border-b border-border-subtle px-3.5 py-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-text-primary">
            <Database className="h-4 w-4 text-accent" />
            <span>Career Database</span>
          </div>
          <p className="mt-0.5 cursor-text select-text truncate text-[11px] text-text-muted">
            {profile?.name ?? 'MongoDB portfolio'}
          </p>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Database sections">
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

          <div className="pt-2 pb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
            Embedded Collections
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

          <div className="pt-2 pb-1 px-2 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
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
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            {activeSectionConfig && (
              <div
                role="group"
                aria-label="Preview language"
                className="inline-flex rounded-lg border border-border-subtle bg-surface-elevated p-0.5"
              >
                {PROFILE_LOCALES.map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    aria-pressed={viewLocale === loc}
                    onClick={() => setViewLocale(loc)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase ${
                      viewLocale === loc
                        ? 'bg-accent text-white'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {loc}
                  </button>
                ))}
              </div>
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
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${activeSectionConfig.label.toLowerCase()}...`}
                  className="w-full rounded-lg border border-border-subtle bg-surface-base py-1.5 pr-2.5 pl-8 text-xs text-text-primary outline-none focus:border-accent"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setModalState({
                    section: activeSectionConfig.key,
                    itemId: null,
                    initialItem: createEmptySectionItem(activeSectionConfig.key),
                  });
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                <Plus className="h-3.5 w-3.5" />
                Add {activeSectionConfig.singular}
              </button>
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-xl border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
              {notice}
            </div>
          )}

          {loading && !profile ? (
            <p className="text-xs text-text-muted">Loading MongoDB profile...</p>
          ) : !profile ? (
            <div className="rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted">
              No professional record loaded. Check MongoDB connection in `.env` and click Refresh.
            </div>
          ) : activeNav === 'core' ? (
            <ProfileCoreEditor
              profile={profile}
              saving={savingCore}
              onSave={handleSaveCore}
            />
          ) : activeNav === 'documents' ? (
            <ArchivedDocumentsView
              resumes={archivedResumes}
              coverLetters={archivedLetters}
              loading={loadingDocs}
              onDelete={handleDeleteArchiveDoc}
            />
          ) : activeSectionConfig ? (
            <div className="space-y-4">
              <div className="border-b border-border-subtle pb-3">
                <h2 className="cursor-text select-text text-base font-semibold text-text-primary">
                  {activeSectionConfig.label} ({activeItems.length})
                </h2>
                <p className="cursor-text select-text text-xs text-text-muted">
                  {activeSectionConfig.description}
                </p>
              </div>

              {activeItems.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border-subtle p-6 text-center text-xs text-text-muted">
                  No matching entries in {activeSectionConfig.label}.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeItems.map((rawItem) => {
                    const id = String(rawItem._id ?? '');
                    const summary = summarizeSectionItem(
                      activeSectionConfig.key,
                      rawItem,
                      viewLocale,
                    );
                    const isConfirming = confirmDeleteId === id;
                    return (
                      <article
                        key={id}
                        className="rounded-xl border border-border-subtle bg-surface-panel p-4 transition hover:border-accent/40"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="cursor-text select-text text-sm font-semibold text-text-primary">
                                {summary.title}
                              </h3>
                              {summary.period && (
                                <span className="cursor-text select-text rounded-full bg-surface-elevated px-2 py-0.5 font-mono text-[10px] text-text-muted">
                                  {summary.period}
                                </span>
                              )}
                              {summary.badges.map((badge) => (
                                <span
                                  key={badge}
                                  className="rounded-full border border-border-subtle px-2 py-0.5 text-[10px] font-medium text-text-secondary"
                                >
                                  {badge}
                                </span>
                              ))}
                            </div>
                            {summary.subtitle && (
                              <p className="cursor-text select-text text-xs text-text-secondary">
                                {summary.subtitle}
                              </p>
                            )}
                            {summary.description && (
                              <p className="cursor-text select-text text-xs leading-relaxed text-text-muted">
                                {summary.description}
                              </p>
                            )}
                            {summary.techStackRefs.length > 0 && (
                              <div className="flex flex-wrap gap-1 pt-1">
                                {summary.techStackRefs.map((refId) => (
                                  <span
                                    key={refId}
                                    className="rounded-md bg-accent/10 px-1.5 py-0.5 text-[10px] font-medium text-accent"
                                  >
                                    {skillNameById.get(refId) ?? refId}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {summary.linkUrl && (
                              <a
                                href={summary.linkUrl}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Open link for ${summary.title}`}
                                onClick={(e) => {
                                  e.preventDefault();
                                  void openViaTauriIfAvailable(summary.linkUrl);
                                }}
                                className="rounded-lg border border-border-subtle bg-surface-elevated p-1.5 text-text-muted hover:border-accent hover:text-accent"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              aria-label={`Edit ${summary.title}`}
                              onClick={() => {
                                setModalError(null);
                                setModalState({
                                  section: activeSectionConfig.key,
                                  itemId: id,
                                  initialItem: rawItem,
                                });
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-elevated px-2.5 py-1.5 text-[11px] font-medium text-text-primary hover:border-accent hover:text-accent"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </button>
                            {isConfirming ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleDeleteSectionItem(
                                      activeSectionConfig.key,
                                      id,
                                    )
                                  }
                                  className="rounded-lg bg-red-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-red-700"
                                >
                                  Confirm Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-lg border border-border-subtle px-2 py-1.5 text-[11px] text-text-secondary"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                aria-label={`Delete ${summary.title}`}
                                onClick={() => setConfirmDeleteId(id)}
                                className="rounded-lg border border-border-subtle bg-surface-elevated p-1.5 text-text-muted hover:border-red-500/40 hover:text-red-500"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}
        </div>
      </main>

      {modalState && (
        <SectionItemModal
          section={modalState.section}
          initialItem={modalState.initialItem}
          isEditing={Boolean(modalState.itemId)}
          skills={profile?.skills ?? []}
          saving={modalSaving}
          error={modalError}
          onSave={handleSaveModalItem}
          onClose={() => setModalState(null)}
        />
      )}
    </div>
  );
}
