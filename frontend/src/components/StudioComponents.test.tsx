import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import type { HealthResponse, StrategyResolution } from '../api/types';
import {
  ALL_BASELINE_LANGUAGES,
  type StudioFormState,
} from '../utils/formValidation';
import { BlueprintViewer } from './BlueprintViewer';
import { ClarificationDialog } from './ClarificationDialog';
import { DiagnosticsDrawer } from './DiagnosticsDrawer';
import { ErrorAlertBanner } from './ErrorAlertBanner';
import { JobConfigSidebar } from './JobConfigSidebar';
import { LatexEditor } from './LatexEditor';
import { StrategyBanner } from './StrategyBanner';
import { StudioHeader } from './StudioHeader';
import { FileDropLayer } from './ui/FileDropLayer';
import { useAttachmentList } from '../hooks/useAttachmentList';
import { useExternalLinks } from '../hooks/useExternalLinks';
import { followFieldEdits } from '../utils/fieldHistory';

function StudioDropLayer({ children }: { children: ReactNode }) {
  return <FileDropLayer activeTarget="studio">{children}</FileDropLayer>;
}

type SidebarHarnessProps = Omit<
  ComponentProps<typeof JobConfigSidebar>,
  | 'attachments'
  | 'links'
  | 'isProcessingAttachments'
  | 'earlierResume'
  | 'startingResumes'
  | 'clearedBy'
  | 'onClear'
  | 'onUndoClear'
> &
  Partial<Pick<ComponentProps<typeof JobConfigSidebar>, 'isProcessingAttachments' | 'earlierResume'>>;

/** The sidebar with its own attachment list, as App provides it. */
function SidebarHarness({
  isProcessingAttachments = false,
  earlierResume = { status: 'ready', resume: null },
  ...props
}: SidebarHarnessProps) {
  const attachments = useAttachmentList();
  return (
    <JobConfigSidebar
      {...props}
      isProcessingAttachments={isProcessingAttachments}
      earlierResume={earlierResume}
      startingResumes={[]}
      attachments={attachments}
      links={{ states: new Map(), read: vi.fn(), stop: vi.fn() }}
      clearedBy={null}
      onClear={vi.fn()}
      onUndoClear={vi.fn()}
    />
  );
}

function makeForm(patch: Partial<StudioFormState> = {}): StudioFormState {
  return {
    workflowMode: 'application',
    includeResume: true,
    includeCoverLetter: false,
    networkingHandout: false,
    baselineStrategy: 'generalist_online_resume',
    baselineLanguages: [...ALL_BASELINE_LANGUAGES],
    role: 'Embedded Engineer',
    company: 'Thales',
    country: 'France',
    eventName: '',
    jobDescription: 'C++ RTOS role.',
    ...patch,
  };
}

