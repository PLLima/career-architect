import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { CompileResponse, DocumentType, StrategyResolution } from './api/types';
import { createMockApi } from './test/mockStudioApi';
import { chooseCountry } from './test/selectMenu';
import {
  applicationContext,
  documentDetails,
  readTarget,
  withApplication,
} from './utils/documentDetails';
import { applicationIdOf } from './utils/formValidation';
import { INITIAL_FORM } from './utils/studioRequests';
import { restoreStudio } from './utils/unsavedDocuments';
import { createEmptyDocSlot, createInitialWorkspaces } from './utils/workspaceState';
import { UNSAVED_DOCUMENTS_KEY } from './utils/workKeys';

const LATEX = '\\documentclass{article}';
const ACME = { role: 'Engineer', company: 'Acme', country: 'France' };
const TARGET = { ...ACME, eventName: '', jobDescription: 'Python.', applicationId: '' };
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

  it('belongs to the application of another one for the same position, once that is saved', () => {
    const { docs } = createInitialWorkspaces().targeted;
    const written = {
      ...docs,
      resume: createEmptyDocSlot(TARGET),
      cover_letter: createEmptyDocSlot({ ...TARGET, jobDescription: 'Rust.' }),
      'baseline:en': createEmptyDocSlot({ ...TARGET, role: 'Analyst' }),
      'baseline:fr': createEmptyDocSlot({ ...TARGET, applicationId: 'other' }),
    };
    const saved = withApplication(written, 'resume', 'a-1');
    const idOf = (slot: keyof typeof docs) => saved[slot].target?.applicationId;
    expect([idOf('resume'), idOf('cover_letter')]).toEqual(['a-1', 'a-1']);
    expect([idOf('baseline:en'), idOf('baseline:fr'), idOf('baseline:pt-br')]).toEqual([
      '',
      'other',
      undefined,
    ]);
    // A closed application gets no more documents, so the next one can be saved for another.
    const again = withApplication(saved, 'cover_letter', 'a-2');
    expect(again.resume.target?.applicationId).toBe('a-2');
    expect(withApplication(docs, 'resume', 'a-1')).toBe(docs);
  });

  it('is still for the application that filled in the form after a restart', () => {
    const application = { id: 'a-1', ...ACME, eventName: '' };
    const keptFormOf = (stored: unknown) => {
      window.localStorage.setItem(
        UNSAVED_DOCUMENTS_KEY,
        JSON.stringify({ form: { ...INITIAL_FORM, ...ACME, application: stored } }),
      );
      return restoreStudio().form;
    };
    expect(applicationIdOf(keptFormOf({ ...application, extra: 1 }))).toBe('a-1');
    expect(keptFormOf({ ...application, id: 3 }).application).toBeUndefined();
    expect(applicationIdOf(keptFormOf('a-1'))).toBe('');
  });

  it('is read back only when it is whole', () => {
    expect(readTarget({ ...TARGET, applicationId: 'a-1', extra: 1 })).toEqual({
      ...TARGET,
      applicationId: 'a-1',
    });
    // An earlier version kept less.
    expect(readTarget(ACME)).toEqual({ ...TARGET, jobDescription: '' });
    expect(readTarget({ ...ACME, role: 3 })).toBeNull();
    expect(readTarget(undefined)).toBeNull();
  });

  it('brings its posting, the research and the answers to its application', () => {
    const { targeted } = createInitialWorkspaces();
    const jobDescription =
      'Build engines.\n\n[Candidate Clarifications]\n- Preferred Start Date: March 2027';
    const doc = createEmptyDocSlot({
      ...TARGET,
      eventName: 'Forum',
      jobDescription,
      applicationId: 'a-1',
    });
    targeted.strategyResolution = {
      ...FRENCH,
      company_summary: 'Acme builds engines. ',
      engineering_focus: 'Rust.',
    };
    expect(applicationContext('resume', doc, targeted, INITIAL_FORM)).toEqual({
      application: {
        application_id: 'a-1',
        description: 'Build engines.',
        event_name: 'Forum',
        company_research: 'Acme builds engines.\n\nRust.',
        answers: [{ question: 'Preferred Start Date', answer: 'March 2027' }],
      },
    });
    expect(applicationContext('baseline:en', doc, targeted, INITIAL_FORM)).toEqual({});

    // Without its own position, the form is what it was written for.
    const position = { ...ACME, eventName: 'Forum' };
    const form = {
      ...INITIAL_FORM,
      ...position,
      jobDescription: 'Notes.',
      application: { id: 'a-1', ...position },
    };
    const contextOf = (now: typeof form) =>
      applicationContext('resume', createEmptyDocSlot(), createInitialWorkspaces().targeted, now)
        .application;
    // Another position than the one of the application is not written for it.
    expect(contextOf({ ...form, role: 'Analyst' })?.application_id).toBe('');
    expect(contextOf(form)).toEqual({
      application_id: 'a-1',
      description: 'Notes.',
      event_name: '',
      company_research: '',
      answers: [],
    });
  });
});
