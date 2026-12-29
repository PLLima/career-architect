import { useEffect, useMemo, useRef, useState } from 'react';
import type { Application } from '../api/applicationTypes';
import type { StudioApiClient } from '../api/client';
import type { Digest, FoundJob, JobDecision } from '../api/digestTypes';
import {
  JOB_BROWSE,
  type JobContext,
  PART_FILTER,
  jobText,
  newestFirst,
} from '../components/digest/digestBrowse';
import { JOB_PARTS, type JobPart, isInPart } from '../components/digest/digestMeta';
import { announce } from '../utils/announce';
import { errorMessage } from '../utils/errorMessage';
import { useBrowse } from './useBrowse';
import type { JobDigest } from './useJobDigest';

/** What a job is added to the applications for. */
export type JobAim = 'application' | 'resume';

/** What is being done with a job, or why that did not work. */
export interface JobWork {
  step?: 'deciding' | 'reading' | 'adding';
  error?: string;
  /** What could go on without the text of the job, when its page could not be read. */
  aim?: JobAim;
}

const NO_JOBS: FoundJob[] = [];
const NOTHING_DECIDED: JobContext['justDecided'] = new Map();
const NO_TEXT = 'The page of this job has no text that the app can read.';

const saidAfter = (decision: JobDecision, before: JobDecision): string =>
  decision === 'saved'
    ? 'Job saved.'
    : decision === 'dismissed'
      ? 'Marked as not for you.'
      : before === 'saved'
        ? 'The job is no longer saved.'
        : 'The job is back on the list.';

interface FoundJobsOptions {
  api: StudioApiClient;
  digest: Digest | null;
  replaceJob: JobDigest['replaceJob'];
  onWriteResume: (application: Application) => void;
  /** Said when there may be one more. */
  onApplicationAdded: () => void;
}

/** The list of found jobs with what can be done with each. */
export function useFoundJobs({
  api,
  digest,
  replaceJob,
  onWriteResume,
  onApplicationAdded,
}: FoundJobsOptions) {
  const jobs = digest?.jobs ?? NO_JOBS;
  const [justDecided, setJustDecided] = useState(NOTHING_DECIDED);
  const [works, setWorks] = useState<Readonly<Record<string, JobWork | undefined>>>({});
  const readings = useRef(new Map<string, AbortController>());
  const isLeft = useRef(false);
  useEffect(() => {
    const running = readings.current;
    isLeft.current = false;
    return () => {
      isLeft.current = true;
      running.forEach((controller) => controller.abort());
    };
  }, []);

  const items = useMemo(() => newestFirst(jobs), [jobs]);
  const sources = digest?.sources;
  const ctx = useMemo<JobContext>(
    () => ({
      sourceNames: new Map(sources?.map(({ key, name }) => [key, name])),
      justDecided,
    }),
    [sources, justDecided],
  );
  const browse = useBrowse({ items, config: JOB_BROWSE, ctx, searchText: jobText });

  /** Any change of the list takes away what no longer belongs on it. */
  const afresh =
    <A extends unknown[]>(change: (...args: A) => void) =>
    (...args: A) => {
      setJustDecided(NOTHING_DECIDED);
      change(...args);
    };
  const { sortProps, barProps, paginationProps } = browse;
  const part = (barProps.state.filters[PART_FILTER] ?? '') as JobPart;
  const changeList = afresh(barProps.onChange);
  const belongs = (job: FoundJob) => isInPart(job, part);
  const total = browse.visible.filter(belongs).length;

  const setWork = (id: string, work?: JobWork) =>
    setWorks((shown) => ({ ...shown, [id]: work }));

  const decide = async (job: FoundJob, decision: JobDecision) => {
    setWork(job.id, { step: 'deciding' });
    try {
      const decided = await api.decideOnJob(job.id, decision);
      replaceJob(job.id, decided);
      setJustDecided((before) =>
        before.has(job.id) ? before : new Map([...before, [job.id, job.decision]]),
      );
      setWork(job.id);
      announce(saidAfter(decision, job.decision));
    } catch (err) {
      setWork(job.id, { error: errorMessage(err, 'The change could not be saved.') });
    }
  };

  /** Reads the page of a job that is only known from a list; `false` when that did not work. */
  const readFirst = async (job: FoundJob, aim: JobAim): Promise<boolean> => {
    const controller = new AbortController();
    readings.current.set(job.id, controller);
    setWork(job.id, { step: 'reading' });
    try {
      const found = await api.readFoundJob(job.id, controller.signal);
      replaceJob(job.id, found);
      if (!found.has_text) {
        setWork(job.id, { error: NO_TEXT, aim });
      }
      return found.has_text;
    } catch (err) {
      setWork(
        job.id,
        controller.signal.aborted
          ? undefined
          : { error: errorMessage(err, 'The page of this job could not be read.'), aim },
      );
      return false;
    } finally {
      readings.current.delete(job.id);
    }
  };

  const add = async (job: FoundJob, aim: JobAim, withoutText = false) => {
    if (!job.has_text && !withoutText && !(await readFirst(job, aim))) {
      return;
    }
    setWork(job.id, { step: 'adding' });
    try {
      const application = await api.addFoundJobToApplications(job.id);
      replaceJob(job.id, { application_id: application.id });
      setWork(job.id);
      onApplicationAdded();
      if (aim === 'application') {
        announce('Added to Applications.');
      } else if (!isLeft.current) {
        // Whoever went on somewhere else is not taken away from there.
        onWriteResume(application);
      }
    } catch (err) {
      setWork(job.id, {
        error: errorMessage(err, 'The job could not be added to your applications.'),
      });
    }
  };

  return {
    jobs: browse.pageItems,
    hasMatches: browse.visible.length > 0,
    part,
    tiles: (Object.keys(JOB_PARTS) as JobPart[]).map((value) => ({
      value,
      label: JOB_PARTS[value],
      count: jobs.filter((job) => isInPart(job, value)).length,
    })),
    showPart: (value: JobPart) =>
      changeList({
        ...barProps.state,
        filters: { ...barProps.state.filters, [PART_FILTER]: value },
      }),
    /** Only the new ones, whatever the list was searched and filtered for. */
    showNew: () => {
      barProps.onQueryChange('');
      changeList({ ...barProps.state, filters: { [PART_FILTER]: 'new' } });
    },
    sortProps: { ...sortProps, onChange: changeList },
    barProps: {
      ...barProps,
      filters: barProps.filters.filter(({ def }) => def.key !== PART_FILTER),
      visibleCount: total,
      totalCount: jobs.filter(belongs).length,
      onChange: changeList,
      onQueryChange: afresh(barProps.onQueryChange),
    },
    paginationProps: {
      ...paginationProps,
      firstIndex: Math.min(paginationProps.firstIndex, total),
      lastIndex: Math.min(paginationProps.lastIndex, total),
      total,
      onPageChange: afresh(paginationProps.onPageChange),
      onPageSizeChange: afresh(paginationProps.onPageSizeChange),
    },
    workOn: (id: string): JobWork => works[id] ?? {},
    /** What was decided before, for a job that no longer belongs here. */
    decidedBefore: (job: FoundJob): JobDecision | undefined =>
      job.decision === 'dismissed' && part !== 'dismissed' ? justDecided.get(job.id) : undefined,
    decide: (job: FoundJob, decision: JobDecision) => void decide(job, decision),
    add: (job: FoundJob, aim: JobAim, withoutText?: boolean) => void add(job, aim, withoutText),
    stopReading: (id: string) => readings.current.get(id)?.abort(),
  };
}

export type FoundJobs = ReturnType<typeof useFoundJobs>;
