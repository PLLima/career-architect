import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { StudioApiClient } from './api/client';
import type { CompileResponse, DocumentType } from './api/types';
import { createMockApi } from './test/mockStudioApi';
import { exportArtifactsLocally } from './utils/localExport';
import { loadKeptAttachments } from './utils/keptAttachments';
import { chooseCountry } from './test/selectMenu';

vi.mock('./utils/localExport', async (original) => ({
  ...(await original<typeof import('./utils/localExport')>()),
  exportArtifactsLocally: vi.fn(),
}));

const LATEX = '\\documentclass{article}';
const POSTING = new File(['We use Rust.'], 'posting.md', { type: 'text/markdown' });

const field = (label: RegExp) => screen.getByLabelText(label);
const fill = (label: RegExp, value: string) =>
  fireEvent.change(field(label), { target: { value } });
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const open = (view: 'Main Menu' | 'Document Studio' | 'Career Intake') =>
  fireEvent.click(
    within(screen.getByTestId('studio-header')).getByRole('button', { name: view }),
  );
const files = () => screen.queryByRole('list', { name: 'Attachments' });

beforeEach(async () => {
  // What the last test was still keeping is written before the store is replaced.
  await loadKeptAttachments('studio');
  vi.stubGlobal('indexedDB', new IDBFactory());
});

/** A service that writes and publishes whatever it is asked for. */
function createWritingApi(): StudioApiClient {
  const api = createMockApi();
  let made = 0;
  vi.spyOn(api, 'streamPipeline').mockImplementation(async (request, onEvent) => {
    const types: DocumentType[] =
      request.document_mode === 'both' ? ['resume', 'cover_letter'] : ['resume'];
    for (const document_type of types) {
      made += 1;
      const pdf = {
        artifact_id: `pdf-${made}`,
        success: true,
        pdf_path: 'a.pdf',
        tex_path: 'a.tex',
        sanitized_latex: LATEX,
        log_output: '',
        diagnostics: [],
        page_count: 1,
      } as unknown as CompileResponse;
      onEvent({ event: 'latex', data: { document_type, language: 'en', latex_code: LATEX } });
      onEvent({ event: 'compiled', data: { document_type, language: 'en', ...pdf } });
    }
    onEvent({ event: 'done', data: { success: true } });
  });
  vi.spyOn(api, 'saveDocument').mockResolvedValue({
    record_id: 'r-1',
    pdf_url: 'https://res.cloudinary.com/demo/a.pdf',
    uploaded_to_cloudinary: true,
    portfolio_deploy_triggered: false,
  });
  return api;
}

function describeJob() {
  fill(/Job Title/, 'Engineer');
  fill(/^Company/, 'Acme');
  chooseCountry('France');
  fill(/Job Description/, 'Python.');
  fireEvent.change(field(/Attach job description files/), { target: { files: [POSTING] } });
}

const publish = async (
  api: StudioApiClient,
  times = 1,
  name: string | RegExp = /^Save & Publish/,
) => {
  await press(name);
  await waitFor(() => expect(api.saveDocument).toHaveBeenCalledTimes(times));
  // The button rests again once the publication ended.
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull());
};

const expectJob = () => {
  expect(field(/Job Title/)).toHaveValue('Engineer');
  expect(field(/^Company/)).toHaveValue('Acme');
  expect(field(/Job Description/)).toHaveValue('Python.');
  expect(files()).toHaveTextContent('posting.md');
};
const expectNoJob = () => {
  for (const label of [/Job Title/, /^Company/, /Job Description/]) {
    expect(field(label)).toHaveValue('');
  }
  expect(field(/^Country/)).toHaveAccessibleName('Country: Choose a country');
  expect(files()).toBeNull();
};
const comeBack = () => {
  open('Main Menu');
  open('Document Studio');
};

