import { BriefcaseBusiness, ListChecks, SearchCheck, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Application } from '../../api/applicationTypes';
import type { StudioApiClient } from '../../api/client';
import type { Digest } from '../../api/digestTypes';
import { useFoundJobs } from '../../hooks/useFoundJobs';
import type { JobDigest } from '../../hooks/useJobDigest';
import { useSearchSites } from '../../hooks/useSearchSites';
import { keptDigestForm } from '../../utils/unsavedForms';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { SegmentedTabs, TabPanel } from '../ui/SegmentedTabs';
import { SortControls } from '../ui/SortControls';
import { DigestDialog, type OpenDialog } from './DigestDialog';
import { describeWanted } from './digestMeta';
import { FoundJobsPanel } from './FoundJobsPanel';
import { IncompleteJobDialog } from './IncompleteJobDialog';
import { LoadState } from './LoadState';
import { LookPanel } from './LookPanel';
import { SearchesPanel } from './SearchesPanel';
import type { SourcePart } from './sourceMeta';
import { WhereToLook } from './WhereToLook';

export interface DigestViewProps {
  api: StudioApiClient;
  jobDigest: JobDigest;
  isStudioBusy: boolean;
  onWriteResume: (application: Application) => void;
  onOpenApplication: (id: string) => void;
  onApplicationAdded: () => void;
}

type DigestTab = 'jobs' | 'searches';

/** The lists are shown instead of the jobs, starting with one part of them. */
interface WhereState {
  startsWith: SourcePart;
  startsAdding: boolean;
}

const whenEmpty = ({ look }: Digest): string =>
  look.state === 'never'
    ? 'The jobs that fit appear here after the first look.'
    : 'No job fits what you look for yet. Under What You Look For you can add fields of work, kinds of jobs or countries, and Where and When to Look shows what was left out of each list.';

/** New jobs that fit: read from public lists when the view is opened, without any AI. */
export function DigestView({
  api,
  jobDigest,
  isStudioBusy,
  onWriteResume,
  onOpenApplication,
  onApplicationAdded,
}: DigestViewProps) {
  const { digest, loadError, load, replace, replaceJob } = jobDigest;
  const tabsId = useId();
  // The form that was open when the app ended, if there is one.
  const [dialog, setDialog] = useState<OpenDialog | null>(() =>
    keptDigestForm() === 'wanted' ? { form: 'wanted' } : null,
  );
  const [where, setWhere] = useState<WhereState | null>(() =>
    keptDigestForm() === 'source' ? { startsWith: '', startsAdding: true } : null,
  );
  const [tab, setTab] = useState<DigestTab>('jobs');
  const found = useFoundJobs({ api, digest, replaceJob, onWriteResume, onApplicationAdded });
  const searchSites = useSearchSites(api, tab === 'searches' && !where);
  const mainRef = useRef<HTMLElement | null>(null);
  const whereRef = useRef<HTMLButtonElement | null>(null);
  const isBack = useRef(false);
  // Whoever comes back from the lists goes on where they went there.
  useEffect(() => {
    if (isBack.current && !where) {
      isBack.current = false;
      whereRef.current?.focus();
    }
  }, [where]);
  const openWhere = (startsWith: SourcePart = '') => {
    setWhere({ startsWith, startsAdding: false });
    mainRef.current?.scrollTo?.({ top: 0 });
  };
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const goesToTab = useRef(false);
  // Whoever goes to another part from a dialog finds the keyboard there.
  useEffect(() => {
    if (goesToTab.current) {
      goesToTab.current = false;
      tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
    }
  });
  const loadDetails = useCallback(
    (id: string, signal: AbortSignal) => api.fetchFoundJob(id, signal),
    [api],
  );

  return (
    <main
      ref={mainRef}
      data-testid="digest-view"
      aria-label="Job Digest"
      // `relative` keeps hidden texts inside, which would let the whole window be scrolled.
      className="relative flex-1 overflow-y-auto bg-surface-base px-4 py-5 sm:px-6"
    >
      <div className="mx-auto max-w-5xl space-y-4">
        {where && digest ? (
          <WhereToLook
            api={api}
            digest={digest}
            jobDigest={jobDigest}
            {...where}
            onBack={() => {
              isBack.current = true;
              setWhere(null);
            }}
          />
        ) : (
          <>
            <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border-subtle pb-3">
              <div className="min-w-0 flex-1 basis-60 space-y-1">
                <h2 className="cursor-text select-text text-base font-semibold text-text-primary">
                  Job Digest
                </h2>
                <p className="cursor-text select-text text-xs wrap-anywhere text-text-muted">
                  {digest
                    ? describeWanted(digest)
                    : 'New jobs that fit you, from the lists of employers and job sites.'}
                </p>
              </div>
              {digest && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setDialog({ form: 'wanted' })}
                    className={secondaryButtonClass}
                  >
                    <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
                    What You Look For
                  </button>
                  <button
                    ref={whereRef}
                    type="button"
                    onClick={() => openWhere()}
                    className={secondaryButtonClass}
                  >
                    <ListChecks aria-hidden="true" className="h-3.5 w-3.5" />
                    Where and When to Look
                  </button>
                </div>
              )}
            </header>
            {(loadError || !digest) && (
              <LoadState
                error={loadError}
                loading="Loading your Job Digest..."
                onRetry={() => void load()}
              />
            )}
            {digest && (
              <>
                <LookPanel
                  jobDigest={jobDigest}
                  digest={digest}
                  onChooseWish={() => setDialog({ form: 'wanted' })}
                  onShowProblems={() => openWhere('problem')}
                />
                <div
                  ref={tabsRef}
                  className="flex flex-wrap items-center justify-between gap-3"
                >
                  <SegmentedTabs<DigestTab>
                    label="Parts of the Job Digest"
                    idBase={tabsId}
                    value={tab}
                    onChange={setTab}
                    tabs={[
                      { value: 'jobs', label: 'Found Jobs', icon: BriefcaseBusiness },
                      { value: 'searches', label: 'Searches to Open Yourself', icon: SearchCheck },
                    ]}
                  />
                  <SortControls
                    {...{ jobs: found, searches: searchSites.browse }[tab].sortProps}
                  />
                </div>
                <TabPanel idBase={tabsId} value={tab}>
                  {tab === 'jobs' && (
                    <FoundJobsPanel
                      found={found}
                      whenEmpty={whenEmpty(digest)}
                      isStudioBusy={isStudioBusy}
                      loadDetails={loadDetails}
                      onRead={({ id }) => setDialog({ form: 'posting', id })}
                      onOpenApplication={onOpenApplication}
                    />
                  )}
                  {tab === 'searches' && (
                    <SearchesPanel
                      found={searchSites}
                      onPaste={() => setDialog({ form: 'page' })}
                      onChooseWish={() => setDialog({ form: 'wanted' })}
                    />
                  )}
                </TabPanel>
              </>
            )}
          </>
        )}
      </div>

      {digest &&
        dialog &&
        createPortal(
          <DigestDialog
            api={api}
            digest={digest}
            sites={searchSites.sites}
            open={dialog}
            replace={replace}
            replaceJob={replaceJob}
            onShowNew={() => {
              found.showNew();
              setTab('jobs');
              setDialog(null);
              goesToTab.current = true;
            }}
            onClose={() => setDialog(null)}
          />,
          document.body,
        )}
      {found.incomplete &&
        createPortal(
          <IncompleteJobDialog
            incomplete={found.incomplete}
            onSave={found.complete}
            onClose={found.leaveIncomplete}
          />,
          document.body,
        )}
    </main>
  );
}
