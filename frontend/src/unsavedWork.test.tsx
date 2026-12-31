import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { CompileResponse } from './api/types';
import { loadUnsavedIntake } from './components/intake/unsavedIntake';
import { keptDraftOf } from './hooks/useKeptDraft';
import { makeDigest } from './test/digest';
import { createMockApi } from './test/mockStudioApi';
import { INITIAL_FORM } from './utils/studioRequests';
import { collectUnsavedDocuments, restoreStudio } from './utils/unsavedDocuments';
import { unsavedForms } from './utils/unsavedForms';
import { LAST_CHANGES_KEY } from './utils/workAge';
import { createInitialWorkspaces } from './utils/workspaceState';
import {
  APPLICATION_DRAFT_KEY,
  DIGEST_DRAFT_KEY,
  ENTRY_DRAFT_KEY,
  PROFILE_DRAFT_KEY,
  SOURCE_DRAFT_KEY,
  UNSAVED_DOCUMENTS_KEY,
  UNSAVED_INTAKE_KEY,
} from './utils/workKeys';

const LATEX = '\\documentclass{article}';
const FORM = { ...INITIAL_FORM, role: 'Engineer', company: 'Acme', country: 'France' };

/** What the app keeps for a resume and a letter that nobody has published. */
function keepUnpublished() {
  const workspaces = createInitialWorkspaces();
  const { targeted } = workspaces;
  targeted.resolvedRole = 'engineer';
  targeted.docs.resume = { ...targeted.docs.resume, latexCode: LATEX, blueprint: '# Plan' };
  targeted.docs.cover_letter = { ...targeted.docs.cover_letter, blueprint: '# Letter plan' };
  window.localStorage.setItem(
    UNSAVED_DOCUMENTS_KEY,
    JSON.stringify(collectUnsavedDocuments(FORM, workspaces)),
  );
}

