import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { CompileResponse, SaveDocumentResponse } from './api/types';
import { makeApplication, makeEnglishDraft, makeMatch } from './test/applications';
import { createMockApi } from './test/mockStudioApi';
import { chooseCountry } from './test/selectMenu';

const LATEX = '\\documentclass{article}';

const fill = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const field = (label: RegExp) => screen.getByLabelText<HTMLInputElement>(label);

/** The app, with a Studio that writes at once and a service that answers saves in order. */
function renderApp(...saves: Partial<SaveDocumentResponse>[]) {
  const api = createMockApi();
  vi.spyOn(api, 'fetchApplications').mockResolvedValue([makeApplication()]);
  vi.spyOn(api, 'streamPipeline').mockImplementation(async (request, onEvent) => {
    const mode = request.document_mode ?? 'resume';
    const types = mode === 'both' ? ['resume', 'cover_letter'] : [mode];
    for (const document_type of types as ('resume' | 'cover_letter')[]) {
      onEvent({ event: 'latex', data: { document_type, language: 'en', latex_code: LATEX } });
      const pdf = {
        document_type,
        artifact_id: `pdf-${document_type}`,
        success: true,
        pdf_path: 'a.pdf',
        tex_path: 'a.tex',
        sanitized_latex: LATEX,
        log_output: '',
        diagnostics: [],
        page_count: 1,
      } as unknown as CompileResponse;
      onEvent({ event: 'compiled', data: pdf as never });
    }
    onEvent({ event: 'done', data: { success: true } });
  });
  const write = vi.spyOn(api, 'draftApplicationEnglish');
  const save = vi.spyOn(api, 'saveDocument');
  for (const response of saves) {
    save.mockResolvedValueOnce({
      record_id: 'r-1',
      pdf_url: 'https://res.cloudinary.com/demo/a.pdf',
      uploaded_to_cloudinary: true,
      portfolio_deploy_triggered: false,
      ...response,
    });
  }
  render(<App api={api} initialView="studio" />);
  return { api, save, write };
}

function describePosition() {
  fill(/Job Title/, 'Engineer');
  fill(/^Company/, 'Beta');
  chooseCountry('France');
  fill(/Job Description/, 'Python.');
}

