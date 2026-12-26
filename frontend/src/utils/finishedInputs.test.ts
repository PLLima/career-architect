import { describe, expect, it } from 'vitest';
import type { CompileResponse } from '../api/types';
import { isJobFinished, withJobsOf, withoutPublishedJobs } from './finishedInputs';
import {
  type DocumentSlotState,
  type WorkspaceSlotKey,
  createEmptyDocSlot,
  createInitialWorkspaces,
} from './workspaceState';

const target = (company: string) => ({
  role: 'Engineer',
  company,
  country: 'France',
  eventName: '',
  jobDescription: '',
  applicationId: '',
});

const written = (company: string, latexCode = 'A'): DocumentSlotState => ({
  ...createEmptyDocSlot(target(company)),
  status: 'ready',
  latexCode,
  compileResult: { artifact_id: 'a1', sanitized_latex: 'A' } as CompileResponse,
});
const published = (company: string, latexCode = 'A'): DocumentSlotState => ({
  ...written(company, latexCode),
  savedArtifactId: 'a1',
  savedBlueprint: '',
});
const runFor = (company: string, slots: WorkspaceSlotKey[] = ['resume'], isComplete = true) => ({
  key: 'k',
  slots,
  request: target(company) as never,
  applicationId: '',
  isComplete,
});

/** A resume for Acme that is published. */
function finished() {
  const workspaces = createInitialWorkspaces();
  workspaces.targeted.run = runFor('Acme');
  workspaces.targeted.docs.resume = published('Acme');
  return workspaces;
}

describe('the details of a position', () => {
  it('have done their work once every document they asked for is published', () => {
    const workspaces = finished();
    expect(isJobFinished(workspaces, 'targeted', 'k')).toBe(true);
    expect(isJobFinished(workspaces, 'targeted', 'other details')).toBe(false);
    expect(isJobFinished(workspaces, 'networking', 'k')).toBe(false);
  });

  it('are still needed while the text or the plan was changed since', () => {
    const workspaces = finished();
    workspaces.targeted.docs.resume = published('Acme', 'B');
    expect(isJobFinished(workspaces, 'targeted', 'k')).toBe(false);
    workspaces.targeted.docs.resume = { ...published('Acme'), blueprint: '# Edited plan' };
    expect(isJobFinished(workspaces, 'targeted', 'k')).toBe(false);
  });

  it('are still needed by another document for the same company only', () => {
    const workspaces = finished();
    workspaces.networking.docs.resume = written('Beta');
    expect(isJobFinished(workspaces, 'targeted', 'k')).toBe(true);
    workspaces.networking.docs.resume = written('Acme');
    expect(isJobFinished(workspaces, 'targeted', 'k')).toBe(false);
    // A handout that was stopped before its text needs them too.
    workspaces.networking = {
      ...createInitialWorkspaces().networking,
      run: runFor('Acme', ['resume'], false),
      strategyResolution: { resolved_language: 'fr' } as never,
    };
    expect(isJobFinished(workspaces, 'targeted', 'k')).toBe(false);
  });
});

describe('the published documents of the Studio', () => {
  it('leave their place, while the others stay', () => {
    const workspaces = finished();
    workspaces.master.docs['baseline:en'] = published('none');
    workspaces.targeted.docs.cover_letter = written('Beta');
    const next = withoutPublishedJobs(workspaces);
    expect(next.targeted).toMatchObject({ activeSlot: 'cover_letter', run: null });
    expect(next.targeted.docs.resume).toEqual(createEmptyDocSlot());
    expect(next.targeted.docs.cover_letter).toBe(workspaces.targeted.docs.cover_letter);
    // Baseline CVs are written from the Career Database, not from what is typed.
    expect(next.master).toBe(workspaces.master);

    delete (workspaces.targeted.docs as Partial<typeof workspaces.targeted.docs>).cover_letter;
    expect(withoutPublishedJobs(workspaces).targeted).toEqual(createInitialWorkspaces().targeted);
  });

  it('stay when nothing is published, or when their run can still go on', () => {
    const workspaces = createInitialWorkspaces();
    workspaces.targeted.docs.resume = written('Acme');
    expect(withoutPublishedJobs(workspaces)).toBe(workspaces);
    const stopped = finished();
    stopped.targeted.run = runFor('Acme', ['resume', 'cover_letter'], false);
    expect(withoutPublishedJobs(stopped)).toBe(stopped);
  });

  it('come back next to what was written since', () => {
    const before = finished();
    const now = createInitialWorkspaces();
    now.targeted.docs.cover_letter = written('Beta');
    now.master.docs['baseline:en'] = written('none');
    const next = withJobsOf(now, before);
    expect(next.targeted.docs.resume).toBe(before.targeted.docs.resume);
    expect(next.targeted.docs.cover_letter).toBe(now.targeted.docs.cover_letter);
    expect(next.targeted.run).toBe(before.targeted.run);
    expect(next.master).toBe(now.master);
  });
});
