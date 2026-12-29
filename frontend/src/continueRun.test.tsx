import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { StudioApiClient } from './api/client';
import type {
  CompileResponse,
  GenerateRequest,
  LanguageCode,
  StrategyResolution,
  StreamEvent,
} from './api/types';
import { createMockApi } from './test/mockStudioApi';
import { chooseCountry } from './test/selectMenu';

const LATEX = '\\documentclass{article}';
const RESEARCH: StrategyResolution = {
  strategy: 'targeted_resume',
  cultural_standard: 'continental',
  resolved_language: 'fr',
  company_type: 'startup',
  origin_country: 'France',
  rationale: 'A French start-up.',
  company_summary: '',
  engineering_focus: '',
  sources: [],
  corpus_precedent: '',
};

const compiled = (language: LanguageCode, success = true): CompileResponse => ({
  artifact_id: success ? `pdf-${language}` : null,
  success,
  pdf_path: `${language}.pdf`,
  tex_path: `${language}.tex`,
  sanitized_latex: `${LATEX}% ${language}`,
  log_output: '',
  diagnostics: success ? [] : [{ severity: 'error', message: 'Undefined', line: 1 } as never],
  page_count: 1,
  page_overflow: false,
  max_pages: 1,
  auto_repair_attempts: 0,
});

const plan = (language: LanguageCode): StreamEvent => ({
  event: 'blueprint',
  data: {
    professional_id: 'prof-1',
    blueprint: `# Plan ${language}`,
    resolved_role: 'generalist',
    job_description_used: '',
    language,
    strategy: 'generalist_online_resume',
    document_type: 'resume',
    entry_ids: ['id-chess'],
  },
});
const text = (language: LanguageCode): StreamEvent => ({
  event: 'latex',
  data: { document_type: 'resume', language, latex_code: `${LATEX}% ${language}` },
});
const pdf = (language: LanguageCode, success = true): StreamEvent => ({
  event: 'compiled',
  data: { document_type: 'resume', language, ...compiled(language, success) },
});
const DONE: StreamEvent = { event: 'done', data: { success: true } };
const whole = (language: LanguageCode) => [plan(language), text(language), pdf(language)];