describe('what was typed and attached for a position', () => {
  async function writeResume() {
    const api = createWritingApi();
    render(<App api={api} initialView="studio" />);
    describeJob();
    await press('Generate Resume');
    await screen.findByRole('button', { name: /^Save & Publish/ });
    return api;
  }

  it('goes when the Studio is opened again after publishing, and can be brought back', async () => {
    const api = await writeResume();
    await publish(api);
    // Nothing disappears while it is being looked at.
    expectJob();
    comeBack();
    expectNoJob();
    expect(screen.getByText('Cleared after publishing.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Save & Publish/ })).toBeNull();
    await waitFor(async () => expect(await loadKeptAttachments('studio')).toEqual([]));

    await press(/^Undo/);
    expectJob();
    expect(screen.getByRole('button', { name: /^Save & Publish/ })).toBeInTheDocument();
    // What was asked for stays, also in the copy kept for the next start.
    comeBack();
    expectJob();
    await waitFor(async () => expect(await loadKeptAttachments('studio')).toHaveLength(1));

    // Published again, it has done its work again.
    await press('Generate Resume');
    await publish(api, 2);
    comeBack();
    expectNoJob();
  });

  it('stays while a document is only exported', async () => {
    vi.mocked(exportArtifactsLocally).mockResolvedValue({
      count: 1,
      destinationDir: '/tmp/cv',
      savedFiles: ['a.pdf'],
    } as never);
    await writeResume();
    await press(/^Export PDF/);
    await waitFor(() => expect(exportArtifactsLocally).toHaveBeenCalled());
    comeBack();
    expectJob();
    expect(screen.getByRole('button', { name: /^Save & Publish/ })).toBeInTheDocument();
  });

  it('stays when something was changed after publishing', async () => {
    const api = await writeResume();
    await publish(api);
    fill(/Job Description/, 'Python and Rust.');
    comeBack();
    expect(field(/Job Title/)).toHaveValue('Engineer');
    expect(field(/Job Description/)).toHaveValue('Python and Rust.');
    fill(/Job Description/, 'Python.');
    // Another kind of document is about to be written from it.
    fireEvent.click(screen.getByRole('button', { name: 'Cover Letter' }));
    comeBack();
    expectJob();
  });

  it('stays until every document is published', async () => {
    const api = createWritingApi();
    render(<App api={api} initialView="studio" />);
    describeJob();
    fireEvent.click(screen.getByRole('button', { name: 'Cover Letter' }));
    await press('Generate Resume + Cover Letter');
    await publish(api, 1, 'Save & Publish Resume');
    comeBack();
    expectJob();
    await publish(api, 2, 'Save & Publish Both');
    comeBack();
    expectNoJob();
  });

  it('is removed by Clear All, which leaves the documents alone', async () => {
    const api = await writeResume();
    await press('Clear all job details and attachments');
    expectNoJob();
    expect(screen.getByText('Cleared.')).toBeInTheDocument();
    await press('Undo: bring back the job details and attachments');
    expectJob();

    await press(/^Clear all/);
    await publish(api);
    expect(api.saveDocument).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'Engineer', company: 'Acme', country: 'France' }),
      expect.anything(),
    );
    expect(screen.queryByRole('button', { name: /^Undo/ })).toBeNull();
    // The published resume goes too, once the Studio is opened again.
    comeBack();
    expect(screen.queryByRole('button', { name: /^Save & Publish/ })).toBeNull();
  });

  it('has no button while there is nothing to clear', () => {
    render(<App api={createMockApi()} initialView="studio" />);
    expect(screen.queryByRole('button', { name: /^Clear all job/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Networking Handout/ }));
    fill(/^Event \/ Occasion/, 'Career fair');
    expect(
      screen.getByRole('button', { name: 'Clear all event details and attachments' }),
    ).toBeEnabled();
    // The event is not a field of a job application.
    fireEvent.click(screen.getByRole('button', { name: /^Networking Handout/ }));
    expect(screen.queryByRole('button', { name: /^Clear all job/ })).toBeNull();
  });
});

