import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { StudioApiClient } from './api/client';
import type { CompileResponse } from './api/types';
import type { Attachment } from './hooks/useAttachmentList';
import { createMockApi } from './test/mockStudioApi';
import {
  ATTACHMENTS_DATABASE,
  type KeptAttachment,
  keepAttachments,
  loadKeptAttachments,
} from './utils/keptAttachments';
import { chooseCountry } from './test/selectMenu';

const LATEX = '\\documentclass{article}';
const PICTURE = new File(['pixels'], 'award.png', { type: 'image/png' });
const NOTES = new File(['We use Rust.'], 'posting.md', { type: 'text/markdown' });

const attached = (file: File, changes: Partial<Attachment> = {}): KeptAttachment => ({
  id: file.name,
  name: file.name,
  kind: 'text',
  category: 'text',
  phase: 'attached',
  file,
  ...changes,
});

/** The app ends without a warning, and starts again. */
function restart(api: StudioApiClient, view: 'home' | 'studio' | 'intake' = 'home') {
  window.dispatchEvent(new Event('pagehide'));
  cleanup();
  render(<App api={api} initialView={view} />);
}

const discard = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Discard' }));
};

const attach = (label: RegExp, ...files: File[]) =>
  fireEvent.change(screen.getByLabelText(label), { target: { files } });
const keptNames = async (owner: 'studio' | 'intake') =>
  (await loadKeptAttachments(owner)).map(({ name }) => name);
const fill = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(async () => {
  // What the last test was still keeping is written before the store is replaced.
  await loadKeptAttachments('studio');
  vi.stubGlobal('indexedDB', new IDBFactory());
});

describe('the files kept for unfinished work', () => {
  it('come back whole, with what was read from them', async () => {
    await keepAttachments('studio', [
      attached(NOTES, { phase: 'processed', result: 'We use Rust.', detail: 'Added to context', note: 'It was cut.' }),
      attached(PICTURE, { phase: 'error', error: 'No text found', batchId: 'b' }),
    ]);
    const [notes, picture] = await loadKeptAttachments('studio');
    expect(notes).toMatchObject({ phase: 'processed', result: 'We use Rust.', category: 'markdown' });
    expect(await notes.file?.text()).toBe('We use Rust.');
    // What failed is read again when it is needed.
    expect(picture).toMatchObject({ phase: 'attached', kind: 'image', batchId: 'b', size: 6 });
    expect(await keptNames('intake')).toEqual([]);
    await keepAttachments('studio', []);
    expect(await keptNames('studio')).toEqual([]);
  });

  it('are skipped when they cannot be read, and never stop the app', async () => {
    await keepAttachments('studio', [attached(NOTES)]);
    const database = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open(ATTACHMENTS_DATABASE);
      request.onsuccess = () => resolve(request.result);
    });
    const bytes = new ArrayBuffer(2);
    database
      .transaction('attachments', 'readwrite')
      .objectStore('attachments')
      .put(
        [null, { id: 'a', name: 'a.md' }, { id: 'b', name: 'b.exe', bytes }, { name: 'c.md', bytes }],
        'studio',
      );
    database.close();
    expect(await keptNames('studio')).toEqual([]);
    // A full or disabled storage loses the copy, not the work.
    vi.stubGlobal('indexedDB', undefined);
    await keepAttachments('studio', [attached(NOTES)]);
    expect(await keptNames('studio')).toEqual([]);
  });
});

