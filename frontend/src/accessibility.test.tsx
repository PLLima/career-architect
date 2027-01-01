import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { LanguageCode, StartingResume } from './api/types';
import type { AppView } from './appViews';
import { ClarificationDialog } from './components/ClarificationDialog';
import { CloseGuard } from './components/CloseGuard';
import { SectionItemCard } from './components/database/SectionItemCard';
import { createEmptySectionItem } from './components/database/sectionMeta';
import { KeepEntriesChoice } from './components/KeepEntriesChoice';
import { RestoredWorkNotice } from './components/RestoredWorkNotice';
import { StartFromChoice } from './components/StartFromChoice';
import { StrategyBanner } from './components/StrategyBanner';
import { StudioHeader } from './components/StudioHeader';
import { RestoredDraftNote } from './components/ui/RestoredDraftNote';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { makeApplication, makeMatch } from './test/applications';
import { accessibilityProblems } from './test/axe';
import {
  makeDigest,
  makeFoundJob,
  makeFoundJobDetails,
  makeListCheck,
  makeProgress,
  makeSearches,
  makeSource,
  makeSources,
  wholeCountries,
} from './test/digest';
import { EXPORT_PROFILE } from './test/exportProfile';
import { createMockApi } from './test/mockStudioApi';
import { chooseOption } from './test/selectMenu';
import { trackWork } from './utils/runningWork';
import { createEmptyDocSlot } from './utils/workspaceState';

async function renderApp(view: AppView) {
  const api = createMockApi(undefined, EXPORT_PROFILE);
  vi.spyOn(api, 'fetchArchivedDocuments').mockResolvedValue({ resumes: [], cover_letters: [] } as never);
  vi.spyOn(api, 'fetchApplications').mockResolvedValue([]);
  vi.spyOn(api, 'fetchDigest').mockResolvedValue(makeDigest());
  render(<App api={api} initialView={view} />);
  // Every view is mounted once the profile has arrived.
  await waitFor(() => expect(api.fetchProfile).toHaveBeenCalled());
}

const sectionButtons = () =>
  within(screen.getByRole('navigation', { name: 'Database sections' })).getAllByRole('button');