describe('Studio UI Components', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders BlueprintViewer headings, codeblocks, blockquotes, links, tooltips, hr, and edit raw mode', () => {
    const onChange = vi.fn();
    const md = [
      '# Main Heading',
      '### Sub Heading',
      '#### Deep Heading',
      '---',
      '> Quoted note with *italic* text.',
      '',
      '```latex',
      '\\section{Summary}',
      '```',
      '',
      '- **Entry** [TARGET MATCH] [SECONDARY ENTRY] (`id-1`) [Docs](https://example.com "Site") [Why?](#why "Strong fit")',
      '  - Child bullet',
      '',
      'Paragraph line 1',
      'Paragraph line 2',
    ].join('\n');

    const { rerender } = render(
      <BlueprintViewer value={md} onChange={onChange} />,
    );
    expect(screen.getByTestId('blueprint-markdown-preview')).toBeInTheDocument();
    expect(screen.getByText('Main Heading')).toBeInTheDocument();
    expect(screen.getByText('Sub Heading')).toBeInTheDocument();
    expect(screen.getByText('Deep Heading')).toBeInTheDocument();
    expect(screen.getByText('\\section{Summary}')).toBeInTheDocument();
    // Each tag has a sign of its own, next to its color.
    expect(screen.getByText('TARGET MATCH').querySelector('.lucide-target')).toBeInTheDocument();
    expect(screen.getByText('SECONDARY ENTRY').querySelector('.lucide-layers')).toBeInTheDocument();

    // Hover/focus/click RationaleTooltip
    const whyBtn = screen.getByRole('button', { name: /Model rationale: Strong fit/i });
    fireEvent.mouseEnter(whyBtn.parentElement!);
    expect(screen.getByTestId('blueprint-rationale-tooltip')).toBeInTheDocument();
    fireEvent.mouseLeave(whyBtn.parentElement!);
    fireEvent.focus(whyBtn);
    expect(screen.getByTestId('blueprint-rationale-tooltip')).toBeInTheDocument();
    fireEvent.blur(whyBtn);
    fireEvent.click(whyBtn);
    expect(screen.getByTestId('blueprint-rationale-tooltip')).toBeInTheDocument();

    // The app-wide link handler opens links in the system browser.
    renderHook(() => useExternalLinks());
    const invoke = vi.fn().mockResolvedValue(undefined);
    const win = window as unknown as { __TAURI_INTERNALS__?: { invoke?: typeof invoke } };
    const prevTauri = win.__TAURI_INTERNALS__;
    win.__TAURI_INTERNALS__ = { invoke };
    try {
      fireEvent.click(screen.getByRole('link', { name: 'Docs' }));
      expect(invoke).toHaveBeenCalledWith('open_external_url', {
        url: 'https://example.com',
      });
    } finally {
      win.__TAURI_INTERNALS__ = prevTauri;
    }

    // Switch to Edit Raw mode and edit
    fireEvent.click(screen.getByRole('button', { name: /Edit Raw/i }));
    const editor = screen.getByLabelText('Reasoner blueprint editor');
    fireEvent.change(editor, { target: { value: '# Updated' } });
    expect(onChange).toHaveBeenCalledWith('# Updated');
    fireEvent.click(screen.getByRole('button', { name: /Formatted/i }));

    // Empty placeholder state
    rerender(<BlueprintViewer value="   " onChange={onChange} />);
    expect(screen.getByText(/Run the pipeline to generate/i)).toBeInTheDocument();
  });

  it('renders ErrorAlertBanner actions, copy details, cloud/local fallbacks, and dismiss', async () => {
    const onSwitch = vi.fn();
    const onDismiss = vi.fn();
    const onRetryFree = vi.fn();
    const onRetryLocal = vi.fn();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const { rerender } = render(
      <ErrorAlertBanner
        message="ClientError: 429 RESOURCE_EXHAUSTED. {'error': {'message': 'Monthly spending cap hit.'}}"
        provider="gemini"
        geminiConfigured={true}
        geminiFreeConfigured={true}
        geminiFreeModel="gemini-3.5-flash-lite"
        failedGeminiTier="paid"
        canRetryAction={true}
        onRetryWithFreeTier={onRetryFree}
        onRetryInLocalMode={onRetryLocal}
        onSwitchProvider={onSwitch}
        onDismiss={onDismiss}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Retry with Gemini Free Tier/i }),
    );
    expect(onRetryFree).toHaveBeenCalledTimes(1);

    // Open technical details and copy
    fireEvent.click(screen.getByRole('button', { name: /Technical details/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Copy$/i }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText('Copied')).toBeInTheDocument();

    // Local error proposes Switch to Cloud Mode
    rerender(
      <ErrorAlertBanner
        message="RuntimeError: Ollama model 'qwen3.5:4b' returned empty output."
        provider="ollama"
        geminiConfigured={true}
        onSwitchProvider={onSwitch}
        onDismiss={onDismiss}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Switch to Cloud Mode/i }));
    expect(onSwitch).toHaveBeenCalledWith('gemini');
    expect(onDismiss).toHaveBeenCalled();

    // Free-tier failure proposes Retry in Local Mode & Switch to Local Mode
    rerender(
      <ErrorAlertBanner
        message="429 quota exceeded"
        provider="gemini"
        geminiConfigured={true}
        geminiFreeConfigured={true}
        failedGeminiTier="free"
        canRetryAction={true}
        onRetryInLocalMode={onRetryLocal}
        onSwitchProvider={onSwitch}
        onDismiss={onDismiss}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Retry in Local Mode/i }));
    expect(onRetryLocal).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Switch to Local Mode/i }));
    expect(onSwitch).toHaveBeenCalledWith('ollama');
  });

  it('renders StudioHeader offline, degraded/error diagnostics popover, escape/outside close, and recheck', () => {
    const onProviderChange = vi.fn();
    const onRefreshHealth = vi.fn();

    // Offline state (health === null)
    const { rerender } = render(
      <StudioHeader
        health={null}
        healthError="Connection refused"
        checkingHealth={false}
        provider="gemini"
        onProviderChange={onProviderChange}
        onRefreshHealth={onRefreshHealth}
      />,
    );
    fireEvent.click(screen.getByTestId('system-diagnostics-trigger'));
    expect(screen.getByTestId('system-diagnostics-popover')).toBeInTheDocument();
    expect(screen.getByText(/The background service is not running/i)).toBeInTheDocument();

    // Close via Escape
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('system-diagnostics-popover')).not.toBeInTheDocument();

    // Legacy health payload without components array (fallback issues for pdflatex + unconfigured gemini)
    const legacyHealth: HealthResponse = {
      status: 'ok',
      probed: false,
      active_provider: 'ollama',
      gemini_configured: false,
      ollama_model: 'qwen3.5:4b',
      ollama_coder_model: 'qwen2.5-coder:7b',
      reasoner_model: 'qwen3.5:4b',
      coder_model: 'qwen2.5-coder:7b',
      reasoner_think: false,
      coder_think: false,
      ollama_num_ctx: 8192,
      pdflatex_available: false,
      cloudinary_configured: false,
      github_deploy_configured: false,
      components: [],
    };
    rerender(
      <StudioHeader
        health={legacyHealth}
        healthError={null}
        checkingHealth={false}
        provider="gemini"
        onProviderChange={onProviderChange}
        onRefreshHealth={onRefreshHealth}
      />,
    );
    expect(screen.getByText(/2 system issues/i)).toBeInTheDocument();

    // Component-level diagnostics with ok, degraded, error, unconfigured statuses
    const richHealth: HealthResponse = {
      ...legacyHealth,
      gemini_configured: true,
      pdflatex_available: true,
      components: [
        { id: 'mongodb', name: 'MongoDB', status: 'ok', detail: 'OK', required: true },
        { id: 'ollama', name: 'Local Ollama', status: 'degraded', detail: 'Missing coder', required: false },
        { id: 'tesseract', name: 'Tesseract OCR', status: 'error', detail: 'Missing', required: false },
        { id: 'cloudinary', name: 'Cloudinary', status: 'unconfigured', detail: 'Local only', required: false },
      ],
    };
    rerender(
      <StudioHeader
        health={richHealth}
        healthError={null}
        checkingHealth={false}
        provider="ollama"
        onProviderChange={onProviderChange}
        onRefreshHealth={onRefreshHealth}
      />,
    );
    fireEvent.click(screen.getByTestId('system-diagnostics-trigger'));
    expect(screen.getByText('MongoDB')).toBeInTheDocument();
    expect(screen.getByText('Local Ollama')).toBeInTheDocument();
    expect(screen.getByText('Tesseract OCR')).toBeInTheDocument();
    expect(screen.getByText('Cloudinary')).toBeInTheDocument();
    // The states are said in words, each with a sign of its own next to its color.
    const states = ['Ready', 'Needs attention', 'Not working', 'Not set up'].map((state) =>
      screen.getByText(state),
    );
    for (const state of states) {
      expect(state.querySelector('svg')).toBeInTheDocument();
    }
    expect(screen.getByTestId('system-diagnostics-popover')).not.toHaveTextContent(
      /degraded|unconfigured|error/i,
    );

    // Check again button + click outside closes popover
    fireEvent.click(screen.getByRole('button', { name: /Check again/i }));
    expect(onRefreshHealth).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('system-diagnostics-popover')).not.toBeInTheDocument();
  });

  it('offers the settings folder in the desktop app only, and says when it cannot open', async () => {
    const win = window as Window & { __TAURI_INTERNALS__?: { invoke?: unknown } };
    const header = (
      <StudioHeader
        health={null}
        healthError="The background service stopped."
        checkingHealth={false}
        provider="gemini"
        onProviderChange={vi.fn()}
        onRefreshHealth={vi.fn()}
      />
    );
    const { unmount } = render(header);
    fireEvent.click(screen.getByTestId('system-diagnostics-trigger'));
    expect(screen.getByText('The background service stopped.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open settings folder' })).not.toBeInTheDocument();
    unmount();

    const invoke = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce('The settings folder could not be opened. The README says where to find it.');
    win.__TAURI_INTERNALS__ = { invoke };
    try {
      render(header);
      fireEvent.click(screen.getByTestId('system-diagnostics-trigger'));
      expect(screen.getByText(/fill in the settings file, save it/)).toBeInTheDocument();
      const open = screen.getByRole('button', { name: 'Open settings folder' });
      fireEvent.click(open);
      expect(invoke).toHaveBeenCalledWith('open_settings_folder');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      fireEvent.click(open);
      expect(await screen.findByRole('alert')).toHaveTextContent(/README says where to find it/);
    } finally {
      delete win.__TAURI_INTERNALS__;
    }
  });

  it('covers DiagnosticsDrawer tabs, collapse/expand, jump-to-line, auto-repaired badge, and batch fix', () => {
    const onJump = vi.fn();
    const onRunFix = vi.fn();
    const onRunBatchFix = vi.fn();
    const onChangeFeedback = vi.fn();

    const { rerender } = render(
      <DiagnosticsDrawer
        compileResult={{
          success: false,
          pdf_path: '',
          tex_path: 'a.tex',
          sanitized_latex: 'tex',
          log_output: '! Undefined control sequence.',
          diagnostics: [
            { line: 12, message: 'Undefined control sequence', severity: 'error' },
            { line: null, message: 'General error', severity: 'error' },
          ],
          page_count: 2,
          page_overflow: true,
          max_pages: 1,
          artifact_id: null,
        }}
        fixFeedback="Fix line 12"
        onChangeFixFeedback={onChangeFeedback}
        onRunFix={onRunFix}
        batchFixCount={2}
        onRunBatchFix={onRunBatchFix}
        onJumpToLine={onJump}
        isBusy={false}
        hasLatex={true}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /L12/i }));
    expect(onJump).toHaveBeenCalledWith(12);
    fireEvent.click(screen.getByTestId('batch-fix-ai-drawer-button'));
    expect(onRunBatchFix).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('left-out-notice')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Raw pdflatex Log/i }));
    expect(screen.getByText('! Undefined control sequence.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Diagnostics/i }));
    fireEvent.click(screen.getByRole('button', { name: /Compiler & AI Repair/i }));
    expect(screen.queryByLabelText('AI repair instructions')).not.toBeInTheDocument();

    // Auto-repaired clean state
    rerender(
      <DiagnosticsDrawer
        compileResult={{
          success: true,
          pdf_path: 'a.pdf',
          tex_path: 'a.tex',
          sanitized_latex: 'tex',
          log_output: '',
          diagnostics: [],
          page_count: 1,
          page_overflow: false,
          max_pages: 1,
          auto_repair_attempts: 2,
          left_out: 'To fit on one page, the resume leaves out Chess.',
          artifact_id: 'art-1',
        }}
        fixFeedback=""
        onChangeFixFeedback={onChangeFeedback}
        onRunFix={onRunFix}
        onJumpToLine={onJump}
        isBusy={false}
        hasLatex={true}
      />,
    );
    expect(screen.getByTestId('auto-repaired-badge')).toHaveTextContent(
      'Auto-repaired (2 passes)',
    );
    expect(screen.getByTestId('left-out-notice')).toHaveTextContent('leaves out Chess.');
  });

  it('describes the open document in plain text, with the cover letter register', () => {
    const res: StrategyResolution = {
      strategy: 'targeted_resume',
      cultural_standard: 'anglo_saxon',
      resolved_language: 'en',
      company_type: 'quant_ib',
      origin_country: 'US',
      rationale: 'Quant firm applies Anglo-Saxon standard.',
      company_summary: 'Global trading firm.',
      engineering_focus: 'Low-latency C++ systems.',
      sources: ['https://www.example.com/about', 'not-a-valid-url'],
      corpus_precedent: 'Matched 2 prior resumes.',
    };

    const { rerender } = render(<StrategyBanner resolution={res} documentType="cover_letter" />);
    const banner = screen.getByTestId('strategy-resolution-banner');
    expect(banner).toHaveTextContent(
      'Cover Letter·, English·, Anglo-Saxon register (signed)·, Quant / IB, US',
    );
    expect(within(banner).queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('example.com')).toBeInTheDocument();
    expect(screen.getByText('Source')).toBeInTheDocument();

    rerender(
      <StrategyBanner
        resolution={{
          ...res,
          strategy: 'master_cv',
          cultural_standard: 'continental',
          resolved_language: 'pt-br',
          company_type: 'unknown',
          origin_country: '',
        }}
      />,
    );
    expect(banner).toHaveTextContent(
      'Master CV·, Portuguese (Brazil)·, Continental format (photo and interests)',
    );
    rerender(<StrategyBanner resolution={{ ...res, resolved_language: 'de' as never }} />);
    expect(banner).toHaveTextContent('Targeted ATS Resume·, DE·, Anglo-Saxon format (no photo)');
  });

  it('says when the company was looked up, and has that done again once', async () => {
    const user = userEvent.setup();
    const found = {
      strategy: 'targeted_resume',
      cultural_standard: 'continental',
      resolved_language: 'fr',
      company_type: 'multinational',
      origin_country: 'France',
      rationale: 'A French group.',
      company_summary: 'Builds simulators.',
      engineering_focus: '',
      sources: [],
      corpus_precedent: '',
      researched_on: '2026-12-01',
    } satisfies StrategyResolution;
    const lookUpAgain = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('The database does not answer.'))
      .mockResolvedValue(undefined);
    const banner = (resolution: StrategyResolution, onLookUpAgain?: () => Promise<void>) => (
      <StrategyBanner resolution={resolution} onLookUpAgain={onLookUpAgain} />
    );
    const { rerender } = render(banner(found, lookUpAgain));
    const button = () => screen.getByRole('button', { name: 'Look Up Again' });
    expect(screen.getByText('Found on December 1, 2026.')).toBeInTheDocument();

    await user.click(button());
    expect(await screen.findByText('The database does not answer.')).toBeInTheDocument();
    await user.click(button());
    const done = 'The next document will look this company up again.';
    expect(await screen.findByText(done)).toBe(screen.getByRole('status'));
    // It keeps the focus, and does nothing more.
    expect(button()).toHaveFocus();
    expect(button()).toHaveAttribute('aria-disabled', 'true');
    await user.click(button());
    expect(lookUpAgain).toHaveBeenCalledTimes(2);

    // What the next document found can be of the same day.
    rerender(banner({ ...found }, lookUpAgain));
    expect(screen.queryByText(done)).not.toBeInTheDocument();
    expect(button()).not.toHaveAttribute('aria-disabled');

    // Nothing is kept, a value that cannot be read, or a document about no company.
    for (const researched_on of ['', undefined, 'soon', 20261201 as never]) {
      rerender(banner({ ...found, researched_on }, lookUpAgain));
      expect(screen.queryByText(/^Found on/)).not.toBeInTheDocument();
    }
    rerender(banner(found));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('covers ClarificationDialog multiline textarea, submit, skip, and Escape cancel', () => {
    onTestFinished(followFieldEdits(document));
    const onConfirm = vi.fn();
    const onSkip = vi.fn();
    const onCancel = vi.fn();

    render(
      <ClarificationDialog
        actionLabel="Generate"
        onConfirm={onConfirm}
        onSkip={onSkip}
        onCancel={onCancel}
        questions={[
          {
            id: 'note',
            label: 'Connection',
            question: 'How do you know the team?',
            placeholder: 'Met at forum',
            suggested_default: '',
            multiline: true,
          },
          {
            id: 'team',
            label: 'Team',
            question: 'Which team?',
            placeholder: 'e.g. Quant',
            suggested_default: '',
            multiline: false,
          },
        ]}
      />,
    );

    const connection = screen.getByLabelText('Connection');
    fireEvent.change(connection, { target: { value: 'Met recruiter at booth' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply & Generate/i }));
    expect(onConfirm).toHaveBeenCalledWith(
      '[Candidate Clarifications]\n- Connection: Met recruiter at booth',
    );
    // Ctrl+Z / Ctrl+Y and Ctrl+Enter work in the answer boxes too.
    fireEvent.change(connection, { target: { value: 'Met recruiter at booth B12' } });
    fireEvent.keyDown(connection, { key: 'z', ctrlKey: true });
    expect(connection).toHaveValue('Met recruiter at booth');
    fireEvent.keyDown(connection, { key: 'y', ctrlKey: true });
    fireEvent.change(screen.getByLabelText('Team'), { target: { value: 'Quant' } });
    fireEvent.keyDown(screen.getByLabelText('Team'), { key: 'Enter', ctrlKey: true });
    expect(onConfirm).toHaveBeenLastCalledWith(
      '[Candidate Clarifications]\n- Connection: Met recruiter at booth B12\n- Team: Quant',
    );
    fireEvent.click(screen.getByRole('button', { name: /Skip & Generate/i }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('says which earlier answer it suggests, and lets it be changed', () => {
    const onConfirm = vi.fn();
    const source =
      'Suggested from your answer for Software Intern at Example Robotics on December 1, 2026.';
    const question = { question: 'When?', placeholder: 'e.g. July 2027', multiline: false };
    render(
      <ClarificationDialog
        actionLabel="Generate"
        onConfirm={onConfirm}
        onSkip={vi.fn()}
        onCancel={vi.fn()}
        questions={[
          {
            ...question,
            id: 'preferred_start_date',
            label: 'Preferred Start Date',
            suggested_default: 'July 2027',
            suggestion_source: source,
          },
          {
            ...question,
            id: 'preferred_duration',
            label: 'Target Duration',
            suggested_default: '',
            suggestion_source: '',
          },
        ]}
      />,
    );
    const start = screen.getByLabelText('Preferred Start Date');
    expect(start).toHaveValue('July 2027');
    expect(start).toHaveAccessibleDescription(source);
    expect(screen.getByLabelText('Target Duration')).not.toHaveAttribute('aria-describedby');

    fireEvent.change(start, { target: { value: 'September 2027' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply & Generate' }));
    expect(onConfirm).toHaveBeenCalledWith(
      '[Candidate Clarifications]\n- Preferred Start Date: September 2027',
    );
  });

  it('covers LatexEditor theme/readonly updates, diagnostics, and focusRequest line jumping', () => {
    const onChange = vi.fn();
    const onCompile = vi.fn();

    const { rerender } = render(
      <LatexEditor
        value={'\\documentclass{article}\n\\begin{document}\nHello\n\\end{document}'}
        onChange={onChange}
        diagnostics={[]}
        isDark={false}
        readOnly={false}
        onCompileShortcut={onCompile}
      />,
    );

    rerender(
      <LatexEditor
        value={'\\documentclass{article}\n\\begin{document}\nUpdated\n\\end{document}'}
        onChange={onChange}
        diagnostics={[{ line: 3, message: 'Bad cmd', severity: 'error' }]}
        isDark={true}
        readOnly={true}
        focusRequest={{ line: 3, seq: 1 }}
        onCompileShortcut={onCompile}
      />,
    );

    expect(screen.getByTestId('latex-codemirror')).toHaveAttribute(
      'data-readonly',
      'true',
    );
    // Screen readers announce the editor by its name.
    expect(screen.getByRole('textbox', { name: 'LaTeX source' })).toBeInTheDocument();
  });

  it('attaches JobConfigSidebar drops, pastes and uploads as chips without copying their text', async () => {
    const onChange = vi.fn();
    const onImportError = vi.fn();
    const onRun = vi.fn();
    const props = { isBusy: false, onChange, onImportError, onRunFullPipeline: onRun };

    const { rerender } = render(<SidebarHarness form={makeForm()} {...props} />, {
      wrapper: StudioDropLayer,
    });

    const aside = screen.getByText('Workflow').closest('section')!;
    const jdTextarea = screen.getByLabelText(/Job Description & Context/i);
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    expect(screen.queryByText(/characters/i)).not.toBeInTheDocument();

    // Paste an image via clipboard.items
    const pastedImg = new File(['png'], 'clip.png', { type: 'image/png' });
    const pasted = fireEvent.paste(jdTextarea, {
      clipboardData: {
        files: [],
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => pastedImg }],
        getData: () => '',
      },
    });
    expect(pasted).toBe(false);
    const chips = screen.getByRole('list', { name: 'Attachments' });
    expect(within(chips).getByRole('img', { name: 'clip.png' })).toBeInTheDocument();

    // A pasted image path is left for the sidecar to read (browser tab).
    fireEvent.paste(jdTextarea, {
      clipboardData: {
        files: [],
        items: [],
        getData: (type: string) => (type === 'text/plain' ? '/tmp/offer.png' : ''),
      },
    });
    expect(within(chips).getByRole('img', { name: 'offer.png' })).toBeInTheDocument();

    // Dragging files anywhere shows the window overlay -> drop text + pdf + image files
    fireEvent.dragEnter(aside, { dataTransfer: { types: ['Files'] } });
    const dragOver = { types: ['Files'], dropEffect: 'move' };
    fireEvent.dragOver(aside, { dataTransfer: dragOver });
    expect(dragOver.dropEffect).toBe('copy');
    expect(screen.getByTestId('file-drop-overlay')).toHaveTextContent(
      /Drop files here.*added to the job context/,
    );
    fireEvent.drop(aside, {
      dataTransfer: {
        files: [
          new File(['Extra role notes'], 'notes.txt', { type: 'text/plain' }),
          new File(['%PDF-1.4'], 'spec.pdf', { type: 'application/pdf' }),
          new File(['img'], 'shot.jpg', { type: 'image/jpeg' }),
        ],
        getData: () => '',
      },
    });
    expect(screen.queryByTestId('file-drop-overlay')).not.toBeInTheDocument();
    expect(chips).toHaveTextContent('notes.txt');
    expect(chips).toHaveTextContent('spec.pdfPDF • 8 B');
    expect(within(chips).getByRole('img', { name: 'shot.jpg' })).toBeInTheDocument();
    // Nothing is transcribed into the text box.
    expect(onChange).not.toHaveBeenCalled();

    // Remove one attachment; upload another through the file picker.
    fireEvent.click(screen.getByRole('button', { name: 'Remove spec.pdf' }));
    expect(chips).not.toHaveTextContent('spec.pdf');
    fireEvent.change(screen.getByLabelText('Attach job description files, PDFs, or screenshots'), {
      target: { files: [new File(['# Team'], 'team.md', { type: 'text/markdown' })] },
    });
    expect(chips).toHaveTextContent('team.md');

    // A dropped file URI (no files), and a dragLeave that hides the overlay.
    fireEvent.dragEnter(aside, { dataTransfer: { types: ['text/uri-list'] } });
    fireEvent.dragLeave(aside, { dataTransfer: { types: ['text/uri-list'] } });
    expect(screen.queryByTestId('file-drop-overlay')).not.toBeInTheDocument();
    fireEvent.drop(aside, {
      dataTransfer: {
        types: ['text/uri-list'],
        files: [],
        getData: (type: string) => (type === 'text/uri-list' ? 'file:///tmp/screen.webp' : ''),
      },
    });
    expect(within(chips).getByRole('img', { name: 'screen.webp' })).toBeInTheDocument();

    // A dropped web link joins the context as text.
    fireEvent.drop(aside, {
      dataTransfer: {
        types: ['text/uri-list', 'text/plain'],
        files: [],
        getData: (type: string) =>
          type === 'text/plain' || type === 'text/uri-list' ? ' https://acme.example/jobs/42 ' : '',
      },
    });
    expect(onChange).toHaveBeenCalledWith({
      jobDescription: 'C++ RTOS role.\n\nhttps://acme.example/jobs/42',
    });
    // Ctrl+Enter generates from the context box.
    expect(screen.getByRole('button', { name: 'Generate Resume' })).toHaveAttribute(
      'title',
      'Generate Resume (Ctrl+Enter)',
    );
    fireEvent.keyDown(jdTextarea, { key: 'Enter', ctrlKey: true });
    expect(onRun).toHaveBeenCalledTimes(1);
    onChange.mockClear();
    fireEvent.drop(aside, { dataTransfer: { types: ['text/uri-list'], files: [], getData: () => ' ' } });
    expect(onChange).not.toHaveBeenCalled();

    // Prose pastes stay text; unsupported drops are reported.
    const proseEvent = fireEvent.paste(jdTextarea, {
      clipboardData: { files: [], items: [], getData: () => 'Remote-friendly team.' },
    });
    expect(proseEvent).toBe(true);
    const zip = new File(['zip'], 'bundle.zip', { type: 'application/zip' });
    fireEvent.drop(aside, { dataTransfer: { files: [zip], getData: () => '' } });
    expect(onImportError).toHaveBeenCalledWith(
      expect.stringMatching(/Unsupported file 'bundle.zip'/),
    );

    // Desktop app: pasted file-manager paths are read natively (PDFs too).
    const invoke = vi.fn(async (cmd: string) => {
      if (cmd === 'read_clipboard_file_paths') {
        return [];
      }
      if (cmd === 'read_clipboard_image') {
        return new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
      }
      return new TextEncoder().encode('%PDF-1.4').buffer;
    });
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };
    try {
      fireEvent.paste(jdTextarea, {
        clipboardData: {
          files: [],
          items: [],
          getData: (type: string) =>
            type === 'text/uri-list' ? 'file:///home/pedro/Job%20Offer.pdf' : '',
        },
      });
      expect(chips).toHaveTextContent('Job Offer.pdfAttaching…');
      await waitFor(() => expect(chips).toHaveTextContent('Job Offer.pdfPDF • 8 B'));
      expect(invoke).toHaveBeenCalledWith('read_local_attachment', {
        path: '/home/pedro/Job Offer.pdf',
      });

      // A screenshot pasted on Linux arrives empty: read it from the system clipboard.
      const opaque = fireEvent.paste(jdTextarea, {
        clipboardData: { files: [], items: [], getData: () => '' },
      });
      expect(opaque).toBe(false);
      expect(await within(chips).findByRole('img', { name: /^pasted-image-/ })).toBeInTheDocument();
    } finally {
      delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }

    // Non-image paths cannot be attached by the browser fallback.
    const unhandled = fireEvent.paste(jdTextarea, {
      clipboardData: { files: [], items: [], getData: () => '/tmp/notes.md' },
    });
    expect(unhandled).toBe(true);

    // Baseline mode: toggle language off/on, master_cv label; drops are refused.
    rerender(
      <SidebarHarness
        form={makeForm({
          workflowMode: 'baseline',
          baselineStrategy: 'master_cv',
          baselineLanguages: ['en'],
        })}
        {...props}
      />,
    );
    expect(screen.getByRole('button', { name: /Generate Master CV \(EN\)/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    fireEvent.click(screen.getByRole('button', { name: 'FR' }));
    expect(onChange).toHaveBeenCalledWith({ baselineLanguages: ['en', 'fr'] });
    fireEvent.dragEnter(aside, { dataTransfer: { types: ['Files'] } });
    expect(screen.getByTestId('file-drop-overlay')).toHaveTextContent(/Switch to Job Application/);
    fireEvent.drop(aside, { dataTransfer: { files: [], getData: () => '' } });

    // While something runs, nothing can be generated; the workspace has the Stop button.
    rerender(
      <SidebarHarness
        form={makeForm({ includeResume: false, includeCoverLetter: true })}
        {...props}
        isBusy={true}
      />,
    );
    fireEvent.dragEnter(aside, { dataTransfer: { types: ['Files'] } });
    expect(screen.getByTestId('file-drop-overlay')).toHaveTextContent(/Wait for the current generation/);
    fireEvent.drop(aside, { dataTransfer: { files: [], getData: () => '' } });
    expect(screen.getByRole('button', { name: 'Working…' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /stop/i })).toBeNull();
  });

  it('waits for the last resume before JobConfigSidebar makes a new one', () => {
    const props = { isBusy: false, onChange: vi.fn(), onRunFullPipeline: vi.fn() };
    const loading = { status: 'loading', resume: null } as const;
    const { rerender } = render(
      <SidebarHarness {...props} form={makeForm({ workflowMode: 'baseline' })} earlierResume={loading} />,
    );
    const generate = () => screen.getByRole('button', { name: /^Generate/ });
    expect(generate()).toBeDisabled();

    rerender(<SidebarHarness {...props} form={makeForm({ workflowMode: 'baseline' })} />);
    expect(generate()).toBeEnabled();

    // A Master CV holds every entry: there is nothing to wait for, or to choose.
    const master = makeForm({ workflowMode: 'baseline', baselineStrategy: 'master_cv' });
    rerender(<SidebarHarness {...props} form={master} earlierResume={loading} />);
    expect(generate()).toBeEnabled();
    expect(screen.queryByText(/last resume saved/)).not.toBeInTheDocument();
  });

  it('lets JobConfigSidebar generate from attachments alone and waits while they attach', async () => {
    const onRun = vi.fn();
    const props = {
      isBusy: false,
      onChange: vi.fn(),
      onRunFullPipeline: onRun,
    };
    const { rerender } = render(
      <SidebarHarness form={makeForm({ jobDescription: '' })} {...props} />,
      { wrapper: StudioDropLayer },
    );
    const aside = screen.getByText('Workflow').closest('section')!;
    const generate = screen.getByRole('button', { name: 'Generate Resume' });
    expect(generate).toBeDisabled();
    expect(screen.getByTestId('missing-fields-hint')).toHaveTextContent(
      'Fill in the required fields: Job Description & Context.',
    );
    // Ctrl+Enter does nothing while Generate is unavailable.
    fireEvent.keyDown(screen.getByLabelText(/Job Description & Context/i), {
      key: 'Enter',
      ctrlKey: true,
    });
    expect(onRun).not.toHaveBeenCalled();

    // An attached PDF stands in for the job description.
    fireEvent.drop(aside, {
      dataTransfer: {
        files: [new File(['%PDF-1.4'], 'brochure.pdf', { type: 'application/pdf' })],
        getData: () => '',
      },
    });
    expect(generate).toBeEnabled();
    expect(screen.queryByTestId('missing-fields-hint')).not.toBeInTheDocument();
    fireEvent.click(generate);
    expect(onRun).toHaveBeenCalledTimes(1);

    // Screenshots may still fill an empty Job Title, so Generate stays available.
    rerender(<SidebarHarness form={makeForm({ jobDescription: '', role: '' })} {...props} />);
    expect(generate).toBeDisabled();
    fireEvent.drop(aside, {
      dataTransfer: {
        files: [new File(['img'], 'posting.png', { type: 'image/png' })],
        getData: () => '',
      },
    });
    expect(generate).toBeEnabled();
    expect(screen.getByTestId('missing-fields-hint')).toHaveTextContent(
      'Job Title will be read from the attached screenshots when you generate, if they show it.',
    );

    // While the app reads attachments for a run, Generate waits.
    rerender(<SidebarHarness form={makeForm()} {...props} isProcessingAttachments />);
    expect(generate).toBeDisabled();
    expect(screen.getByTestId('imports-pending-hint')).toHaveTextContent('Reading attachments…');
    rerender(<SidebarHarness form={makeForm()} {...props} />);

    // Desktop paths are read in the background; failures offer Retry.
    let readCount = 0;
    let finishRead: () => void = () => undefined;
    const invoke = vi.fn(
      () =>
        new Promise<ArrayBuffer>((resolve, reject) => {
          readCount += 1;
          if (readCount === 1) {
            reject('Permission denied');
            return;
          }
          finishRead = () => resolve(new TextEncoder().encode('# Notes').buffer);
        }),
    );
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };
    try {
      fireEvent.drop(aside, {
        dataTransfer: {
          types: ['text/uri-list'],
          files: [],
          getData: (type: string) => (type === 'text/uri-list' ? 'file:///home/pedro/notes.md' : ''),
        },
      });
      expect(await screen.findByTitle("notes.md — Could not read 'notes.md': Permission denied")).toBeInTheDocument();
      expect(generate).toBeEnabled();

      fireEvent.click(screen.getByRole('button', { name: 'Retry notes.md' }));
      expect(screen.getByTitle('notes.md — Attaching…')).toBeInTheDocument();
      expect(generate).toBeDisabled();
      expect(screen.getByTestId('imports-pending-hint')).toHaveTextContent(
        'Waiting for attachments to finish attaching…',
      );
      await act(async () => {
        finishRead();
      });
      expect(screen.getByTitle('notes.md — MD • 7 B')).toBeInTheDocument();
      expect(generate).toBeEnabled();
      expect(screen.queryByTestId('imports-pending-hint')).not.toBeInTheDocument();
    } finally {
      delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });
});
