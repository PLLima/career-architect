import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepAttachments, loadKeptAttachments } from './keptAttachments';
import { loadStoredObject, saveStoredRecord } from './storedRecord';
import { LAST_CHANGES_KEY, forgetOldWork, goesOn, noteChange, saveWork } from './workAge';
import { APPLICATION_DRAFT_KEY, UNSAVED_DOCUMENTS_KEY } from './workKeys';
import { ENTRY_DRAFT_KEY } from './unsavedForms';

const DRAFT = { kind: 'new', id: '', draft: { role: 'TEST Intern' } };
const inDays = (days: number) => new Date(Date.UTC(2027, 0, 1 + days, 12));
const at = (days: number) => vi.setSystemTime(inDays(days));

describe('workAge', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    at(0);
  });
  afterEach(() => {
    vi.useRealTimers();
    window.localStorage.clear();
  });

  it('removes a job posting 60 days after its last change, and not before', () => {
    saveWork(APPLICATION_DRAFT_KEY, DRAFT);
    expect(goesOn(APPLICATION_DRAFT_KEY)).toEqual(inDays(60));
    at(40);
    // Opening the form again keeps the same values, which is no change.
    saveWork(APPLICATION_DRAFT_KEY, DRAFT);
    expect(goesOn(APPLICATION_DRAFT_KEY)).toEqual(inDays(60));
    at(59);
    forgetOldWork();
    expect(loadStoredObject(APPLICATION_DRAFT_KEY)).toEqual(DRAFT);

    const changed = { ...DRAFT, draft: { role: 'TEST Trainee' } };
    saveWork(APPLICATION_DRAFT_KEY, changed);
    at(118);
    forgetOldWork();
    expect(loadStoredObject(APPLICATION_DRAFT_KEY)).toEqual(changed);
    at(119);
    forgetOldWork();
    expect(window.localStorage.getItem(APPLICATION_DRAFT_KEY)).toBeNull();
  });

  it('removes unpublished documents with the attachments they were written from', async () => {
    const file = new File(['x'], 'posting.pdf', { type: 'application/pdf' });
    const attachment = {
      id: 'a',
      name: file.name,
      kind: 'pdf',
      category: 'pdf',
      phase: 'attached',
      file,
    } as const;
    await keepAttachments('studio', [attachment as never]);
    await keepAttachments('intake', [attachment as never]);
    saveWork(UNSAVED_DOCUMENTS_KEY, { form: {} });
    at(60);
    forgetOldWork();
    expect(window.localStorage.getItem(UNSAVED_DOCUMENTS_KEY)).toBeNull();
    expect(await loadKeptAttachments('studio')).toEqual([]);
    // The notes of the Career Intake and their files stay.
    expect(await loadKeptAttachments('intake')).toHaveLength(1);
  });

  it('counts from today for work without a day, or with one in the future', () => {
    // An earlier version kept no day.
    saveStoredRecord(APPLICATION_DRAFT_KEY, DRAFT);
    forgetOldWork();
    expect(goesOn(APPLICATION_DRAFT_KEY)).toEqual(inDays(60));
    // The clock of the computer was wrong once.
    noteChange(UNSAVED_DOCUMENTS_KEY, inDays(4_000));
    forgetOldWork();
    expect(goesOn(UNSAVED_DOCUMENTS_KEY)).toEqual(inDays(60));
    window.localStorage.setItem(LAST_CHANGES_KEY, JSON.stringify({ [APPLICATION_DRAFT_KEY]: 'x' }));
    at(500);
    forgetOldWork();
    expect(loadStoredObject(APPLICATION_DRAFT_KEY)).toEqual(DRAFT);
  });

  it('never removes anything else', () => {
    saveWork(ENTRY_DRAFT_KEY, DRAFT);
    expect(goesOn(ENTRY_DRAFT_KEY)).toBeNull();
    at(5_000);
    forgetOldWork();
    expect(loadStoredObject(ENTRY_DRAFT_KEY)).toEqual(DRAFT);
  });

  it.each(['status', 'stages', 'details'])('keeps a change to the %s of an application', (kind) => {
    const change = { kind, id: 'a-1', draft: { status: 'interview' } };
    saveWork(APPLICATION_DRAFT_KEY, change);
    expect(goesOn(APPLICATION_DRAFT_KEY)).toBeNull();
    at(5_000);
    forgetOldWork();
    expect(loadStoredObject(APPLICATION_DRAFT_KEY)).toEqual(change);
  });
});
