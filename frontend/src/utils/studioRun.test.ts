import { describe, expect, it } from 'vitest';
import type { GenerateRequest } from '../api/types';
import { documentsLeft, finishedWork, readRun, runKey } from './studioRun';
import { createInitialWorkspaces } from './workspaceState';

const REQUEST: GenerateRequest = {
  language: 'auto',
  strategy: 'targeted_resume',
  company: 'Acme',
  country: 'France',
  job_description: 'Python.',
  provider: 'gemini',
  gemini_tier: 'free',
};
const RUN = {
  key: 'k',
  slots: ['resume' as const],
  request: REQUEST,
  applicationId: 'a-1',
  isComplete: false,
};

describe('a run that can go on', () => {
  it('is the same run with another model, and another one for another job', () => {
    expect(runKey(REQUEST)).toBe(runKey({ ...REQUEST, provider: 'ollama', gemini_tier: undefined }));
    expect(runKey(REQUEST)).not.toBe(runKey({ ...REQUEST, company: 'Other' }));
  });

  it('has nothing left when it left nothing, or finished', () => {
    const { targeted } = createInitialWorkspaces();
    expect(documentsLeft(targeted)).toEqual([]);
    expect(finishedWork(targeted)).toBeUndefined();
    targeted.run = RUN;
    expect(documentsLeft(targeted)).toEqual([]);
    targeted.docs.resume.blueprint = '# Plan';
    expect(documentsLeft(targeted)).toEqual(['resume']);
    // An application whose research is missing was written in the usual language.
    expect(finishedWork(targeted)?.documents[0]).toMatchObject({ language: 'en' });
    // A finished text stays finished when its plan was emptied by hand.
    targeted.docs.resume = { ...targeted.docs.resume, blueprint: '', latexCode: 'TEX' };
    expect(finishedWork(targeted)?.documents[0]).toMatchObject({ blueprint: '', is_written: true });
    targeted.run = { ...RUN, isComplete: true };
    expect(documentsLeft(targeted)).toEqual([]);
  });

  it('is read again only when it is whole', () => {
    const known = ['resume', 'cover_letter'] as const;
    expect(readRun(RUN, known)).toEqual(RUN);
    // An earlier version did not keep the application.
    expect(readRun({ ...RUN, applicationId: undefined }, known)?.applicationId).toBe('');
    expect(readRun({ ...RUN, slots: ['resume', 'gone'] }, known)?.slots).toEqual(['resume']);
    for (const damaged of [
      null,
      { ...RUN, key: 3 },
      { ...RUN, slots: ['gone'] },
      { ...RUN, slots: 'resume' },
      { ...RUN, request: 'text' },
    ]) {
      expect(readRun(damaged, known)).toBeNull();
    }
  });
});
