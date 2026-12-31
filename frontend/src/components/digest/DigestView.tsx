import { BriefcaseBusiness, ListChecks, SearchCheck, SlidersHorizontal } from 'lucide-react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Application } from '../../api/applicationTypes';
import type { StudioApiClient } from '../../api/client';
import type { Digest } from '../../api/digestTypes';
import { useFoundJobs } from '../../hooks/useFoundJobs';
import type { JobDigest } from '../../hooks/useJobDigest';
import { useSearchSites } from '../../hooks/useSearchSites';
import { keptDigestForms } from '../../utils/unsavedForms';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { SegmentedTabs, TabPanel } from '../ui/SegmentedTabs';
import { SortControls } from '../ui/SortControls';
import { TONES } from '../ui/tones';
import { CopiedPageDialog } from './CopiedPageDialog';
import { describeWanted } from './digestMeta';
import { FoundJobsPanel } from './FoundJobsPanel';
import { IncompleteJobDialog } from './IncompleteJobDialog';
import { LoadState } from './LoadState';
import { LookPanel } from './LookPanel';
import { PostingTextDialog } from './PostingTextDialog';
import { SearchesPanel } from './SearchesPanel';
import type { SourcePart } from './sourceMeta';
import { WantedPanel } from './WantedPanel';
import { WhereToLook } from './WhereToLook';
import type { WishPart } from './wishParts';

export interface DigestViewProps {
  api: StudioApiClient;
  jobDigest: JobDigest;
  isStudioBusy: boolean;
  onWriteResume: (application: Application) => void;
  onOpenApplication: (id: string) => void;
  onApplicationAdded: () => void;
}

type DigestTab = 'jobs' | 'wanted' | 'searches';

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
  const [isPasting, setPasting] = useState(false);
  const [readId, setReadId] = useState('');
  // It begins with the form that somebody left without saving, if there is one.
  const [where, setWhere] = useState<WhereState | null>(() =>
    keptDigestForms().includes('source') ? { startsWith: '', startsAdding: true } : null,
  );
  const [tab, setTab] = useState<DigestTab>(() =>
    keptDigestForms().includes('wanted') ? 'wanted' : 'jobs',
  );
  const [goesTo, setGoesTo] = useState<{ part: WishPart } | null>(null);
  // What somebody changed and did not save yet does not count for the jobs.
  const hasUnsavedWish = useMemo(
    () => tab !== 'wanted' && keptDigestForms().includes('wanted'),
    [tab],
  );
  const [footer, setFooter] = useState<HTMLElement | null>(null);
  const found = useFoundJobs({ api, digest, replaceJob, onWriteResume, onApplicationAdded });
  const readJob = digest?.jobs.find(({ id }) => id === readId);
  const searchSites = useSearchSites(api, tab === 'searches' && !where);
  const scrollRef = useRef<HTMLDivElement | null>(null);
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
    scrollRef.current?.scrollTo?.({ top: 0 });
  };
  const openTab = (next: DigestTab) => {
    setGoesTo(null);
    setTab(next);
  };
  const openWanted = (part: WishPart) => {
    setTab('wanted');
    setGoesTo({ part });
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
      data-testid="digest-view"
      aria-label="Job Digest"
      className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface-base"
    >
      <div
        ref={scrollRef}
        // `relative` keeps hidden texts inside, which would let the whole window be scrolled.
        className="relative flex-1 overflow-y-auto px-4 py-5 sm:px-6"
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
                  <button
                    ref={whereRef}
                    type="button"
                    onClick={() => openWhere()}
                    className={secondaryButtonClass}
                  >
                    <ListChecks aria-hidden="true" className="h-3.5 w-3.5" />
                    Where and When to Look
                  </button>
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
                    onChooseWish={() => openWanted('fields')}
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
                      onChange={openTab}
                      tabs={[
                        { value: 'jobs', label: 'Found Jobs', icon: BriefcaseBusiness },
                        { value: 'wanted', label: 'What You Look For', icon: SlidersHorizontal },
                        { value: 'searches', label: 'Searches to Open Yourself', icon: SearchCheck },
                      ]}
                    />
                    {tab !== 'wanted' && (
                      <SortControls
                        {...{ jobs: found, searches: searchSites.browse }[tab].sortProps}
                      />
                    )}
                  </div>
                  <TabPanel idBase={tabsId} value={tab} className="space-y-4">
                    {hasUnsavedWish && (
                      <p
                        className={`cursor-text select-text rounded-lg border px-3 py-2 text-xs ${TONES.neutral.pill}`}
                      >
                        You changed what you look for, but did not save it yet.{' '}
                        <button
                          type="button"
                          onClick={() => openTab('wanted')}
                          className="cursor-pointer font-medium underline underline-offset-2"
                        >
                          Go to the Changes
                        </button>
                      </p>
                    )}
                    {tab === 'jobs' && (
                      <FoundJobsPanel
                        found={found}
                        digest={digest}
                        whenEmpty={whenEmpty(digest)}
                        isStudioBusy={isStudioBusy}
                        loadDetails={loadDetails}
                        onRead={({ id }) => setReadId(id)}
                        onOpenApplication={onOpenApplication}
                        onChangeWish={openWanted}
                      />
                    )}
                    {tab === 'wanted' && (
                      <WantedPanel
                        api={api}
                        digest={digest}
                        goesTo={goesTo}
                        footer={footer}
                        replace={replace}
                      />
                    )}
                    {tab === 'searches' && (
                      <SearchesPanel
                        found={searchSites}
                        onPaste={() => setPasting(true)}
                        onChooseWish={() => openWanted('fields')}
                      />
                    )}
                  </TabPanel>
                </>
              )}
            </>
          )}
        </div>

        {isPasting &&
          createPortal(
            <CopiedPageDialog
              api={api}
              sites={searchSites.sites}
              replace={replace}
              onShowNew={() => {
                found.showNew();
                openTab('jobs');
                setPasting(false);
                goesToTab.current = true;
              }}
              onClose={() => setPasting(false)}
            />,
            document.body,
          )}
        {readJob &&
          createPortal(
            <PostingTextDialog
              api={api}
              job={readJob}
              replaceJob={replaceJob}
              steps={{
                isBusy: found.workOn(readJob.id).step !== undefined,
                isStudioBusy,
                onAdd: (aim) => found.add(readJob, aim),
                onOpenApplication,
              }}
              onClose={() => setReadId('')}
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
      </div>
      <div ref={setFooter} />
    </main>
  );
}
