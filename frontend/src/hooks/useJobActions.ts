import { useEffect, useRef, useState } from 'react';
import type { Application } from '../api/applicationTypes';
import type { StudioApiClient } from '../api/client';
import type { FoundJob, JobDecision, MissingJobDetails } from '../api/digestTypes';
import { announce } from '../utils/announce';
import { errorMessage } from '../utils/errorMessage';
import { companyOf } from '../utils/jobNames';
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

/** A job whose list does not say everything that an application needs. */
export interface IncompleteJob {
  job: FoundJob;
  aim: JobAim;
}

const NO_TEXT = 'The page of this job has no text that the app can read.';
const NOT_ADDED = 'The job could not be added to your applications.';

export const lacksCompany = (job: FoundJob): boolean => !companyOf(job);
export const lacksCountry = ({ countries }: FoundJob): boolean => countries.length === 0;

const saidAfter = (decision: JobDecision, before: JobDecision): string =>
  decision === 'saved'
    ? 'Job saved.'
    : decision === 'dismissed'
      ? 'Marked as not for you.'
      : before === 'saved'
        ? 'The job is no longer saved.'
        : 'The job is back on the list.';

export interface JobActionsOptions {
  api: StudioApiClient;
  replaceJob: JobDigest['replaceJob'];
  onWriteResume: (application: Application) => void;
  /** Said when there may be one more. */
  onApplicationAdded: () => void;
  /** With the job as it was before. */
  onDecided: (job: FoundJob) => void;
}

/** What a person can do with a found job, and how far that is for each. */
export function useJobActions({
  api,
  replaceJob,
  onWriteResume,
  onApplicationAdded,
  onDecided,
}: JobActionsOptions) {
  const [works, setWorks] = useState<Readonly<Record<string, JobWork | undefined>>>({});
  const [incomplete, setIncomplete] = useState<IncompleteJob | null>(null);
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

  const setWork = (id: string, work?: JobWork) =>
    setWorks((shown) => ({ ...shown, [id]: work }));

  const decide = async (job: FoundJob, decision: JobDecision) => {
    setWork(job.id, { step: 'deciding' });
    try {
      replaceJob(job.id, await api.decideOnJob(job.id, decision));
      onDecided(job);
      setWork(job.id);
      announce(saidAfter(decision, job.decision));
    } catch (err) {
      setWork(job.id, { error: errorMessage(err, 'The change could not be saved.') });
    }
  };

  /** A job with what its page says, or `null` when that could not be read. */
  const readPage = async (job: FoundJob, aim: JobAim): Promise<FoundJob | null> => {
    const controller = new AbortController();
    readings.current.set(job.id, controller);
    setWork(job.id, { step: 'reading' });
    try {
      const found = await api.readFoundJob(job.id, controller.signal);
      replaceJob(job.id, found);
      setWork(job.id, found.has_text ? undefined : { error: NO_TEXT, aim });
      return found.has_text ? found : null;
    } catch (err) {
      const error = errorMessage(err, 'The page of this job could not be read.');
      setWork(job.id, controller.signal.aborted ? undefined : { error, aim });
      return null;
    } finally {
      readings.current.delete(job.id);
    }
  };

  /** Adds a job, and goes on with what it was added for. */
  const store = async (job: FoundJob, aim: JobAim, missing: MissingJobDetails) => {
    const application = await api.addFoundJobToApplications(job.id, missing);
    replaceJob(job.id, { application_id: application.id });
    onApplicationAdded();
    if (aim === 'application') {
      announce('Added to Applications.');
    } else if (!isLeft.current) {
      // Whoever went on somewhere else is not taken away from there.
      onWriteResume(application);
    }
  };

  const add = async (job: FoundJob, aim: JobAim, withoutText = false) => {
    const isKnown = job.application_id !== null;
    const read =
      isKnown || job.has_text || withoutText ? job : await readPage(job, aim);
    if (!read) {
      return;
    }
    if (!isKnown && (lacksCompany(read) || lacksCountry(read))) {
      setWork(job.id);
      setIncomplete({ job: read, aim });
      return;
    }
    setWork(job.id, { step: 'adding' });
    try {
      await store(read, aim, {});
      setWork(job.id);
    } catch (err) {
      setWork(job.id, { error: errorMessage(err, NOT_ADDED) });
    }
  };

  return {
    workOn: (id: string): JobWork => works[id] ?? {},
    decide: (job: FoundJob, decision: JobDecision) => void decide(job, decision),
    add: (job: FoundJob, aim: JobAim, withoutText?: boolean) => void add(job, aim, withoutText),
    stopReading: (id: string) => readings.current.get(id)?.abort(),
    /** The job that waits for what its list does not say. */
    incomplete,
    /** Adds it with that, or gives why it could not be added. */
    complete: async ({ job, aim }: IncompleteJob, missing: MissingJobDetails) => {
      try {
        await store(job, aim, missing);
        setIncomplete(null);
        return '';
      } catch (err) {
        return errorMessage(err, NOT_ADDED);
      }
    },
    leaveIncomplete: () => setIncomplete(null),
  };
}

export type JobActions = ReturnType<typeof useJobActions>;