describe('the notes and attachments of a Career Intake', () => {
  const draft = (en: string) => ({
    section: 'projects',
    item: { name: { en, fr: en, 'pt-br': en }, timeline: { startDate: '2026-01', endDate: null } },
    matched_skill_ids: [],
    suggested_new_skills: [],
    rationale: 'From your notes.',
  });
  const notes = () => field(/Career Update Notes/);

  function createIntakeApi(...names: string[]) {
    const api = createMockApi();
    vi.spyOn(api, 'draftCareerIntake').mockResolvedValue({
      drafts: names.map(draft),
      provider_used: 'gemini',
      model_used: 'model',
      extracted_attachments_count: 1,
    } as never);
    vi.spyOn(api, 'findSimilarEntries').mockResolvedValue({ matches: [] } as never);
    vi.spyOn(api, 'commitCareerIntake').mockImplementation(
      async () =>
        ({
          section: 'projects',
          item: draft('Engine').item,
          item_id: 'p1',
          updated: false,
          created_skill_ids: [],
          profile: await api.fetchProfile().then(({ profile }) => profile),
          counts: {},
        }) as never,
    );
    return api;
  }

  async function writeDrafts(api: StudioApiClient) {
    render(<App api={api} initialView="intake" />);
    fireEvent.click(screen.getByRole('button', { name: 'Projects' }));
    fireEvent.change(notes(), { target: { value: 'Built an engine' } });
    fireEvent.change(field(/Attach images, PDFs or notes/), { target: { files: [POSTING] } });
    await press(/^Draft Entry/);
    await screen.findAllByTestId('intake-draft-review');
  }
  const save = async () =>
    fireEvent.click(
      (await screen.findAllByRole('button', { name: /^Commit to Career Database/ }))[0],
    );
  const expectNotes = () => {
    expect(notes()).toHaveValue('Built an engine');
    expect(files()).toHaveTextContent('posting.md');
    expect(screen.getByRole('button', { name: 'Projects' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  };

  it('go once the last draft is saved, and can be brought back', async () => {
    const api = createIntakeApi('Engine');
    await writeDrafts(api);
    await save();
    await waitFor(() => expect(notes()).toHaveValue(''));
    expect(files()).toBeNull();
    expect(screen.getByRole('button', { name: 'Auto-detect' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText('Cleared after saving.')).toBeInTheDocument();
    await press('Undo: bring back the notes and attachments');
    expectNotes();
  });

  it('go when the rest is discarded after a restart, because one draft was saved before', async () => {
    const api = createIntakeApi('Engine', 'Simulator');
    await writeDrafts(api);
    await save();
    await waitFor(() => expect(screen.getAllByTestId('intake-draft-review')).toHaveLength(1));
    expectNotes();
    await waitFor(async () =>
      expect(await loadKeptAttachments('intake')).toEqual([
        expect.objectContaining({ phase: 'processed' }),
      ]),
    );
    window.dispatchEvent(new Event('pagehide'));
    cleanup();

    render(<App api={api} initialView="intake" />);
    await waitFor(expectNotes);
    fireEvent.click(
      within(screen.getByTestId('intake-draft-review')).getByRole('button', { name: /^Discard/ }),
    );
    expect(notes()).toHaveValue('');
    expect(files()).toBeNull();
  });

  it('stay when something was added since the drafts were written', async () => {
    const api = createIntakeApi('Engine');
    await writeDrafts(api);
    fireEvent.change(notes(), { target: { value: 'Built an engine. Then a boat' } });
    await save();
    await waitFor(() => expect(screen.queryByTestId('intake-draft-review')).toBeNull());
    expect(notes()).toHaveValue('Built an engine. Then a boat');
    expect(files()).toHaveTextContent('posting.md');
  });

  it('stay when nothing was saved, until Clear All removes them', async () => {
    const api = createIntakeApi('Engine');
    await writeDrafts(api);
    fireEvent.click(
      within(screen.getByTestId('intake-draft-review')).getByRole('button', { name: /^Discard/ }),
    );
    expectNotes();
    await press('Clear all notes and attachments');
    expect(notes()).toHaveValue('');
    expect(files()).toBeNull();
    await waitFor(async () => expect(await loadKeptAttachments('intake')).toEqual([]));
    await press(/^Undo/);
    expectNotes();
  });
});
