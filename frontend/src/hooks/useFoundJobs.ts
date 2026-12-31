import { useMemo, useState } from 'react';
import type { Digest, FoundJob, JobDecision } from '../api/digestTypes';
import {
  JOB_BROWSE,
  type JobContext,
  PART_FILTER,
  bestFirst,
  jobText,
} from '../components/digest/jobBrowse';
import { JOB_PARTS, type JobPart, PART_TONES, isInPart } from '../components/digest/digestMeta';
import { barWithoutPart, withPart } from '../components/digest/partBar';
import { useBrowse } from './useBrowse';
import type { JobDigest } from './useJobDigest';
import { type JobActionsOptions, useJobActions } from './useJobActions';

const NO_JOBS: FoundJob[] = [];
const NOTHING_DECIDED: JobContext['justDecided'] = new Map();

interface FoundJobsOptions extends Omit<JobActionsOptions, 'onDecided'> {
  digest: Digest | null;
  replaceJob: JobDigest['replaceJob'];
}

/** The list of found jobs with what can be done with each. */
export function useFoundJobs({ digest, ...options }: FoundJobsOptions) {
  const jobs = digest?.jobs ?? NO_JOBS;
  const [justDecided, setJustDecided] = useState(NOTHING_DECIDED);
  const actions = useJobActions({
    ...options,
    onDecided: (job) =>
      setJustDecided((before) =>
        before.has(job.id) ? before : new Map([...before, [job.id, job.decision]]),
      ),
  });

  const items = useMemo(() => bestFirst(jobs), [jobs]);
  const ctx = useMemo<JobContext>(() => ({ justDecided }), [justDecided]);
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

  return {
    ...actions,
    jobs: browse.pageItems,
    hasMatches: browse.visible.length > 0,
    part,
    tiles: (Object.keys(JOB_PARTS) as JobPart[]).map((value) => ({
      value,
      label: JOB_PARTS[value],
      tone: PART_TONES[value],
      count: jobs.filter((job) => isInPart(job, value)).length,
    })),
    showPart: (value: JobPart) => changeList(withPart(barProps.state, PART_FILTER, value)),
    /** Only the new ones, whatever the list was searched and filtered for. */
    showNew: () => {
      barProps.onQueryChange('');
      changeList({ ...barProps.state, filters: { [PART_FILTER]: 'new' } });
    },
    sortProps: { ...sortProps, onChange: changeList },
    barProps: {
      ...barWithoutPart({ ...barProps, onChange: changeList }, PART_FILTER),
      visibleCount: total,
      totalCount: jobs.filter(belongs).length,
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
    /** What was decided before, for a job that no longer belongs here. */
    decidedBefore: (job: FoundJob): JobDecision | undefined =>
      job.decision === 'dismissed' && part !== 'dismissed' ? justDecided.get(job.id) : undefined,
  };
}

export type FoundJobs = ReturnType<typeof useFoundJobs>;