describe('documents nobody has published yet', () => {
  it('are kept until they are published, and again once they are edited', () => {
    const workspaces = createInitialWorkspaces();
    expect(collectUnsavedDocuments(INITIAL_FORM, workspaces)).toBeNull();
    const doc = workspaces.master.docs['baseline:fr'];
    doc.latexCode = LATEX;
    expect(collectUnsavedDocuments(FORM, workspaces)?.workspaces.master?.docs).toEqual({
      'baseline:fr': {
        latexCode: LATEX,
        blueprint: '',
        entryIds: [],
        strategyResolution: null,
        target: null,
      },
    });
    doc.compileResult = { artifact_id: 'a1', sanitized_latex: LATEX } as CompileResponse;
    doc.savedArtifactId = 'a1';
    doc.savedBlueprint = '';
    expect(collectUnsavedDocuments(INITIAL_FORM, workspaces)).toBeNull();
    doc.latexCode += ' edited';
    expect(collectUnsavedDocuments(INITIAL_FORM, workspaces)).not.toBeNull();
  });

  it('come back with the settings they were written for', () => {
    keepUnpublished();
    const { form, workspaces, count } = restoreStudio();
    expect(count).toBe(2);
    expect(form).toEqual(FORM);
    expect(workspaces.targeted.resolvedRole).toBe('engineer');
    expect(workspaces.targeted.activeTab).toBe('latex');
    expect(workspaces.targeted.docs.resume).toMatchObject({
      status: 'ready',
      latexCode: LATEX,
      compileResult: null,
    });
    expect(workspaces.targeted.docs.cover_letter.status).toBe('idle');
  });

  it('never stop the app from starting when the copy is damaged', () => {
    for (const stored of [
      '{oops',
      '{"workspaces":3}',
      '{"workspaces":{"master":{"docs":{"baseline:en":{"latexCode":3}}},"targeted":4}}',
    ]) {
      window.localStorage.setItem(UNSAVED_DOCUMENTS_KEY, stored);
      expect(restoreStudio()).toMatchObject({ count: 0, form: INITIAL_FORM });
    }
    window.localStorage.setItem(
      UNSAVED_DOCUMENTS_KEY,
      JSON.stringify({
        form: { role: 7, baselineLanguages: ['fr', 'xx'] },
        workspaces: {
          master: {
            docs: { 'baseline:fr': { latexCode: '', blueprint: '# Plan' } },
            strategyResolution: { strategy: 'master_cv' },
          },
        },
      }),
    );
    const { form, workspaces } = restoreStudio();
    expect(form).toEqual({ ...INITIAL_FORM, baselineLanguages: ['fr'] });
    expect(workspaces.master.activeTab).toBe('blueprint');
    expect(workspaces.master.strategyResolution).toEqual({ strategy: 'master_cv' });
  });

  it('are announced at the start, opened, and forgotten only after a question', async () => {
    keepUnpublished();
    render(<App api={createMockApi()} />);
    const notice = screen.getByTestId('restored-studio');
    expect(notice).toHaveTextContent(
      '2 unpublished documents and the job details from your last session are back in Document ' +
        'Studio. Recompile the documents to preview or publish their PDFs.',
    );
    fireEvent.click(within(notice).getByRole('button', { name: 'Open Document Studio' }));
    expect(screen.getByLabelText(/Job Title/)).toHaveValue('Engineer');
    expect(screen.queryByRole('button', { name: 'Open Document Studio' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    const question = screen.getByRole('alertdialog', {
      name: 'Discard 2 unpublished documents and the job details?',
    });
    fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(window.localStorage.getItem(UNSAVED_DOCUMENTS_KEY)).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Discard' }),
    );
    expect(screen.queryByTestId('restored-studio')).toBeNull();
    expect(screen.getByLabelText(/Job Title/)).toHaveValue('');
    await waitFor(() => expect(window.localStorage.getItem(UNSAVED_DOCUMENTS_KEY)).toBeNull());
  });

  it('stay kept when only the notice is dismissed', async () => {
    keepUnpublished();
    render(<App api={createMockApi()} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Dismiss the notice about Document Studio' }),
    );
    expect(screen.queryByTestId('restored-studio')).toBeNull();
    window.dispatchEvent(new Event('pagehide'));
    expect(restoreStudio().count).toBe(2);
  });
});

describe('an unfinished Career Intake', () => {
  const draft = {
    section: 'projects',
    item: { name: { en: 'Engine', fr: 'Moteur', 'pt-br': 'Motor' } },
    matched_skill_ids: [],
    suggested_new_skills: [],
    rationale: 'From your notes.',
  };

  it('comes back with its notes and drafts', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'draftCareerIntake').mockResolvedValue({
      drafts: [draft],
      provider_used: 'gemini',
      model_used: 'model',
      extracted_attachments_count: 0,
    } as never);
    render(<App api={api} initialView="intake" />);
    fireEvent.change(screen.getByPlaceholderText(/^Example:/), {
      target: { value: 'Built an engine' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Draft Entry/ }));
    expect(await screen.findByTestId('intake-draft-review')).toHaveTextContent('From your notes.');
    // The app ends without a warning.
    window.dispatchEvent(new Event('pagehide'));
    cleanup();

    render(<App api={createMockApi()} initialView="intake" />);
    expect(screen.getByPlaceholderText(/^Example:/)).toHaveValue('Built an engine');
    expect(screen.getByTestId('intake-draft-review')).toHaveTextContent('From your notes.');
    fireEvent.change(screen.getByPlaceholderText(/^Example:/), { target: { value: 'Edited' } });
    await waitFor(() =>
      expect(window.localStorage.getItem(UNSAVED_INTAKE_KEY)).toContain('Edited'),
    );
  });

  it('comes back with what was changed in its drafts, and only in those', async () => {
    const core = {
      ...draft,
      section: 'profileCore',
      item: { tagline: { en: 'Engineer' }, about: { en: 'Bio' } },
    };
    const api = createMockApi();
    vi.spyOn(api, 'draftCareerIntake').mockResolvedValue({
      drafts: [draft, core],
      provider_used: 'gemini',
      model_used: 'model',
      extracted_attachments_count: 0,
    } as never);
    const keptItems = () =>
      loadUnsavedIntake(['projects', 'profileCore']).draftRound?.drafts.map(
        (entry) => entry.draft.item,
      );
    const write = () => fireEvent.click(screen.getByRole('button', { name: /^Draft Entry/ }));
    render(<App api={api} initialView="intake" />);
    fireEvent.change(screen.getByPlaceholderText(/^Example:/), { target: { value: 'Notes' } });
    write();

    const project = await screen.findByTestId('intake-draft-review');
    fireEvent.change(within(project).getByDisplayValue('Engine'), {
      target: { value: 'Pricing Engine' },
    });
    const tagline = within(screen.getByTestId('intake-core-review')).getByLabelText(/^Tagline/);
    fireEvent.change(tagline, { target: { value: 'Quant engineer' } });
    window.dispatchEvent(new Event('pagehide'));
    cleanup();

    render(<App api={api} initialView="intake" />);
    expect(
      within(screen.getByTestId('intake-draft-review')).getByDisplayValue('Pricing Engine'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('intake-core-review')).getByLabelText(/^Tagline/),
    ).toHaveValue('Quant engineer');
    expect(keptItems()).toEqual([
      { name: { ...draft.item.name, en: 'Pricing Engine' } },
      { tagline: { en: 'Quant engineer' }, about: { en: 'Bio' } },
    ]);

    // New drafts start from their own texts.
    write();
    await waitFor(() => expect(keptItems()).toEqual([draft.item, core.item]));
  });

  it('skips drafts it cannot show', () => {
    const stored = {
      notes: 3,
      targetSections: ['projects', 'secrets'],
      draftRound: { drafts: [{ draft }, { draft: { ...draft, section: 'secrets' } }, null] },
    };
    window.localStorage.setItem(UNSAVED_INTAKE_KEY, JSON.stringify(stored));
    expect(loadUnsavedIntake(['projects'])).toEqual({
      notes: '',
      targetSections: ['projects'],
      draftRound: {
        id: 0,
        providerUsed: '',
        modelUsed: '',
        notes: '',
        hasSaved: false,
        drafts: [{ key: 0, draft }],
      },
    });
    window.localStorage.setItem(UNSAVED_INTAKE_KEY, '{"draftRound":{"drafts":3}}');
    expect(loadUnsavedIntake(['projects']).draftRound).toBeNull();
  });
});