describe('unfinished work of the last session', () => {
  it('brings back the details and attachments of a position nothing was written for', async () => {
    render(<App api={createMockApi()} initialView="studio" />);
    fill(/Job Title/, 'Engineer');
    fill(/Job Description/, 'Python engineer.');
    attach(/Attach job description files/, NOTES);
    await waitFor(async () => expect(await keptNames('studio')).toEqual(['posting.md']));

    restart(createMockApi());
    const notice = await screen.findByTestId('restored-studio');
    await waitFor(() =>
      expect(notice).toHaveTextContent(
        'The job details and 1 attachment from your last session are back in Document Studio.',
      ),
    );
    expect(notice).not.toHaveTextContent('Recompile');
    fireEvent.click(within(notice).getByRole('button', { name: 'Open Document Studio' }));
    expect(screen.getByLabelText(/Job Title/)).toHaveValue('Engineer');
    expect(screen.getByLabelText(/Job Description/)).toHaveValue('Python engineer.');
    expect(screen.getByRole('list', { name: 'Attachments' })).toHaveTextContent('posting.md');

    discard();
    expect(screen.queryByRole('list', { name: 'Attachments' })).toBeNull();
    expect(screen.getByLabelText(/Job Description/)).toHaveValue('');
    await waitFor(async () => expect(await keptNames('studio')).toEqual([]));
  });

  it('leaves out the details of a position once its documents are published', async () => {
    const api = createMockApi();
    const pdf: CompileResponse = {
      artifact_id: 'pdf-1',
      success: true,
      pdf_path: 'cv.pdf',
      tex_path: 'cv.tex',
      sanitized_latex: LATEX,
      log_output: '',
      diagnostics: [],
      page_count: 1,
    } as never;
    vi.spyOn(api, 'streamPipeline').mockImplementation(async (_request, onEvent) => {
      onEvent({ event: 'latex', data: { document_type: 'resume', language: 'en', latex_code: LATEX } });
      onEvent({ event: 'compiled', data: { document_type: 'resume', language: 'en', ...pdf } });
      onEvent({ event: 'done', data: { success: true } });
    });
    vi.spyOn(api, 'saveDocument').mockResolvedValue({
      record_id: 'r-1',
      pdf_url: 'https://res.cloudinary.com/demo/cv.pdf',
      uploaded_to_cloudinary: true,
      portfolio_deploy_triggered: false,
    });
    render(<App api={api} initialView="studio" />);
    fill(/Job Title/, 'Engineer');
    fill(/Company/, 'Acme');
    chooseCountry('France');
    attach(/Attach job description files/, NOTES);
    fireEvent.click(await screen.findByRole('button', { name: 'Generate Resume' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Save & Publish/ }));
    await waitFor(() => expect(api.saveDocument).toHaveBeenCalled());
    await waitFor(async () => expect(await keptNames('studio')).toEqual([]));
    // They stay on the screen, and a change to them is work again.
    expect(screen.getByLabelText(/Job Title/)).toHaveValue('Engineer');
    fill(/Company/, 'Other');
    await waitFor(async () => expect(await keptNames('studio')).toEqual(['posting.md']));
    fill(/Company/, 'Acme');
    await waitFor(async () => expect(await keptNames('studio')).toEqual([]));

    restart(createMockApi(), 'studio');
    expect(screen.getByLabelText(/Job Title/)).toHaveValue('');
    expect(screen.queryByTestId('restored-studio')).toBeNull();
  });

  it('brings back the notes and attachments of the Career Intake', async () => {
    render(<App api={createMockApi()} initialView="intake" />);
    fireEvent.change(screen.getByPlaceholderText(/^Example:/), {
      target: { value: 'Won an award' },
    });
    attach(/Attach images, PDFs or notes/, PICTURE);
    await waitFor(async () => expect(await keptNames('intake')).toEqual(['award.png']));

    restart(createMockApi());
    const notice = await screen.findByTestId('restored-intake');
    await waitFor(() =>
      expect(notice).toHaveTextContent(
        'Your notes and 1 attachment from your last session are back in Career Intake.',
      ),
    );
    fireEvent.click(within(notice).getByRole('button', { name: 'Open Career Intake' }));
    const view = screen.getByTestId('multimodal-intake-view');
    expect(within(view).getByRole('button', { name: 'Remove award.png' })).toBeEnabled();
    expect(screen.getByPlaceholderText(/^Example:/)).toHaveValue('Won an award');

    discard();
    expect(screen.getByPlaceholderText(/^Example:/)).toHaveValue('');
    expect(screen.queryByRole('list', { name: 'Attachments' })).toBeNull();
    expect(screen.queryByTestId('restored-intake')).toBeNull();
    await waitFor(async () => expect(await keptNames('intake')).toEqual([]));
    restart(createMockApi());
    expect(screen.queryByTestId('restored-intake')).toBeNull();
  });
});
