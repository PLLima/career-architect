import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { CompileResponse } from './api/types';
import { UNSAVED_INTAKE_KEY, loadUnsavedIntake } from './components/intake/unsavedIntake';
import { createMockApi } from './test/mockStudioApi';
import { INITIAL_FORM } from './utils/studioRequests';
import {
  UNSAVED_DOCUMENTS_KEY,
  collectUnsavedDocuments,
  restoreStudio,
} from './utils/unsavedDocuments';
import { createInitialWorkspaces } from './utils/workspaceState';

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