describe('forms nobody has saved yet', () => {
  const keep = (key: string, kind: string, id: string, draft: object = { notes: 'x' }) =>
    window.localStorage.setItem(key, JSON.stringify({ kind, id, draft }));
  const notice = (place: string) => within(screen.getByTestId(place));

  it('are named by what they change', () => {
    expect(unsavedForms()).toEqual([]);
    keep(APPLICATION_DRAFT_KEY, 'unknown', 'a-1');
    keep(ENTRY_DRAFT_KEY, 'pets', '');
    expect(unsavedForms()).toEqual([]);
    for (const kind of ['status', 'stages', 'details', 'posting']) {
      keep(APPLICATION_DRAFT_KEY, kind, 'a-1');
      expect(unsavedForms()).toMatchObject([{ subjects: ['an application'] }]);
    }
    keep(APPLICATION_DRAFT_KEY, 'new', '');
    expect(unsavedForms()).toMatchObject([{ subjects: ['a new application'] }]);
    keep(PROFILE_DRAFT_KEY, 'core', '');
    expect(unsavedForms()[1]).toMatchObject({ subjects: ['Profile Core'], section: 'core' });
    keep(ENTRY_DRAFT_KEY, 'education', 'e-1');
    expect(unsavedForms()[1]).toEqual({
      place: 'Career Database',
      subjects: ['an education entry', 'Profile Core'],
      section: 'education',
      goesOn: null,
    });
    keep(ENTRY_DRAFT_KEY, 'projects', '');
    expect(unsavedForms()[1].subjects[0]).toBe('a new project');
    keep(ENTRY_DRAFT_KEY, 'projects', 'p-1');
    expect(unsavedForms()[1].subjects[0]).toBe('a project');
  });

  it('say when an unused job posting goes, and only then', () => {
    window.localStorage.setItem(
      LAST_CHANGES_KEY,
      JSON.stringify({ [APPLICATION_DRAFT_KEY]: '2027-01-01T12:00:00' }),
    );
    keep(APPLICATION_DRAFT_KEY, 'new', '');
    const { unmount } = render(<App api={createMockApi()} />);
    expect(screen.getByTestId('unsaved-applications')).toHaveTextContent(
      'They will be deleted on March 2, 2027, unless you change or save them first.',
    );
    unmount();
    keep(APPLICATION_DRAFT_KEY, 'status', 'a-1');
    render(<App api={createMockApi()} />);
    expect(screen.getByTestId('unsaved-applications')).not.toHaveTextContent('deleted');
  });

  it('are announced on the Main Menu, and open again from there', async () => {
    keep(APPLICATION_DRAFT_KEY, 'details', 'a-1');
    keep(PROFILE_DRAFT_KEY, 'core', '', { name: 'Ada King' });
    render(<App api={createMockApi()} />);
    expect(screen.getByTestId('unsaved-applications')).toHaveTextContent(
      'Your changes to an application are kept, but not saved yet. Open Applications',
    );
    fireEvent.click(notice('unsaved-database').getByRole('button', { name: 'Open Career Database' }));
    expect(await screen.findByLabelText('Full Name *')).toHaveValue('Ada King');
    // Where the form is, it speaks for itself.
    expect(screen.queryByTestId('unsaved-database')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    const views = within(screen.getByTestId('studio-header'));
    fireEvent.click(views.getByRole('button', { name: 'Main Menu' }));
    expect(screen.queryByTestId('unsaved-database')).not.toBeInTheDocument();
    fireEvent.click(
      notice('unsaved-applications').getByRole('button', { name: 'Open Applications' }),
    );
    expect(await screen.findByTestId('applications-view')).toBeInTheDocument();
  });

  it('of the Job Digest are announced, open again and can be discarded', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'fetchDigest').mockResolvedValue(makeDigest());
    keep(DIGEST_DRAFT_KEY, 'wanted', '', { neverFit: { typed: 'sales' } });
    render(<App api={api} />);
    expect(screen.getByTestId('unsaved-digest')).toHaveTextContent(
      'Your changes to what you look for are kept, but not saved yet. Open Job Digest',
    );
    fireEvent.click(notice('unsaved-digest').getByRole('button', { name: 'Open Job Digest' }));
    expect(await screen.findByLabelText('Words that never fit')).toHaveValue('sales');
    cleanup();
    // Neither of the two forms takes the place of the other.
    keep(SOURCE_DRAFT_KEY, 'source', '', { url: 'https://careers.example' });
    expect(unsavedForms()).toMatchObject([
      { place: 'Job Digest', subjects: ['what you look for', 'a new list of jobs'] },
    ]);
    render(<App api={api} />);
    fireEvent.click(notice('unsaved-digest').getByRole('button', { name: /^Discard what is back/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(keptDraftOf(DIGEST_DRAFT_KEY)).toBeNull();
    expect(unsavedForms()).toEqual([]);
  });

  it('go only after a question, and their notice stays away once it is dismissed', () => {
    keep(APPLICATION_DRAFT_KEY, 'details', 'a-1');
    keep(ENTRY_DRAFT_KEY, 'projects', 'p-1');
    render(<App api={createMockApi()} />);
    fireEvent.click(
      notice('unsaved-applications').getByRole('button', { name: /^Discard what is back/ }),
    );
    const question = within(
      screen.getByRole('alertdialog', { name: 'Discard your changes to an application?' }),
    );
    expect(keptDraftOf(APPLICATION_DRAFT_KEY)).not.toBeNull();
    fireEvent.click(question.getByRole('button', { name: 'Discard' }));
    expect(keptDraftOf(APPLICATION_DRAFT_KEY)).toBeNull();
    expect(screen.queryByTestId('unsaved-applications')).not.toBeInTheDocument();

    fireEvent.click(notice('unsaved-database').getByRole('button', { name: /^Dismiss/ }));
    expect(screen.queryByTestId('unsaved-database')).not.toBeInTheDocument();
    const views = within(screen.getByTestId('studio-header'));
    fireEvent.click(views.getByRole('button', { name: 'Document Studio' }));
    fireEvent.click(views.getByRole('button', { name: 'Main Menu' }));
    expect(screen.queryByTestId('unsaved-database')).not.toBeInTheDocument();
    expect(keptDraftOf(ENTRY_DRAFT_KEY)).not.toBeNull();
  });
});