/** Each run sends the next list of events; one that does not end waits to be stopped. */
function serve(api: StudioApiClient, ...runs: StreamEvent[][]) {
  return vi.spyOn(api, 'streamPipeline').mockImplementation(async (_request, onEvent, signal) => {
    const events = runs.shift() ?? [];
    events.forEach(onEvent);
    if (!events.some(({ event }) => event === 'done' || event === 'error')) {
      await new Promise((_resolve, reject) =>
        signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
      );
    }
    // The service ends a run a moment after its last event.
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
/** Clicks a button once it can be used: what fails is shown a moment before its run has ended. */
async function press(name: string | RegExp) {
  await waitFor(() => expect(button(name)).toBeEnabled());
  fireEvent.click(button(name));
}

function openBaseline(api: StudioApiClient) {
  render(<App api={api} initialView="studio" />);
  fireEvent.click(button('Baseline CVs'));
}

/** Three resumes, stopped with the English one finished and the French one planned. */
async function stopHalfway(api: StudioApiClient, ...next: StreamEvent[][]) {
  const run = serve(api, [...whole('en'), plan('fr')], ...next);
  openBaseline(api);
  await press(/^Generate Generalist Resumes/);
  await screen.findByRole('tab', { name: /^FR, in progress/ });
  await press('Stop');
  return run;
}

const HALF_FINISHED = [
  {
    document_type: 'resume',
    language: 'en',
    blueprint: '# Plan en',
    entry_ids: ['id-chess'],
    is_written: true,
  },
  {
    document_type: 'resume',
    language: 'fr',
    blueprint: '# Plan fr',
    entry_ids: ['id-chess'],
    is_written: false,
  },
];

describe('a run that ended early', () => {
  afterEach(() => localStorage.clear());

  it('goes on with what is missing instead of starting from scratch', async () => {
    const api = createMockApi();
    const run = await stopHalfway(api, [text('fr'), pdf('fr'), ...whole('pt-br'), DONE]);
    expect(screen.getByText('Stopped.')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'EN, ready, 1 page' })).toBeEnabled();
    // A document that is only planned can be read too.
    fireEvent.click(screen.getByRole('tab', { name: 'FR, only planned' }));
    expect(screen.getByRole('tab', { name: 'FR, only planned' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.queryByRole('button', { name: /^Generate Generalist/ })).toBeNull();

    await press('Continue (2 left)');
    await screen.findByRole('tab', { name: 'PT-BR, ready, 1 page' });
    expect(run).toHaveBeenCalledTimes(2);
    const [first, second] = run.mock.calls.map(([request]) => request);
    expect(first.finished).toBeUndefined();
    expect(second).toEqual({
      ...first,
      finished: { strategy_resolution: null, documents: HALF_FINISHED },
    });
    expect(screen.getByRole('tab', { name: 'EN, ready, 1 page' })).toBeInTheDocument();
    // Once everything is written, Generate means a new run again.
    await waitFor(() => expect(button(/^Generate Generalist Resumes/)).toBeEnabled());
    expect(screen.queryByRole('button', { name: 'Start over' })).toBeNull();
  });

  it('starts over when asked to, and when the settings ask for something else', async () => {
    const api = createMockApi();
    const run = await stopHalfway(api, [...whole('en'), DONE]);
    fireEvent.click(button('PT-BR'));
    expect(button('Generate Generalist Resumes (EN, FR)')).toBeEnabled();
    fireEvent.click(button('PT-BR'));
    expect(button('Continue (2 left)')).toBeEnabled();

    await press('Start over');
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(run.mock.calls[1][0].finished).toBeUndefined();
    await waitFor(() => expect(screen.queryByRole('tab', { name: /^FR/ })).toBeNull());
  });

  it('goes on after the app was closed or killed, and makes the lost PDFs again', async () => {
    const api = createMockApi();
    await stopHalfway(api);
    await screen.findByRole('button', { name: 'Continue (2 left)' });
    window.dispatchEvent(new Event('pagehide'));
    cleanup();

    const later = createMockApi();
    const run = serve(later, [text('fr'), pdf('fr'), ...whole('pt-br'), DONE]);
    const compile = vi.spyOn(later, 'compileLatex').mockResolvedValue(compiled('en'));
    render(<App api={later} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Document Studio' }));
    expect(await screen.findByText(/Select Continue in Document Studio/)).toBeInTheDocument();
    await press('Continue (3 left)');
    await screen.findByRole('tab', { name: 'PT-BR, ready, 1 page' });
    expect(compile).toHaveBeenCalledTimes(1);
    expect(compile.mock.calls[0][0]).toMatchObject({ language: 'en' });
    expect(run.mock.calls[0][0].finished?.documents).toEqual(HALF_FINISHED);
    expect(screen.getByRole('tab', { name: 'EN, ready, 1 page' })).toBeInTheDocument();
  });

  it('makes every missing PDF at once, without a model', async () => {
    const api = createMockApi();
    serve(api, [...whole('en'), ...whole('fr'), ...whole('pt-br'), DONE]);
    openBaseline(api);
    await press(/^Generate Generalist Resumes/);
    expect(await screen.findByRole('button', { name: 'Export All PDFs (3)' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /^Recompile All/ })).toBeNull();
    window.dispatchEvent(new Event('pagehide'));
    cleanup();

    const later = createMockApi();
    const run = vi.spyOn(later, 'streamPipeline');
    const compile = vi
      .spyOn(later, 'compileLatex')
      .mockImplementation(async ({ language }) => compiled(language, language !== 'fr'));
    render(<App api={later} initialView="studio" />);
    // Nothing is missing but the PDFs, so there is no run to go on with.
    expect(screen.queryByRole('button', { name: /^Continue/ })).toBeNull();
    await press('Recompile All (3)');
    await screen.findByText('Finished with LaTeX compilation errors on one or more documents.');
    expect(compile.mock.calls.map(([request]) => request.language)).toEqual(['en', 'fr', 'pt-br']);
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: 'EN, ready, 1 page' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('tab', { name: 'FR, failed, compilation errors' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /^Recompile All/ })).toBeNull();
    expect(button('Export All PDFs (2)')).toBeEnabled();
  });

  it('can stop making PDFs and says when the service fails', async () => {
    const api = createMockApi();
    serve(api, [...whole('en'), ...whole('fr'), DONE]);
    openBaseline(api);
    fireEvent.click(button('PT-BR'));
    await press(/^Generate Generalist Resumes/);
    await screen.findByRole('button', { name: 'Export All PDFs (2)' });
    window.dispatchEvent(new Event('pagehide'));
    cleanup();

    const later = createMockApi();
    const compile = vi.spyOn(later, 'compileLatex').mockImplementation(
      (_request, signal) =>
        new Promise((_resolve, reject) =>
          signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
        ),
    );
    render(<App api={later} initialView="studio" />);
    await press('Recompile All (2)');
    expect(await screen.findByRole('tab', { name: 'EN, in progress' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'FR, waiting' })).toBeDisabled();
    await press('Stop');
    expect(await screen.findByRole('tab', { name: 'FR, ready' })).toBeEnabled();
    expect(compile).toHaveBeenCalledTimes(1);

    compile.mockRejectedValue(new Error('The service is not running.'));
    await press('Recompile All (2)');
    expect(await screen.findByText(/The service is not running/)).toBeInTheDocument();
    expect(screen.getByText('Compilation failed.')).toBeInTheDocument();
  });

  it('asks no model when only a PDF is missing', async () => {
    const api = createMockApi();
    const run = serve(api, [...whole('en'), ...whole('fr'), plan('pt-br'), text('pt-br')]);
    const compile = vi.spyOn(api, 'compileLatex').mockResolvedValue(compiled('pt-br'));
    openBaseline(api);
    await press(/^Generate Generalist Resumes/);
    await screen.findByRole('tab', { name: /^PT-BR, in progress/ });
    await press('Stop');
    await press('Continue (1 left)');
    await screen.findByRole('tab', { name: 'PT-BR, ready, 1 page' });
    expect(compile).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(button(/^Generate Generalist Resumes/)).toBeEnabled();
  });

  it('keeps the finished documents when a failed run is tried with another model', async () => {
    const api = createMockApi({ gemini_free_configured: true });
    const quota: StreamEvent = { event: 'error', data: { message: '429 RESOURCE_EXHAUSTED' } };
    const run = serve(api, [...whole('en'), plan('fr'), quota], [...whole('fr'), DONE]);
    openBaseline(api);
    await press(/^Generate Generalist Resumes/);
    expect(await screen.findByRole('button', { name: 'Continue (2 left)' })).toBeEnabled();
    await press(/Free Tier/);
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(run.mock.calls[1][0]).toMatchObject({
      gemini_tier: 'free',
      finished: { documents: HALF_FINISHED },
    });
  });

  it('corrects the document again when that is what failed', async () => {
    const api = createMockApi({ gemini_free_configured: true });
    const quota: StreamEvent = { event: 'error', data: { message: '429 RESOURCE_EXHAUSTED' } };
    const run = serve(api, [
      ...whole('en'),
      ...whole('fr'),
      plan('pt-br'),
      text('pt-br'),
      pdf('pt-br', false),
      quota,
    ]);
    const fix = vi.spyOn(api, 'fixLatex').mockResolvedValue({
      latex_code: LATEX,
      compile_result: compiled('pt-br'),
    });
    openBaseline(api);
    await press(/^Generate Generalist Resumes/);
    await press(/Free Tier/);
    await screen.findByRole('tab', { name: 'PT-BR, ready, 1 page' });
    expect(fix).toHaveBeenCalledTimes(1);
    expect(fix.mock.calls[0][0]).toMatchObject({ language: 'pt-br', gemini_tier: 'free' });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('does not look the company up again', async () => {
    const api = createMockApi();
    const run = serve(api, [{ event: 'strategy', data: RESEARCH }]);
    render(<App api={api} initialView="studio" />);
    for (const [label, value] of [
      [/Job Title/, 'Engineer'],
      [/Company/, 'Acme'],
      [/Job Description/, 'Python engineer.'],
    ] as const) {
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    }
    chooseCountry('France');
    fireEvent.click(button('Cover Letter'));
    await press('Generate Resume + Cover Letter');
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    await press('Stop');
    await press('Continue (2 left)');
    await waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    const request: GenerateRequest = run.mock.calls[1][0];
    expect(request.finished).toEqual({ strategy_resolution: RESEARCH, documents: [] });
    expect(request).toMatchObject({ document_mode: 'both', job_description: 'Python engineer.' });
  });
});
