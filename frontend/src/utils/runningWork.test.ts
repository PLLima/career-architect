import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { describeWork, trackWork, useRunningWork } from './runningWork';

describe('running work', () => {
  it.each([
    ['POST', '/api/pipeline/stream', 'run', 'Writing a document'],
    ['POST', '/api/latex/fix', 'run', 'Repairing a document'],
    ['POST', '/api/latex/compile', 'run', 'Creating a PDF'],
    ['POST', '/api/linkedin/posts', 'run', 'Writing for LinkedIn'],
    ['POST', '/api/intake/draft', 'run', 'Drafting entries from your notes'],
    ['POST', '/api/jd/extract-file', 'run', 'Reading a job posting'],
    ['POST', '/api/github/repos/ada/engine/suggestions', 'run', 'Writing repository suggestions'],
    ['POST', '/api/applications/a-1/suggestions', 'run', 'Putting an application in English'],
    ['POST', '/api/applications/a-1/match', 'run', 'Checking how well a position matches'],
    ['POST', '/api/documents/save', 'save', 'Saving a document'],
    ['POST', '/api/artifacts/export-local', 'save', 'Saving files to a folder'],
    ['POST', '/api/profile/documents/save-local', 'save', 'Saving files to a folder'],
    ['POST', '/api/profile/deploy-portfolio', 'save', 'Updating your website'],
    ['PUT', '/api/github/profile-readme', 'save', 'Publishing your GitHub profile'],
    ['PATCH', '/api/github/repos/ada/engine', 'save', 'Updating a GitHub repository'],
    ['POST', '/api/media/signature', 'save', 'Updating your photo and signature'],
    ['DELETE', '/api/media/assets/ProfilePhoto.jpg', 'save', 'Deleting a media file'],
    ['DELETE', '/api/profile/documents/resumes/r1', 'save', 'Deleting a document'],
    ['POST', '/api/profile/sections/projects?hide_on_website=p1', 'save', 'Saving to your Career Database'],
    ['POST', '/api/intake/commit', 'save', 'Saving to your Career Database'],
    ['POST', '/api/applications', 'save', 'Adding an application'],
    ['PUT', '/api/applications/a-1/stages', 'save', 'Updating an application'],
    ['DELETE', '/api/applications/a-1', 'save', 'Deleting an application'],
    ['POST', '/api/digest/look', 'look', 'Looking for jobs'],
    ['PUT', '/api/digest/settings', 'save', 'Updating your Job Digest'],
    ['PUT', '/api/digest/routine', 'save', 'Updating your Job Digest'],
    ['PUT', '/api/digest/sources', 'save', 'Updating your Job Digest'],
    ['DELETE', '/api/digest/sources/own-1', 'save', 'Updating your Job Digest'],
    ['POST', '/api/digest/copied-page', 'save', 'Updating your Job Digest'],
    ['PUT', '/api/digest/jobs/j-1/decision', 'save', 'Updating your Job Digest'],
    ['POST', '/api/digest/jobs/j-1/application', 'save', 'Adding an application'],
    ['POST', '/api/something/new', 'save', 'Saving your changes'],
  ])('%s %s is a %s', (method, path, kind, label) => {
    expect(describeWork(method, path)).toEqual({ kind, label });
  });

  it('leaves out reading and short checks', () => {
    expect(describeWork('GET', '/api/profile')).toBeNull();
    expect(describeWork('POST', '/api/strategy/resolve')).toBeNull();
    expect(describeWork('POST', '/api/pipeline/clarify')).toBeNull();
    // A page can be read again, and the link stays in its field.
    expect(describeWork('POST', '/api/links/read')).toBeNull();
    expect(describeWork('POST', '/api/digest/sources')).toBeNull();
    expect(describeWork('POST', '/api/digest/sources/check')).toBeNull();
    expect(describeWork('POST', '/api/digest/sources/acme/check')).toBeNull();
    expect(describeWork('POST', '/api/digest/jobs/j-1/text')).toBeNull();
    expect(describeWork('POST', '/api/pipeline/starting-resumes')).toBeNull();
    expect(describeWork('POST', '/api/profile/sections/skills/similar')).toBeNull();
  });

  it('lists work until it ends, even when it fails', async () => {
    const { result } = renderHook(() => useRunningWork());
    let finish = () => {};
    let done: Promise<unknown> = Promise.resolve();
    act(() => {
      done = trackWork('POST', '/api/documents/save', () => new Promise<void>((resolve) => {
        finish = resolve;
      }));
    });
    expect(result.current.map((task) => task.label)).toEqual(['Saving a document']);
    await act(async () => {
      await expect(
        trackWork('POST', '/api/latex/fix', () => Promise.reject(new Error('offline'))),
      ).rejects.toThrow('offline');
    });
    expect(result.current).toHaveLength(1);
    await act(async () => {
      finish();
      await done;
    });
    expect(result.current).toEqual([]);
  });
});