describe('accessibility (WCAG 2.1 A and AA)', () => {
  it.each(['home', 'studio', 'intake', 'database', 'applications', 'digest'] as const)('%s has no known problem', async (view) => {
    await renderApp(view);
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in a match with its reasons hidden and shown, and in one that failed', async () => {
    const api = createMockApi(undefined, EXPORT_PROFILE);
    vi.spyOn(api, 'fetchApplications').mockResolvedValue([
      makeApplication({ match: makeMatch({ outdated: 'changed' }) }),
    ]);
    vi.spyOn(api, 'checkApplicationMatch').mockRejectedValue(new Error('No connection.'));
    render(<App api={api} initialView="applications" />);
    fireEvent.click(await screen.findByRole('button', { name: /^Good match/ }));
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Show Why' }));
    fireEvent.click(screen.getByRole('button', { name: /more lines: What they ask for$/ }));
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Check Again' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No connection.');
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in a standard form that is out of date, and while it is written again', async () => {
    const api = createMockApi(undefined, EXPORT_PROFILE);
    const { posting } = makeApplication();
    vi.spyOn(api, 'fetchApplications').mockResolvedValue([
      makeApplication({ match: makeMatch(), posting: { ...posting, is_brief_outdated: true } }),
    ]);
    vi.spyOn(api, 'draftApplicationEnglish').mockReturnValue(new Promise(() => undefined));
    render(<App api={api} initialView="applications" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Details' }));
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Write It Again with AI' }));
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Write It Again' }));
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the Job Digest before, during and after a look', async () => {
    const api = createMockApi(undefined, EXPORT_PROFILE);
    vi.spyOn(api, 'fetchDigest').mockResolvedValue(
      makeDigest({ jobs: [], look: { state: 'never' } }),
    );
    let fail: () => void = vi.fn();
    vi.spyOn(api, 'streamJobLook').mockImplementation((_goesOn, onEvent) => {
      onEvent(makeProgress());
      return new Promise((resolve) => {
        fail = () => {
          onEvent({ event: 'error', data: { message: 'The internet cannot be reached.' } });
          resolve();
        };
      });
    });
    render(<App api={api} initialView="digest" />);
    const start = await screen.findByRole('button', { name: 'Look for Jobs' });
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(start);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
    await act(async () => fail());
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in a found job, its reasons, its text and one put aside', async () => {
    const api = createMockApi(undefined, EXPORT_PROFILE);
    const job = makeFoundJob({
      is_new: true,
      places: ['Lyon', 'Nantes', 'Paris', 'Toulouse'],
      notes: ['It asks for a PhD.'],
    });
    vi.spyOn(api, 'fetchDigest').mockResolvedValue(makeDigest({ jobs: [job] }));
    vi.spyOn(api, 'fetchFoundJob').mockResolvedValue(makeFoundJobDetails());
    vi.spyOn(api, 'decideOnJob').mockResolvedValue({ ...job, decision: 'dismissed' });
    render(<App api={api} initialView="digest" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Details' }));
    expect(await screen.findByText('In your Career Database')).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Read the Posting' }));
    expect(await screen.findByText('You will build simulators in Python.')).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Not for Me' }));
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in what somebody looks for, right and wrong', async () => {
    const { settings } = makeDigest();
    const api = createMockApi(undefined, EXPORT_PROFILE);
    vi.spyOn(api, 'fetchDigest').mockResolvedValue(
      makeDigest({
        settings: {
          ...settings,
          fields: ['data'],
          levels: ['regular'],
          places: [{ country: 'Brazil', regions: ['Bahia'] }, ...wholeCountries('France')],
          also: [],
          never: ['sales'],
          needs_permit: true,
        },
      }),
    );
    vi.spyOn(api, 'fetchRegions').mockResolvedValue(['Acre', 'Bahia']);
    render(<App api={api} initialView="digest" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'What You Look For' }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Regions of France/ })).toBeEnabled(),
    );
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Data' }));
    const type = (name: string, value: string) =>
      fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
    type('Words that always fit', 'Sales');
    type('Amount', '1,200');
    type('First month', 'spring');
    fireEvent.click(screen.getByRole('button', { name: 'Save Choices' }));
    expect(screen.getAllByRole('alert')).toHaveLength(5);
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the lists of jobs, what was left out and a new list', async () => {
    const api = createMockApi(undefined, EXPORT_PROFILE);
    const left_out = [{ title: 'Welder', url: 'https://jobs.example/7', why: 'field' as const }];
    vi.spyOn(api, 'fetchDigest').mockResolvedValue(makeDigest());
    vi.spyOn(api, 'fetchDigestSources').mockResolvedValue(
      makeSources({
        sources: [
          makeSource({ left_out, status: 'partly' }),
          makeSource({ key: 'off', name: 'Off', is_on: false }),
          makeSource({ key: 'own', name: 'Mine', sector: 'own' }),
        ],
      }),
    );
    vi.spyOn(api, 'checkNewList').mockResolvedValue(makeListCheck());
    render(<App api={api} initialView="digest" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Where and When to Look' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Aerospace and defense/ }));
    fireEvent.click(screen.getByRole('button', { name: '1 job left out here' }));
    expect(await accessibilityProblems()).toEqual([]);
    chooseOption(screen.getByRole('combobox', { name: 'Sort by' }), 'Name');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add a List' }));
    fireEvent.click(screen.getByRole('button', { name: 'Check This List' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.change(screen.getByRole('textbox', { name: 'Web address' }), {
      target: { value: 'https://careers.example/jobs' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check This List' }));
    expect(await screen.findByText('Some of its jobs:')).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the sites to open yourself and with a copied page', async () => {
    const api = createMockApi(undefined, EXPORT_PROFILE);
    vi.spyOn(api, 'fetchDigest').mockResolvedValue(makeDigest());
    vi.spyOn(api, 'fetchDigestSearches').mockResolvedValue(makeSearches());
    vi.spyOn(api, 'readCopiedPage').mockResolvedValue({
      digest: makeDigest(),
      read: 25,
      added: 3,
      known: 2,
      left_out: 20,
    });
    render(<App api={api} initialView="digest" />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Searches to Open Yourself' }));
    expect(await screen.findByRole('article', { name: 'Example Clinic' })).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
    chooseOption(screen.getByRole('combobox', { name: 'Sort by' }), 'Name');
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Paste a Copied Page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Find Jobs' }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.paste(screen.getByLabelText('Copied page'), {
      clipboardData: { getData: () => 'Jobs' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Find Jobs' }));
    expect(await screen.findByRole('button', { name: 'Show 3 New Jobs' })).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it("has no known problem in the Studio's results header, during and after a run", async () => {
    const noop = vi.fn();
    const currentDoc = {
      ...createEmptyDocSlot(),
      latexCode: '\\documentclass{article}',
      status: 'ready' as const,
    };
    const props = {
      isBusy: false,
      isProcessingAttachments: false,
      isInspectingCompletedDuringRun: false,
      workflowMode: 'baseline' as const,
      activeSlot: 'baseline:en' as const,
      activeRunningSlot: null,
      activeTab: 'latex' as const,
      splitMode: 'split' as const,
      statusMessage: 'Compiled.',
      progress: {
        step: 4,
        stepCount: 9,
        message: 'Writing the resume (EN)...',
        detail: 'The AI model is turning the plan into the finished text.',
        startedAt: 0,
        messageAt: 0,
        finished: [],
      },
      isProgressShownBelow: false,
      currentDoc,
      documents: [
        { key: 'baseline:en', label: 'EN', status: 'ready' as const, pageCount: 1 },
        { key: 'baseline:fr', label: 'FR', status: 'error' as const, pageCount: null },
        { key: 'baseline:pt-br', label: 'PT-BR', status: 'ready' as const, pageCount: 2 },
      ].map((document, index) => ({
        ...document,
        pageOverflow: index === 2,
        compileFailed: index === 1,
      })),
      uncompiledSlots: ['baseline:en', 'baseline:pt-br'] as const,
      readyBatchSlots: ['baseline:en', 'baseline:pt-br'] as const,
      needsFixBatchSlots: ['baseline:fr', 'baseline:pt-br'] as const,
      batchFixLabel: 'Fix All with AI (2)',
      hasAnyCategoryOutput: true,
      hasLatexOutput: true,
      anySlotHasLatex: true,
      onSelectDocument: noop,
      onSelectTab: noop,
      onChangeSplitMode: noop,
      onFollowLive: noop,
      onCancel: noop,
      onCompile: noop,
      onCompileAll: noop,
      onFixBatchWithAi: noop,
      onExportLocalPdfs: noop,
      onSaveBatch: noop,
      onSaveActive: noop,
    };
    const { rerender } = render(
      <main>
        <WorkspaceToolbar
          {...props}
          uncompiledSlots={[...props.uncompiledSlots]}
          readyBatchSlots={[...props.readyBatchSlots]}
          needsFixBatchSlots={[...props.needsFixBatchSlots]}
        />
        <StrategyBanner
          resolution={{
            strategy: 'generalist_online_resume',
            cultural_standard: 'anglo_saxon',
            resolved_language: 'en',
            company_type: 'unknown',
            origin_country: '',
            rationale: 'Generalist Online Resume defaults to the Anglo-Saxon standard for English.',
            company_summary: 'Builds simulators.',
            engineering_focus: '',
            sources: ['https://acme.example/careers'],
            corpus_precedent: '',
            researched_on: '2026-12-01',
          }}
          onLookUpAgain={() => Promise.resolve()}
        />
      </main>,
    );
    expect(await accessibilityProblems()).toEqual([]);

    rerender(
      <main>
        <WorkspaceToolbar
          {...props}
          isBusy
          uncompiledSlots={[]}
          isInspectingCompletedDuringRun
          activeRunningSlot="baseline:fr"
          readyBatchSlots={[]}
          needsFixBatchSlots={[]}
          documents={props.documents.map((document, index) => ({
            ...document,
            status: (['ready', 'running', 'queued'] as const)[index],
          }))}
        />
      </main>,
    );
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the questions before writing', async () => {
    render(
      <ClarificationDialog
        actionLabel="Generate Resume"
        onConfirm={vi.fn()}
        onSkip={vi.fn()}
        onCancel={vi.fn()}
        questions={[false, true].map((multiline) => ({
          id: `question-${multiline}`,
          label: multiline ? 'Personal Motivation & Focus' : 'Preferred Start Date',
          question: 'The posting does not say this.',
          placeholder: 'e.g. July 2027',
          suggested_default: 'July 2027',
          suggestion_source: 'Suggested from your answer for Intern at Acme on December 1, 2026.',
          multiline,
        }))}
      />,
    );
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the choice of keeping the entries of a resume', async () => {
    const resume = {
      saved_at: '2026-12-23T12:00:00+00:00',
      entries: [{ section: 'projects', title: 'Chess Engine' }],
      removed: ['Old Internship'],
      added: [{ section: 'projects', title: 'Drone Swarm' }],
      summary_languages: ['en'],
      summary_kept: true,
    };
    const props = { languages: ['en', 'fr'] as LanguageCode[], disabled: false, onChange: vi.fn() };
    const { rerender } = render(
      <main>
        <KeepEntriesChoice {...props} earlier={{ status: 'ready', resume }} keep />
      </main>,
    );
    expect(await accessibilityProblems()).toEqual([]);
    rerender(
      <main>
        <KeepEntriesChoice {...props} earlier={{ status: 'ready', resume }} keep={false} disabled />
      </main>,
    );
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the choice of a resume to start from', async () => {
    const resume: StartingResume = {
      id: 'r-1',
      role: 'Data Engineer',
      company: 'Acme',
      language: 'en',
      saved_at: '2026-12-01T12:00:00+00:00',
      outcome: 'interview',
      removed: 1,
    };
    const props = { resumes: [resume], disabled: false, onChange: vi.fn() };
    const { rerender } = render(
      <main>
        <StartFromChoice {...props} />
      </main>,
    );
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /^Entries: / }));
    expect(await accessibilityProblems()).toEqual([]);
    rerender(
      <main>
        <StartFromChoice {...props} chosen={resume} disabled />
      </main>,
    );
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the desktop diagnostics with the settings folder', async () => {
    const win = window as Window & { __TAURI_INTERNALS__?: { invoke?: unknown } };
    win.__TAURI_INTERNALS__ = { invoke: vi.fn(async () => null) };
    try {
      render(
        <StudioHeader
          health={null}
          healthError="The background service stopped."
          checkingHealth={false}
          provider="gemini"
          onProviderChange={vi.fn()}
          onRefreshHealth={vi.fn()}
        />,
      );
      fireEvent.click(screen.getByTestId('system-diagnostics-trigger'));
      expect(screen.getByRole('button', { name: 'Open settings folder' })).toBeInTheDocument();
      expect(await accessibilityProblems(screen.getByRole('dialog'))).toEqual([]);
    } finally {
      delete win.__TAURI_INTERNALS__;
    }
  });

  it('has no known problem in the Studio when a run that ended early can go on', async () => {
    const api = createMockApi(undefined, EXPORT_PROFILE);
    vi.spyOn(api, 'streamPipeline').mockImplementation(async (_request, onEvent) => {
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
        },
      });
      onEvent({ event: 'error', data: { message: 'The model is not available.' } });
    });
    render(<App api={api} initialView="studio" />);
    fireEvent.click(screen.getByRole('button', { name: 'Baseline CVs' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Generate Generalist Resumes/ }));
    await screen.findByRole('button', { name: 'Continue (3 left)' });
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in inputs that can be cleared and brought back', async () => {
    render(<App api={createMockApi()} initialView="studio" />);
    const labels: [string, RegExp, string][] = [
      ['Document Studio', /Job Description/, 'job details and attachments'],
      ['Career Intake', /Career Update Notes/, 'notes and attachments'],
    ];
    for (const [view, input, what] of labels) {
      fireEvent.click(
        within(screen.getByTestId('studio-header')).getByRole('button', { name: view }),
      );
      fireEvent.change(screen.getByLabelText(input), { target: { value: 'Python' } });
      const clear = screen.getByRole('button', { name: `Clear all ${what}` });
      expect(await accessibilityProblems()).toEqual([]);
      clear.focus();
      fireEvent.click(clear);
      // The keyboard stays on the button, which now brings everything back.
      expect(screen.getByRole('button', { name: `Undo: bring back the ${what}` })).toHaveFocus();
      expect(await accessibilityProblems()).toEqual([]);
    }
  });

  it('has no known problem in links that were read, could not be read, or are waiting', async () => {
    const api = createMockApi(undefined, EXPORT_PROFILE);
    vi.spyOn(api, 'readLink')
      .mockResolvedValueOnce({
        url: 'https://a.example/1',
        title: 'A job',
        quote: '[Page: A job, https://a.example/1]\nRust\n[The page goes on]\n[End of page]',
      })
      .mockRejectedValueOnce(new Error('This page asks for a login.'))
      .mockResolvedValueOnce({
        url: 'https://a.example/4',
        title: 'Jobs',
        quote:
          '[Page: Jobs, https://a.example/4]\n[Read at: https://a.example/jobs/4]\n' +
          '[List of 9 jobs, the first 2 read]\n- One\n- Two\n[End of page]',
      })
      .mockReturnValueOnce(new Promise(() => undefined));
    render(<App api={api} initialView="studio" />);
    fireEvent.change(screen.getByLabelText(/Job Description/), {
      target: { value: [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `https://a.example/${n}`).join(' ') },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Read This Link: a.example/1' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Show Text: A job' }));
    fireEvent.click(screen.getByRole('button', { name: 'Read This Link: a.example/2' }));
    await screen.findByText('This page asks for a login.');
    // A list of jobs where a posting is needed.
    fireEvent.click(screen.getByRole('button', { name: 'Read This Link: a.example/4' }));
    await screen.findByText(/^This page is a list of 9 jobs/);
    fireEvent.click(screen.getByRole('button', { name: 'Read This Link: a.example/3' }));
    expect(screen.getByRole('button', { name: 'Stop: a.example/3' })).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the contact details, their errors and the list of countries', async () => {
    await renderApp('database');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Profile Core' }));
    for (const label of ['Email *', 'Phone (Optional)', 'LinkedIn URL']) {
      fireEvent.change(screen.getByLabelText(label), { target: { value: 'no' } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Save Core Profile' }));
    expect(screen.getAllByRole('alert')).toHaveLength(3);
    expect(await accessibilityProblems()).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: /^Country of the phone number/ }));
    const search = screen.getByRole('combobox', { name: 'Search by country or code' });
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.change(search, { target: { value: 'nowhere' } });
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in wrong dates and the calendar', async () => {
    await renderApp('database');
    fireEvent.click(await screen.findByRole('button', { name: /^Projects/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Add Project/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create Entry' }));
    expect(screen.getByRole('textbox', { name: /^Start Date/ })).toBeInvalid();
    expect(await accessibilityProblems()).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Choose the start date' }));
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /choose another year$/ }));
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in a new entry that asks for what is missing', async () => {
    await renderApp('database');
    fireEvent.click(await screen.findByRole('button', { name: /^Languages/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Add Language/ }));
    chooseOption(screen.getByLabelText('Framework / Standard'), 'Custom Framework');
    fireEvent.click(screen.getByRole('button', { name: /Portfolio Website/ }));
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '1.5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Entry' }));
    expect(screen.getAllByText(/^Enter /)).toHaveLength(4);
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the website part of an interest, with its note', async () => {
    await renderApp('database');
    fireEvent.click(await screen.findByRole('button', { name: /^Interests/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Add Interest/ }));
    fireEvent.click(screen.getByRole('button', { name: /Portfolio Website/ }));
    expect(screen.getByRole('checkbox')).toHaveAccessibleDescription(/^Interests are not shown/);
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in an entry that still needs something, closed and open', async () => {
    const noop = vi.fn();
    const item = {
      ...createEmptySectionItem('experiences'),
      title: { en: 'Intern' },
      company: { en: 'Acme' },
      companyUrl: 'https://acme.example',
      detailedDescription: { en: ['Built *APIs*.', 'Led three people.'] },
      techStackRefs: ['s1', 's2', 's3', 's4', 's5', 's6', 's7'],
    };
    const card = (isExpanded: boolean) => (
      <main>
        <h2>Experiences</h2>
        <SectionItemCard
          section="experiences"
          item={item}
          locale="en"
          record={{ languages: ['en', 'fr'], usesOfSkill: new Map() }}
          skillById={new Map()}
          isExpanded={isExpanded}
          onToggle={noop}
          onEdit={noop}
          onDelete={noop}
        />
      </main>
    );
    const { rerender } = render(card(false));
    expect(screen.getByText('Text missing in French')).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
    rerender(card(true));
    expect(screen.getByRole('heading', { name: 'Still to complete' })).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the card of an interest with its website settings open', async () => {
    const noop = vi.fn();
    render(
      <main>
        <SectionItemCard
          section="interests"
          item={createEmptySectionItem('interests')}
          locale="en"
          record={{ languages: [], usesOfSkill: new Map() }}
          skillById={new Map()}
          isExpanded
          onToggle={noop}
          onEdit={noop}
          onDelete={noop}
        />
      </main>,
    );
    expect(screen.getByText(/Interests are not shown on the website/)).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in a list that takes a new sub-category, in French', async () => {
    await renderApp('database');
    fireEvent.click(await screen.findByRole('button', { name: /^Projects/ }));
    fireEvent.click(await screen.findByRole('button', { name: /^Add Project/ }));
    fireEvent.click(screen.getByRole('button', { name: 'New Skill' }));
    const skill = within(screen.getByRole('dialog', { name: 'Add Skill' }));
    fireEvent.click(skill.getByRole('button', { name: 'fr' }));
    fireEvent.click(screen.getByRole('button', { name: /^Sub-Category: / }));
    const search = screen.getByRole('combobox', { name: 'Search or add a sub-category' });
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.change(search, { target: { value: 'Robotics' } });
    expect(screen.getByRole('option', { name: 'Add “Robotics”' })).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the notices about restored work and their question', async () => {
    const actions = { onOpen: vi.fn(), onDiscard: vi.fn(), onDismiss: vi.fn() };
    render(
      <>
        <RestoredWorkNotice
          {...actions}
          parts={['2 unpublished documents', 'the job details']}
          place="Document Studio"
          hint="Recompile the documents to preview or publish their PDFs."
          staying="What you have published stays in Saved Documents."
        />
        <RestoredWorkNotice
          {...actions}
          parts={['your notes']}
          place="Career Intake"
          staying="What you have saved stays in your Career Database."
        />
        <RestoredWorkNotice
          {...actions}
          isForm
          parts={['a project', 'Profile Core']}
          place="Career Database"
          staying="What you have saved stays."
        />
        <RestoredDraftNote />
      </>,
    );
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(screen.getAllByRole('button', { name: /^Discard/ })[0]);
    expect(await accessibilityProblems(screen.getByRole('alertdialog'))).toEqual([]);
  });

  it('has no known problem in the question before closing over work', async () => {
    const callbacks: Array<(event: { payload: null }) => void> = [];
    vi.stubGlobal('__TAURI_INTERNALS__', {
      invoke: vi.fn(async () => null),
      transformCallback: (callback: (typeof callbacks)[number]) => callbacks.push(callback),
    });
    let finish = () => {};
    try {
      render(<CloseGuard />);
      act(() => {
        void trackWork('POST', '/api/pipeline/stream', () => new Promise<void>((resolve) => {
          finish = resolve;
        }));
      });
      act(() => callbacks.forEach((callback) => callback({ payload: null })));
      expect(await accessibilityProblems(screen.getByRole('alertdialog'))).toEqual([]);
      fireEvent.click(screen.getByRole('button', { name: 'Close when finished' }));
      expect(await accessibilityProblems(screen.getByRole('alertdialog'))).toEqual([]);
    } finally {
      await act(async () => finish());
      vi.unstubAllGlobals();
    }
  });

  it('has no known problem in a Main Menu that says what waits', async () => {
    const api = createMockApi(undefined, EXPORT_PROFILE);
    const overview = { your_turn: 3, waiting: 12, last_look_at: '2026-12-28T12:00:00+00:00' };
    vi.spyOn(api, 'fetchOverview').mockResolvedValue(overview);
    render(<App api={api} initialView="home" />);
    await screen.findByText('Your turn: 3');
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('has no known problem in the list of shortcuts', async () => {
    await renderApp('home');
    fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
    expect(await accessibilityProblems(screen.getByRole('dialog'))).toEqual([]);
  });

  it('has no known problem in Visual Media and its delete confirmation', async () => {
    const api = createMockApi(undefined, EXPORT_PROFILE);
    vi.spyOn(api, 'fetchMediaAssets').mockResolvedValue({
      cloudinary_configured: true,
      assets: [
        {
          local_filename: 'ProfilePhoto.jpg',
          cloudinary_name: 'profile-photo-default',
          asset_format: 'jpg',
          cached_locally: true,
          local_bytes: 120_000,
          cloudinary_bytes: 240_000,
          cloudinary_url: 'https://res.cloudinary.com/demo/image/upload/profile-photo-default.jpg',
          width: 1000,
          height: 1000,
          uploaded_at: '2026-12-01T10:00:00Z',
        },
      ],
    });
    render(<App api={api} initialView="database" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Visual Media' }));
    const deleteBtn = await screen.findByRole('button', {
      name: 'Delete Profile Photo (High-Res)',
    });
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(deleteBtn);
    expect(await accessibilityProblems(screen.getByRole('alertdialog'))).toEqual([]);
  });

  it('has no known problem in any Career Database section or entry form', async () => {
    await renderApp('database');
    await waitFor(() => expect(screen.getAllByText(/Ada Lovelace/).length).toBeGreaterThan(0));
    const names = sectionButtons().map((button) => button.textContent ?? '');
    const problems: Record<string, string[]> = {};
    const forms: string[] = [];
    for (const [index, name] of names.entries()) {
      fireEvent.click(sectionButtons()[index]);
      problems[name] = await accessibilityProblems();
      const add = screen.queryByRole('button', { name: /^Add (?!skills)/ });
      if (add) {
        fireEvent.click(add);
        const dialog = await screen.findByRole('dialog');
        forms.push(within(dialog).getByRole('heading', { level: 2 }).textContent ?? '');
        problems[`${name} form`] = await accessibilityProblems(dialog);
        fireEvent.click(within(dialog).getByRole('button', { name: 'Close dialog' }));
      }
    }
    expect(Object.entries(problems).filter(([, found]) => found.length > 0)).toEqual([]);
    expect(names.length).toBeGreaterThanOrEqual(14);
    expect(forms.length).toBeGreaterThanOrEqual(8);
  }, 60_000);
});