describe('from a document to its application and back', () => {
  it('sends the posting with a saved document, and opens its application', async () => {
    const { api, save, write } = renderApp({
      application: { id: 'a-1', is_new: true, is_linked: true },
    });
    const { brief, brief_basis, replaces } = makeEnglishDraft();
    const english = { brief, brief_basis, replaces, texts: [{ original: 'Moteurs.', text: 'Engines.' }] };
    write.mockResolvedValue(makeEnglishDraft({ ...english, left_out: ['A line was left out.'] }));
    const store = vi
      .spyOn(api, 'putApplicationInEnglish')
      .mockResolvedValue(makeApplication({ notes: 'Now in English.' }));
    describePosition();
    await press('Generate Resume');
    await press(/^Save & Publish/);
    await press('Open Application');
    expect(save.mock.calls[0][0].application).toEqual({
      application_id: '',
      description: 'Python.',
      event_name: '',
      company_research: '',
      answers: [],
    });
    const card = await screen.findByRole('article', { name: 'Simulation Engineer' });
    expect(within(card).getByRole('button', { name: 'Details' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    // A new application gets its English texts right away.
    expect(write).toHaveBeenCalledExactlyOnceWith('a-1', { provider: 'gemini' }, undefined);
    await waitFor(() => expect(store).toHaveBeenCalledExactlyOnceWith('a-1', english));
    expect(await within(card).findByText('A line was left out.')).toBeInTheDocument();

    // What was published is done, so the letter for this application replaces it at once.
    await press('Write a Cover Letter');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(field(/Job Title/).value).toBe('Simulation Engineer');
    expect(field(/^Company/).value).toBe('Acme');
    expect(screen.getByRole('button', { name: 'Generate Cover Letter' })).toBeInTheDocument();
  });

  it('says which application a document is for, as long as it is for that position', async () => {
    const { save } = renderApp(
      { application: { id: 'a-1', is_new: false, is_linked: true } },
      { application: { id: 'a-2', is_new: true, is_linked: true } },
    );
    const applicationIds = () => save.mock.calls.map(([{ application }]) => application?.application_id);
    fireEvent.click(screen.getByRole('button', { name: 'Applications' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Details' }));
    await press('Write a Cover Letter');
    await press('Generate Cover Letter');
    await press(/^Save & Publish/);
    await waitFor(() => expect(applicationIds()).toEqual(['a-1']));

    // The Studio is told the position of the application, and then of another one.
    fill(/Job Title/, 'Analyst');
    await press('Generate Cover Letter');
    await press(/^Save & Publish/);
    await waitFor(() => expect(applicationIds()).toEqual(['a-1', '']));
  });

  it('saves the second document of a run for the application of the first one', async () => {
    const application = { id: 'a-1', is_new: true, is_linked: true };
    const { save } = renderApp({ application }, { application });
    describePosition();
    fireEvent.click(screen.getByRole('button', { name: 'Cover Letter' }));
    await press('Generate Resume + Cover Letter');
    await press(/^Save & Publish Both/);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2));
    expect(save.mock.calls.map(([request]) => request.application?.application_id)).toEqual([
      '',
      'a-1',
    ]);
  });

  it('says which document its application did not take, and why', async () => {
    const { write } = renderApp(
      { application: { id: 'a-1', is_new: false, is_linked: false } },
      { application: null, application_problem: 'The database could not store it.' },
    );
    describePosition();
    fireEvent.click(screen.getByRole('button', { name: 'Cover Letter' }));
    await press('Generate Resume + Cover Letter');
    await press(/^Save & Publish Both/);
    const notice = await screen.findByTestId('batch-save-banner');
    expect(notice).toHaveTextContent('Its application keeps the one you sent: Resume.');
    expect(notice).toHaveTextContent(
      'Not added to Applications. The database could not store it.',
    );
    expect(write).not.toHaveBeenCalled();
  });

  it('says why the texts of an application are not in English yet', async () => {
    const { api, write } = renderApp();
    vi.spyOn(api, 'fetchApplications').mockResolvedValue([makeApplication({ needs_english: true })]);
    const store = vi.spyOn(api, 'putApplicationInEnglish');
    write.mockRejectedValue(new Error('The model returned an empty answer. Try again.'));
    fireEvent.click(screen.getByRole('button', { name: 'Applications' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Details' }));
    await press('Put in English with AI');
    expect(await screen.findByText(/returned an empty answer/)).toBeInTheDocument();
    expect(store).not.toHaveBeenCalled();
  });

  it('checks a match with the model that is chosen, and closing the app would ask', async () => {
    const { api } = renderApp();
    const check = vi
      .spyOn(api, 'checkApplicationMatch')
      .mockResolvedValue(makeApplication({ match: makeMatch() }));
    fireEvent.click(screen.getByRole('button', { name: 'Applications' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Details' }));
    await press('Check the Match with AI');
    expect(await screen.findByRole('button', { name: /^Good match · 72%/ })).toBeInTheDocument();
    expect(check).toHaveBeenCalledExactlyOnceWith(
      'a-1',
      { provider: 'gemini' },
      expect.any(AbortSignal),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Check Again' }));
    await waitFor(() => expect(check).toHaveBeenCalledTimes(2));
  });

  it('asks before another position replaces the one in the Studio', async () => {
    renderApp();
    describePosition();
    fireEvent.click(screen.getByRole('button', { name: 'Applications' }));
    const card = await screen.findByRole('article');
    fireEvent.click(within(card).getByRole('button', { name: 'Details' }));
    await press('Write a Cover Letter');
    const ask = () => within(screen.getByRole('alertdialog'));
    fireEvent.click(ask().getByRole('button', { name: 'Cancel' }));
    expect(field(/Job Title/).value).toBe('Engineer');
    await press('Write a Cover Letter');
    fireEvent.click(ask().getByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(field(/Job Title/).value).toBe('Simulation Engineer'));
    expect(field(/Job Description/).value).toBe('Build engines.');
  });

  it('opens from the main menu, which counts the applications', async () => {
    renderApp();
    fireEvent.click(screen.getByRole('button', { name: 'Main Menu' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Applications Where every/ }));
    expect(await screen.findByRole('article')).toBeInTheDocument();
    fireEvent.keyDown(document.body, { code: 'Digit1', key: '1', altKey: true });
    expect(await screen.findByText(/^1 application: where each one stands/)).toBeInTheDocument();
  });
});
