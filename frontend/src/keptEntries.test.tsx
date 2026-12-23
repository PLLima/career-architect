import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { EarlierResume } from './api/types';
import { createMockApi } from './test/mockStudioApi';

const EARLIER: EarlierResume = {
  saved_at: '2026-12-23T12:00:00+00:00',
  entries: [{ section: 'projects', title: 'Chess Engine' }],
  removed: [],
  added: [],
  summary_languages: ['en', 'fr', 'pt-br'],
  summary_kept: true,
};
const LATEX = '\\documentclass{article}\\begin{document}CV\\end{document}';

/** The Studio on its Baseline CVs, with a server that writes and saves the English one. */
async function openBaseline() {
  const api = createMockApi();
  const readEarlier = vi.spyOn(api, 'fetchEarlierResume').mockResolvedValue(EARLIER);
  const run = vi.spyOn(api, 'streamPipeline').mockImplementation(async (_request, onEvent) => {
    onEvent({
      event: 'blueprint',
      data: {
        professional_id: 'prof-1',
        blueprint: '## Projects',
        resolved_role: 'generalist',
        job_description_used: '',
        language: 'en',
        strategy: 'generalist_online_resume',
        document_type: 'resume',
        entry_ids: ['id-chess'],
      },
    });
    onEvent({
      event: 'compiled',
      data: {
        document_type: 'resume',
        language: 'en',
        artifact_id: 'art-en',
        success: true,
        pdf_path: 'cv.pdf',
        tex_path: 'cv.tex',
        sanitized_latex: LATEX,
        log_output: '',
        diagnostics: [],
        page_count: 1,
        page_overflow: false,
      },
    });
    onEvent({ event: 'done', data: { success: true } });
  });
  const save = vi.spyOn(api, 'saveDocument').mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return {
      record_id: 'r-1',
      pdf_url: 'https://res.cloudinary.com/demo/cv.pdf',
      uploaded_to_cloudinary: true,
      portfolio_deploy_triggered: false,
    };
  });
  render(<App api={api} initialView="studio" />);
  fireEvent.click(screen.getByRole('button', { name: 'Baseline CVs' }));
  await screen.findByRole('group', { name: 'Entries' });
  return { readEarlier, run, save };
}

const radio = (name: string) => screen.getByRole('radio', { name });
const generate = () =>
  fireEvent.click(screen.getByRole('button', { name: /^Generate Generalist Resumes/ }));
const publish = async () =>
  fireEvent.click(await screen.findByRole('button', { name: /^Save & Publish/ }));

describe('Making the Generalist Online Resume again', () => {
  afterEach(() => localStorage.clear());

  it('keeps the entries of the last one, and saves which ones they are', async () => {
    const { readEarlier, run, save } = await openBaseline();
    expect(radio('Keep the same entries')).toBeChecked();

    generate();
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(run.mock.calls[0][0]).toMatchObject({ keep_entries: true });

    await publish();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const readBefore = readEarlier.mock.calls.length;
    expect(save.mock.calls[0][0]).toMatchObject({ entry_ids: ['id-chess'] });
    // The resume just saved is the one the next can keep.
    await waitFor(() => expect(readEarlier).toHaveBeenCalledTimes(readBefore + 1));
  });

  it('lets AI choose again for one resume only', async () => {
    const { run, save } = await openBaseline();
    fireEvent.click(radio('Let AI choose again'));

    generate();
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(run.mock.calls[0][0]).not.toHaveProperty('keep_entries');
    await waitFor(() => expect(radio('Let AI choose again')).toBeChecked());

    await publish();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(radio('Keep the same entries')).toBeChecked());
  });

  it('reads the entries of a blueprint edited by hand from its text', async () => {
    const { save } = await openBaseline();
    generate();
    fireEvent.click(await screen.findByRole('button', { name: /^1\. Blueprint/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Edit/ }));
    fireEvent.change(screen.getByLabelText('Reasoner blueprint editor'), {
      target: { value: '## Projects\n### Drone Swarm' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^2\. LaTeX & PDF/ }));

    await publish();
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toMatchObject({ entry_ids: [] });
  });
});
