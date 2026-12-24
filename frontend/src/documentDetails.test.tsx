import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { CompileResponse, DocumentType, StrategyResolution } from './api/types';
import { createMockApi } from './test/mockStudioApi';
import { chooseCountry } from './test/selectMenu';
import { applicationContext, documentDetails, readTarget } from './utils/documentDetails';
import { INITIAL_FORM } from './utils/studioRequests';
import { UNSAVED_DOCUMENTS_KEY, restoreStudio } from './utils/unsavedDocuments';
import { createEmptyDocSlot, createInitialWorkspaces } from './utils/workspaceState';

const LATEX = '\\documentclass{article}';
const ACME = { role: 'Engineer', company: 'Acme', country: 'France' };
const TARGET = { ...ACME, eventName: '', jobDescription: 'Python.' };
const FRENCH = { strategy: 'targeted_resume', resolved_language: 'fr' } as StrategyResolution;

const fill = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));

describe('a document written for a position', () => {
  it('is saved for that position after the form was filled in for the next one', async () => {
    const api = createMockApi();
    const pdf = (document_type: DocumentType): CompileResponse & { document_type: DocumentType } =>
      ({
        document_type,
        artifact_id: `pdf-${document_type}`,
        success: true,
        pdf_path: 'a.pdf',
        tex_path: 'a.tex',
        sanitized_latex: LATEX,
        log_output: '',
        diagnostics: [],
        page_count: 1,
      }) as never;
    vi.spyOn(api, 'streamPipeline').mockImplementation(async (request, onEvent) => {
      const types: DocumentType[] =
        request.document_mode === 'both' ? ['resume', 'cover_letter'] : ['resume'];
      for (const type of types) {
        onEvent({ event: 'latex', data: { document_type: type, language: 'en', latex_code: LATEX } });
        onEvent({ event: 'compiled', data: pdf(type) as never });
      }
      onEvent({ event: 'done', data: { success: true } });
    });
    const save = vi.spyOn(api, 'saveDocument').mockResolvedValue({
      record_id: 'r-1',
      pdf_url: 'https://res.cloudinary.com/demo/a.pdf',
      uploaded_to_cloudinary: true,
      portfolio_deploy_triggered: false,
    });
    const compile = vi.spyOn(api, 'compileLatex').mockResolvedValue(pdf('resume'));
    render(<App api={api} initialView="studio" />);
    fill(/Job Title/, 'Engineer');
    fill(/Company/, 'Acme');
    chooseCountry('France');
    fill(/Job Description/, 'Python.');
    fireEvent.click(screen.getByRole('button', { name: 'Cover Letter' }));
    await press('Generate Resume + Cover Letter');
    await screen.findByRole('button', { name: /^Save & Publish Both/ });

    // The next position is typed, and its resume written, before anything is published.
    fill(/Job Title/, 'Analyst');
    fill(/Company/, 'Beta');
    chooseCountry('Brazil');
    await press('Recompile');
    await waitFor(() =>
      expect(compile).toHaveBeenCalledWith(expect.objectContaining(ACME), expect.anything()),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Cover Letter' }));
    await press('Generate Resume');
    await press(/^Save & Publish Both/);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls.map(([request]) => request)).toEqual([
      expect.objectContaining({ document_type: 'resume', role: 'Analyst', company: 'Beta' }),
      expect.objectContaining({ document_type: 'cover_letter', ...ACME }),
    ]);
    // Its application gets the posting it was written for, not the one of the form.
    expect(save.mock.calls[1][0].application?.description).toBe('Python.');
  });

  it('keeps its own language and company, whatever was written since', () => {
    const { targeted } = createInitialWorkspaces();
    const letter = { ...createEmptyDocSlot(TARGET), strategyResolution: FRENCH };
    targeted.strategyResolution = { ...FRENCH, resolved_language: 'en' };
    expect(documentDetails('cover_letter', letter, targeted, INITIAL_FORM)).toEqual({
      ...ACME,
      document_type: 'cover_letter',
      language: 'fr',
      strategy: 'targeted_resume',
    });
  });

  it('takes the position from its run when an earlier version kept it, or else from the form', () => {
    const { targeted } = createInitialWorkspaces();
    const doc = { ...createEmptyDocSlot(), latexCode: LATEX };
    const form = { ...INITIAL_FORM, company: ' Beta ', networkingHandout: true };
    expect(documentDetails('resume', doc, targeted, form)).toMatchObject({
      role: 'role',
      company: 'Beta',
      country: 'unknown-country',
      strategy: 'networking_resume',
    });
    const kept = { ...doc, target: undefined };
    const run = { key: 'k', slots: ['resume'], request: { ...ACME, role: null }, isComplete: true };
    window.localStorage.setItem(
      UNSAVED_DOCUMENTS_KEY,
      JSON.stringify({ form, workspaces: { targeted: { docs: { resume: kept }, run } } }),
    );
    const restored = restoreStudio().workspaces.targeted;
    expect(documentDetails('resume', restored.docs.resume, restored, form)).toMatchObject({
      role: 'role',
      company: 'Acme',
      country: 'France',
    });
  });

  it('is read back only when it is whole', () => {
    expect(readTarget({ ...TARGET, extra: 1 })).toEqual(TARGET);
    // An earlier version kept less.
    expect(readTarget(ACME)).toEqual({ ...TARGET, jobDescription: '' });
    expect(readTarget({ ...ACME, role: 3 })).toBeNull();
    expect(readTarget(undefined)).toBeNull();
  });

  it('brings its posting, the research and the answers to its application', () => {
    const { targeted } = createInitialWorkspaces();
    const jobDescription =
      'Build engines.\n\n[Candidate Clarifications]\n- Preferred Start Date: March 2027';
    const doc = createEmptyDocSlot({ ...TARGET, eventName: 'Forum', jobDescription });
    targeted.strategyResolution = {
      ...FRENCH,
      company_summary: 'Acme builds engines. ',
      engineering_focus: 'Rust.',
    };
    expect(applicationContext('resume', doc, targeted, INITIAL_FORM)).toEqual({
      application: {
        description: 'Build engines.',
        event_name: 'Forum',
        company_research: 'Acme builds engines.\n\nRust.',
        answers: [{ question: 'Preferred Start Date', answer: 'March 2027' }],
      },
    });
    expect(applicationContext('baseline:en', doc, targeted, INITIAL_FORM)).toEqual({});

    // Without its own position, the form is what it was written for.
    const form = { ...INITIAL_FORM, eventName: 'Forum', jobDescription: 'Notes.' };
    const { application } = applicationContext(
      'resume',
      createEmptyDocSlot(),
      createInitialWorkspaces().targeted,
      form,
    );
    expect(application).toEqual({
      description: 'Notes.',
      event_name: '',
      company_research: '',
      answers: [],
    });
  });
});
