import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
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

function StudioDropLayer({ children }: { children: ReactNode }) {
  return <FileDropLayer activeTarget="studio">{children}</FileDropLayer>;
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
    expect(screen.getByText('SECONDARY ENTRY')).toBeInTheDocument();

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

    // Link click inside Tauri invokes open_external_url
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
    expect(screen.getByText(/FastAPI backend unreachable/i)).toBeInTheDocument();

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

    // Re-run Live Checks button + click outside closes popover
    fireEvent.click(screen.getByRole('button', { name: /Re-run Live Checks/i }));
    expect(onRefreshHealth).toHaveBeenCalledTimes(1);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByTestId('system-diagnostics-popover')).not.toBeInTheDocument();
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
  });

  it('covers StrategyBanner multi-item batch pills, error/queued states, and cover letter register', () => {
    const onSelect = vi.fn();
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

    const { container } = render(
      <StrategyBanner
        resolution={res}
        documentType="cover_letter"
        activeLabel="Cover Letter"
        isRunning={true}
        activeKey="en"
        onSelectProcessItem={onSelect}
        processItems={[
          {
            key: 'en',
            label: 'EN',
            documentType: 'cover_letter',
            status: 'ready',
            resolution: res,
            pageCount: 1,
            pageOverflow: false,
          },
          {
            key: 'fr',
            label: 'FR',
            documentType: 'resume',
            status: 'error',
            resolution: { ...res, cultural_standard: 'continental' },
            pageCount: 2,
            pageOverflow: true,
          },
          {
            key: 'pt',
            label: 'PT',
            documentType: 'resume',
            status: 'queued',
            resolution: null,
            pageCount: null,
            pageOverflow: false,
          },
        ]}
      />,
    );
    expect(container).not.toBeEmptyDOMElement();
    expect(screen.getByText(/Anglo-Saxon Register/i)).toBeInTheDocument();
    expect(screen.getByText('example.com')).toBeInTheDocument();
    expect(screen.getByText('Source')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('process-pill-fr'));
    expect(onSelect).toHaveBeenCalledWith('fr');
  });

  it('covers ClarificationDialog multiline textarea, submit, skip, and Escape cancel', () => {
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
        ]}
      />,
    );

    fireEvent.change(screen.getByLabelText('Connection'), {
      target: { value: 'Met recruiter at booth' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Apply & Generate/i }));
    expect(onConfirm).toHaveBeenCalledWith(
      '[Candidate Clarifications]\n- Connection: Met recruiter at booth',
    );
    fireEvent.click(screen.getByRole('button', { name: /Skip & Generate/i }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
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
  });

  it('covers JobConfigSidebar drag-drop, paste images/paths, text file upload, baseline languages, and clear', async () => {
    const onChange = vi.fn();
    const onImportImages = vi.fn(async () => true);
    const onImportPdf = vi.fn(async () => true);
    const onImportPaths = vi.fn(async () => true);
    const onAppendContext = vi.fn();
    const onImportError = vi.fn();
    const onRun = vi.fn();
    const onCancel = vi.fn();

    const { rerender } = render(
      <JobConfigSidebar
        form={makeForm()}
        isBusy={false}
        isImportingImages={false}
        onChange={onChange}
        onImportImages={onImportImages}
        onImportPdfFile={onImportPdf}
        onImportLocalImagePaths={onImportPaths}
        onAppendContext={onAppendContext}
        onImportError={onImportError}
        onRunFullPipeline={onRun}
        onCancel={onCancel}
      />,
      { wrapper: StudioDropLayer },
    );

    const aside = screen.getByText('Workflow').closest('aside')!;
    const jdTextarea = screen.getByLabelText(/Job Description & Context/i);

    // Clear JD button
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenCalledWith({ jobDescription: '' });

    // Paste image via clipboard.items
    const pastedImg = new File(['png'], 'clip.png', { type: 'image/png' });
    fireEvent.paste(jdTextarea, {
      clipboardData: {
        files: [],
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => pastedImg }],
        getData: () => '',
      },
    });
    await waitFor(() =>
      expect(onImportImages).toHaveBeenCalledWith([pastedImg], expect.any(Function)),
    );

    // Paste local file path via text/plain
    fireEvent.paste(jdTextarea, {
      clipboardData: {
        files: [],
        items: [],
        getData: (type: string) => (type === 'text/plain' ? '/tmp/offer.png' : ''),
      },
    });
    await waitFor(() =>
      expect(onImportPaths).toHaveBeenCalledWith(['/tmp/offer.png'], expect.any(Function)),
    );

    // Dragging files anywhere shows the window overlay -> drop mixed text + pdf + image files
    fireEvent.dragEnter(aside, { dataTransfer: { types: ['Files'] } });
    const dragOver = { types: ['Files'], dropEffect: 'move' };
    fireEvent.dragOver(aside, { dataTransfer: dragOver });
    expect(dragOver.dropEffect).toBe('copy');
    expect(screen.getByTestId('file-drop-overlay')).toHaveTextContent(
      /Drop files here.*added to the job context/,
    );

    const txtFile = new File(['Extra role notes'], 'notes.txt', { type: 'text/plain' });
    Object.defineProperty(txtFile, 'text', { value: async () => 'Extra role notes' });
    const pdfFile = new File(['%PDF-1.4'], 'spec.pdf', { type: 'application/pdf' });
    const imgFile = new File(['img'], 'shot.jpg', { type: 'image/jpeg' });
    fireEvent.drop(aside, {
      dataTransfer: {
        files: [txtFile, pdfFile, imgFile],
        getData: () => '',
      },
    });
    await waitFor(() =>
      expect(onImportImages).toHaveBeenCalledWith([imgFile], expect.any(Function)),
    );
    expect(onImportPdf).toHaveBeenCalledWith(pdfFile);
    expect(onAppendContext).toHaveBeenCalledWith('Extra role notes');

    // Drop local path string (no files) & dragLeave
    expect(screen.queryByTestId('file-drop-overlay')).not.toBeInTheDocument();
    fireEvent.dragEnter(aside, { dataTransfer: { types: ['text/uri-list'] } });
    fireEvent.dragLeave(aside, { dataTransfer: { types: ['text/uri-list'] } });
    expect(screen.queryByTestId('file-drop-overlay')).not.toBeInTheDocument();
    fireEvent.drop(aside, {
      dataTransfer: {
        types: ['text/uri-list'],
        files: [],
        getData: (type: string) =>
          type === 'text/uri-list' ? 'file:///tmp/screen.webp' : '',
      },
    });
    await waitFor(() =>
      expect(onImportPaths).toHaveBeenCalledWith(['/tmp/screen.webp'], expect.any(Function)),
    );

    // Prose pastes stay text; unsupported drops are reported.
    const proseEvent = fireEvent.paste(jdTextarea, {
      clipboardData: { files: [], items: [], getData: () => 'Remote-friendly team.' },
    });
    expect(proseEvent).toBe(true);
    const zip = new File(['zip'], 'bundle.zip', { type: 'application/zip' });
    fireEvent.drop(aside, { dataTransfer: { files: [zip], getData: () => '' } });
    await waitFor(() =>
      expect(onImportError).toHaveBeenCalledWith(
        expect.stringMatching(/Unsupported file 'bundle.zip'/),
      ),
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
      await waitFor(() =>
        expect(onImportPdf).toHaveBeenCalledWith(
          expect.objectContaining({ name: 'Job Offer.pdf', type: 'application/pdf' }),
        ),
      );
      expect(invoke).toHaveBeenCalledWith('read_local_attachment', {
        path: '/home/pedro/Job Offer.pdf',
      });

      // A screenshot pasted on Linux arrives empty: read it from the system clipboard.
      const opaque = fireEvent.paste(jdTextarea, {
        clipboardData: { files: [], items: [], getData: () => '' },
      });
      expect(opaque).toBe(false);
      await waitFor(() =>
        expect(onImportImages).toHaveBeenCalledWith(
          [expect.objectContaining({ type: 'image/png', name: expect.stringMatching(/^pasted-image-/) })],
          expect.any(Function),
        ),
      );
    } finally {
      delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }

    // Non-image paths cannot be imported by the browser fallback.
    const unhandled = fireEvent.paste(jdTextarea, {
      clipboardData: { files: [], items: [], getData: () => '/tmp/notes.md' },
    });
    expect(unhandled).toBe(true);

    // Baseline mode: toggle language off/on, master_cv label, and busy Stop Active Run button
    rerender(
      <JobConfigSidebar
        form={makeForm({
          workflowMode: 'baseline',
          baselineStrategy: 'master_cv',
          baselineLanguages: ['en'],
        })}
        isBusy={false}
        isImportingImages={false}
        onChange={onChange}
        onImportImages={onImportImages}
        onImportPdfFile={onImportPdf}
        onImportLocalImagePaths={onImportPaths}
        onAppendContext={onAppendContext}
        onRunFullPipeline={onRun}
        onCancel={onCancel}
      />,
    );
    expect(screen.getByRole('button', { name: /Generate Master CV \(EN\)/i })).toBeInTheDocument();
    // Clicking last remaining language is a no-op; clicking FR adds it
    fireEvent.click(screen.getByRole('button', { name: 'EN' }));
    fireEvent.click(screen.getByRole('button', { name: 'FR' }));
    expect(onChange).toHaveBeenCalledWith({ baselineLanguages: ['en', 'fr'] });

    // Busy state renders Stop Active Run
    rerender(
      <JobConfigSidebar
        form={makeForm({ includeResume: false, includeCoverLetter: true })}
        isBusy={true}
        isImportingImages={false}
        onChange={onChange}
        onImportImages={onImportImages}
        onImportPdfFile={onImportPdf}
        onImportLocalImagePaths={onImportPaths}
        onAppendContext={onAppendContext}
        onRunFullPipeline={onRun}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Stop Active Run/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('shows JobConfigSidebar imports as a queue of chips and waits for them before generating', async () => {
    let finishScreenshot: (ok: boolean) => void = () => undefined;
    const onImportImages = vi.fn(
      () =>
        new Promise<boolean>((resolve) => {
          finishScreenshot = resolve;
        }),
    );
    const onImportPdf = vi.fn(async () => false);
    const onChange = vi.fn();
    const onRun = vi.fn();

    render(
      <JobConfigSidebar
        form={makeForm()}
        isBusy={false}
        isImportingImages={false}
        onChange={onChange}
        onImportImages={onImportImages}
        onImportPdfFile={onImportPdf}
        onImportLocalImagePaths={vi.fn(async () => true)}
        onAppendContext={vi.fn()}
        onRunFullPipeline={onRun}
        onCancel={vi.fn()}
      />,
      { wrapper: StudioDropLayer },
    );
    const aside = screen.getByText('Workflow').closest('aside')!;
    const generate = screen.getByRole('button', { name: 'Generate Resume' });
    expect(generate).toBeEnabled();

    fireEvent.drop(aside, {
      dataTransfer: {
        files: [new File(['img'], 'posting.png', { type: 'image/png' })],
        getData: () => '',
      },
    });
    const queue = await screen.findByRole('list', { name: 'Imported files' });
    expect(queue).toHaveTextContent('Extracting…');
    expect(generate).toBeDisabled();
    expect(screen.getByTestId('imports-pending-hint')).toHaveTextContent(
      /Waiting for imported files/,
    );
    expect(screen.getByTestId('jd-import-spinner')).toBeInTheDocument();
    // The running batch cannot be removed, but typing and attaching stay open.
    expect(screen.queryByRole('button', { name: 'Remove posting.png' })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Job Description & Context/i)).toBeEnabled();
    const importButton = screen.getByRole('button', { name: /Import file \/ image/ });
    expect(importButton).toBeEnabled();
    expect(importButton).toHaveAttribute('title', 'Files you add now join the import queue');

    fireEvent.drop(aside, {
      dataTransfer: {
        files: [new File(['%PDF-1.4'], 'brochure.pdf', { type: 'application/pdf' })],
        getData: () => '',
      },
    });
    expect(await screen.findByText('Queued')).toBeInTheDocument();
    expect(onImportPdf).not.toHaveBeenCalled();

    await act(async () => {
      finishScreenshot(true);
    });
    await waitFor(() => expect(generate).toBeEnabled());
    expect(screen.getByTitle('posting.png — Added to context')).toBeInTheDocument();
    expect(screen.getByTitle('brochure.pdf — Failed')).toBeInTheDocument();
    expect(screen.queryByTestId('imports-pending-hint')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss brochure.pdf' }));
    expect(screen.queryByTitle('brochure.pdf — Failed')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenCalledWith({ jobDescription: '' });
    expect(screen.queryByRole('list', { name: 'Imported files' })).not.toBeInTheDocument();
  });
});
