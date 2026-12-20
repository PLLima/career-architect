import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { StudioApiClient } from './api/client';
import type { BlueprintResponse, HealthResponse, StreamEvent } from './api/types';
import { chooseOption, selectedValue } from './test/selectMenu';

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: vi.fn(() => ({
    destroy: vi.fn(async () => undefined),
    promise: Promise.resolve({
      numPages: 1,
      getPage: vi.fn(async () => ({
        getViewport: () => ({ width: 595, height: 842 }),
        render: () => ({ promise: Promise.resolve() }),
      })),
    }),
  })),
}));

function createMockApi(overrides?: Partial<HealthResponse>): StudioApiClient {
  const api = new StudioApiClient('http://127.0.0.1:8000');
  const health: HealthResponse = {
    status: 'ok',
    probed: true,
    active_provider: 'gemini',
    gemini_configured: true,
    gemini_model: 'gemini-4-hydrogen',
    ollama_model: 'qwen3.5:4b',
    ollama_num_threads: 4,
    tesseract_available: true,
    reasoner_model: 'gemini-4-hydrogen',
    coder_model: 'gemini-4-hydrogen',
    reasoner_think: true,
    coder_think: false,
    ollama_num_ctx: 4096,
    pdflatex_available: true,
    cloudinary_configured: true,
    github_deploy_configured: true,
    components: [
      { id: 'mongodb', name: 'MongoDB', status: 'ok', detail: 'Connected.', required: true },
      { id: 'gemini', name: 'Gemini API', status: 'ok', detail: 'Verified.', required: false },
      { id: 'ollama', name: 'Local Ollama', status: 'ok', detail: 'Running.', required: false },
      { id: 'pdflatex', name: 'pdflatex', status: 'ok', detail: 'Found.', required: true },
      { id: 'tesseract', name: 'Tesseract OCR', status: 'ok', detail: 'Found.', required: false },
      { id: 'cloudinary', name: 'Cloudinary', status: 'ok', detail: 'Connected.', required: false },
      { id: 'github_deploy', name: 'pllima.com Auto-Deploy', status: 'ok', detail: 'Verified.', required: false },
    ],
    ...overrides,
  };
  vi.spyOn(api, 'fetchHealth').mockResolvedValue(health);
  vi.spyOn(api, 'checkClarifications').mockResolvedValue({ questions: [] });
  vi.spyOn(api, 'fetchProfile').mockResolvedValue({
    profile: {
      _id: 'prof-1',
      name: 'Ada Lovelace',
      contact: {
        email: 'ada@example.com',
        phone: '+33 6 00 00 00 00',
        website: 'https://ada.dev',
        linkedin: 'https://linkedin.com/in/ada',
        github: 'https://github.com/ada',
      },
      location: { en: 'Paris Area, France' },
      metadata: { profilePicturePath: 'ProfilePhoto.jpg', defaultLanguage: 'en' },
      i18n_strings: {
        tagline: { en: 'Systems & ML Engineer' },
        about: { en: 'Building reliable software.' },
      },
      focusAreas: [],
      skills: [],
      languages: [],
      experiences: [],
      education: [],
      projects: [],
      volunteering: [],
      achievements: [],
      interests: [],
    },
    counts: {
      focusAreas: 4,
      skills: 51,
      languages: 3,
      experiences: 7,
      education: 6,
      projects: 15,
      volunteering: 2,
      achievements: 7,
      interests: 3,
      resumes: 8,
      coverLetters: 4,
    },
  });
  return api;
}

/**
 * Pipeline stream that drafts the given Stage 1 blueprints and then fails in
 * Stage 2, leaving the blueprints to review and convert with "Generate LaTeX".
 */
function streamBlueprintsThenFail(api: StudioApiClient, ...blueprints: BlueprintResponse[]) {
  return vi.spyOn(api, 'streamPipeline').mockImplementation(async (_payload, onEvent) => {
    for (const data of blueprints) {
      onEvent({ event: 'blueprint', data });
    }
    onEvent({ event: 'error', data: { message: 'Stage 2 writer timed out.' } });
  });
}

function stubPdfFetch() {
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>().mockResolvedValue(
      new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
        status: 200,
        headers: { 'Content-Type': 'application/pdf' },
      }),
    ),
  );
}

describe('App Studio Workspace', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('blocks Generate and Stage 1 buttons until required fields are filled, then streams and fixes overflow', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    stubPdfFetch();

    const streamSpy = vi
      .spyOn(api, 'streamPipeline')
      .mockImplementation(async (_payload, onEvent) => {
        const sequence: StreamEvent[] = [
          {
            event: 'strategy',
            data: {
              strategy: 'targeted_resume',
              cultural_standard: 'anglo_saxon',
              resolved_language: 'en',
              company_type: 'multinational',
              origin_country: 'US',
              rationale: 'Stripe follows the Anglo-Saxon standard.',
              company_summary: 'Stripe builds programmable financial infrastructure.',
              engineering_focus: 'Low-latency global payment APIs.',
              sources: ['https://en.wikipedia.org/wiki/Stripe,_Inc.'],
              corpus_precedent: 'Cross-checked with 1 past doc(s) for Stripe.',
            },
          },
          {
            event: 'blueprint',
            data: {
              professional_id: 'prof-1',
              blueprint: '[TARGET MATCH] Embedded Linux Project',
              resolved_role: 'Embedded Linux Engineer',
              job_description_used: 'Embedded Linux JD',
              language: 'en',
              strategy: 'targeted_resume',
              document_type: 'resume',
            },
          },
          {
            event: 'compiled',
            data: {
              document_type: 'resume',
              artifact_id: 'art-overflow',
              success: true,
              pdf_path: 'output/resumes/en/doc.pdf',
              tex_path: 'output/resumes/en/doc.tex',
              sanitized_latex:
                '\\documentclass{article}\\begin{document}Page1\\newpage Page2\\end{document}',
              log_output: 'Compiled 2 pages',
              diagnostics: [],
              page_count: 2,
              page_overflow: true,
            },
          },
          { event: 'done', data: { success: true, document_types: ['resume'] } },
        ];
        for (const evt of sequence) {
          onEvent(evt);
        }
      });

    vi.spyOn(api, 'fixLatex').mockResolvedValue({
      latex_code:
        '\\documentclass{article}\\begin{document}Tight 1 page\\end{document}',
      compile_result: {
        artifact_id: 'art-fixed',
        success: true,
        pdf_path: 'output/resumes/en/fixed.pdf',
        tex_path: 'output/resumes/en/fixed.tex',
        sanitized_latex:
          '\\documentclass{article}\\begin{document}Tight 1 page\\end{document}',
        log_output: 'Compiled 1 page',
        diagnostics: [],
        page_count: 1,
        page_overflow: false,
      },
    });

    vi.spyOn(api, 'saveDocument').mockResolvedValue({
      record_id: 'res-99',
      pdf_url:
        'https://res.cloudinary.com/demo/raw/upload/portfolio/resumes/en/fixed.pdf',
      uploaded_to_cloudinary: true,
      portfolio_deploy_triggered: true,
    });

    render(<App api={api} initialView="studio" />);

    await waitFor(() => {
      expect(
        screen.getByText(/Career Document Studio • Cloud Mode/i),
      ).toBeInTheDocument();
    });
    expect(screen.getByTestId('studio-brand-icon')).toBeInTheDocument();
    expect(screen.getByTestId('app-version-badge')).toHaveTextContent(/^v1\.1\.0$/);
    // Empty Reasoner blueprint card stays hidden until actual output exists
    expect(screen.getByTestId('blueprint-empty-state')).toBeInTheDocument();
    expect(
      screen.queryByText(/Stage 1 Tagged Blueprint/i),
    ).not.toBeInTheDocument();
    // Header stays quiet when all probed components are healthy
    expect(screen.queryByTestId('system-diagnostics-trigger')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Recheck backend diagnostics/i }),
    ).not.toBeInTheDocument();

    const generateBtn = screen.getByRole('button', { name: /^Generate Resume$/i });
    expect(generateBtn).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Stage 1 Only/i })).not.toBeInTheDocument();
    expect(screen.getByTestId('missing-fields-hint')).toHaveTextContent(
      /Job Title, Company, Country, Job Description & Context/i,
    );

    await user.type(screen.getByLabelText(/Job Title/i), 'Embedded Linux Engineer');
    await user.type(screen.getByLabelText(/Company/i), 'Stripe');
    await user.type(screen.getByLabelText(/Country/i), 'France');
    expect(generateBtn).toBeDisabled();

    await user.type(
      screen.getByLabelText(/Job Description & Context/i),
      'Seeking embedded Linux systems engineer.',
    );
    expect(generateBtn).toBeEnabled();

    await user.click(generateBtn);

    expect(streamSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        document_mode: 'resume',
        language: 'auto',
        strategy: 'targeted_resume',
        company: 'Stripe',
        country: 'France',
      }),
      expect.any(Function),
      expect.any(AbortSignal),
    );

    await waitFor(() => {
      expect(screen.getByTestId('strategy-resolution-banner')).toBeInTheDocument();
    });
    const banner = screen.getByTestId('strategy-resolution-banner');
    expect(banner).toHaveTextContent(/Anglo-Saxon \(No Photo\)/i);
    expect(banner).toHaveTextContent(/Multinational • US/i);
    expect(banner).toHaveTextContent(/Low-latency global payment APIs/i);

    await user.click(
      screen.getByRole('button', { name: /Fix with AI & Recompile/i }),
    );
    await waitFor(() => {
      expect(screen.getByTestId('page-count-badge')).toHaveTextContent(
        /1 page \/ 1 max/i,
      );
    });

    await user.click(screen.getByRole('button', { name: /Save & Publish/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Resume saved to MongoDB \(res-99\)/i),
      ).toBeInTheDocument();
    });
  });

  it('hides Cover Letter in Networking Handout mode, keeps context optional, and restores Targeted Resume + Cover Letter when toggled off', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    stubPdfFetch();

    const streamSpy = vi
      .spyOn(api, 'streamPipeline')
      .mockImplementation(async (_payload, onEvent) => {
        const sequence: StreamEvent[] = [
          {
            event: 'strategy',
            data: {
              strategy: 'targeted_resume',
              cultural_standard: 'continental',
              resolved_language: 'fr',
              company_type: 'multinational',
              origin_country: 'France',
              rationale: 'French industrial group uses Continental standard.',
              company_summary: 'Thales is a French multinational defense and aerospace company.',
              engineering_focus: '',
              sources: ['https://en.wikipedia.org/wiki/Thales_Group'],
              corpus_precedent: '',
            },
          },
          {
            event: 'blueprint',
            data: {
              professional_id: 'prof-1',
              blueprint: '[TARGET MATCH] Real-Time Embedded RTOS',
              resolved_role: 'Embedded Engineer',
              job_description_used: 'Thales JD',
              language: 'fr',
              strategy: 'targeted_resume',
              document_type: 'resume',
            },
          },
          {
            event: 'compiled',
            data: {
              document_type: 'resume',
              artifact_id: 'art-resume',
              success: true,
              pdf_path: 'output/resumes/fr/thales.pdf',
              tex_path: 'output/resumes/fr/thales.tex',
              sanitized_latex:
                '\\documentclass{article}\\begin{document}Resume Content\\end{document}',
              log_output: 'OK',
              diagnostics: [],
              page_count: 1,
              page_overflow: false,
            },
          },
          {
            event: 'blueprint',
            data: {
              professional_id: 'prof-1',
              blueprint: 'Cover letter narrative aligned with Thales RTOS role',
              resolved_role: 'Embedded Engineer',
              job_description_used: 'Thales JD',
              language: 'fr',
              strategy: 'targeted_resume',
              document_type: 'cover_letter',
            },
          },
          {
            event: 'compiled',
            data: {
              document_type: 'cover_letter',
              artifact_id: 'art-cl',
              success: true,
              pdf_path: 'output/cover-letters/fr/thales.pdf',
              tex_path: 'output/cover-letters/fr/thales.tex',
              sanitized_latex:
                '\\documentclass{article}\\begin{document}Cover Letter Content\\end{document}',
              log_output: 'OK',
              diagnostics: [],
              page_count: 1,
              page_overflow: false,
            },
          },
          {
            event: 'done',
            data: {
              success: true,
              document_types: ['resume', 'cover_letter'],
            },
          },
        ];
        for (const evt of sequence) {
          onEvent(evt);
        }
      });

    const saveSpy = vi
      .spyOn(api, 'saveDocument')
      .mockResolvedValueOnce({
        record_id: 'res-thales',
        pdf_url: 'https://res.cloudinary.com/demo/raw/upload/resume.pdf',
        uploaded_to_cloudinary: true,
        portfolio_deploy_triggered: false,
      })
      .mockResolvedValueOnce({
        record_id: 'cl-thales',
        pdf_url: 'https://res.cloudinary.com/demo/raw/upload/cl.pdf',
        uploaded_to_cloudinary: true,
        portfolio_deploy_triggered: false,
      });

    render(<App api={api} initialView="studio" />);

    // Even if Cover Letter is selected first, toggling Networking Handout ON clears & hides it
    await user.click(screen.getByRole('button', { name: /^Cover Letter$/i }));
    await user.click(
      screen.getByRole('button', { name: /Networking Handout \(In-Person\)/i }),
    );
    expect(
      screen.queryByRole('button', { name: /^Cover Letter$/i }),
    ).not.toBeInTheDocument();

    await user.type(
      screen.getByLabelText(/Target Role Focus/i),
      'Embedded Engineer',
    );
    await user.type(screen.getByLabelText(/^Company/i), 'Thales');
    await user.type(screen.getByLabelText(/Event Location \/ Country/i), 'France');

    // Networking handout is resume-only and enabled with optional context left empty
    expect(
      screen.getByRole('button', { name: /^Generate Networking Handout$/i }),
    ).toBeEnabled();

    // Toggling Networking Handout OFF restores Targeted Resume & Cover Letter buttons
    await user.click(
      screen.getByRole('button', { name: /Networking Handout \(In-Person\)/i }),
    );
    await user.click(screen.getByRole('button', { name: /^Cover Letter$/i }));
    const bothBtn = screen.getByRole('button', {
      name: /Generate Resume \+ Cover Letter/i,
    });
    expect(bothBtn).toBeDisabled();

    await user.type(
      screen.getByLabelText(/Job Description & Context/i),
      'Stage ingénieur systèmes embarqués temps réel.',
    );
    expect(bothBtn).toBeEnabled();
    await user.click(bothBtn);

    expect(streamSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        document_mode: 'both',
        language: 'auto',
        strategy: 'targeted_resume',
        company: 'Thales',
      }),
      expect.any(Function),
      expect.any(AbortSignal),
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Save Both$/i })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: /^Save Both$/i }));
    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('defaults Baseline CVs to all 3 languages (EN, FR, PT-BR), streams all 3 into tabs, and deploys once on Save All', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    stubPdfFetch();

    const streamSpy = vi
      .spyOn(api, 'streamPipeline')
      .mockImplementation(async (_payload, onEvent) => {
        const langs = ['en', 'fr', 'pt-br'] as const;
        for (const lang of langs) {
          onEvent({
            event: 'blueprint',
            data: {
              professional_id: 'prof-1',
              blueprint: `Blueprint ${lang}`,
              resolved_role: 'generalist-software-engineer',
              job_description_used: '',
              language: lang,
              strategy: 'generalist_online_resume',
              document_type: 'resume',
              strategy_resolution: {
                strategy: 'generalist_online_resume',
                cultural_standard: lang === 'en' ? 'anglo_saxon' : 'continental',
                resolved_language: lang,
                company_type: 'unknown',
                origin_country: '',
                rationale:
                  lang === 'en'
                    ? 'Generalist Online Resume defaults to Anglo-Saxon Standard for English.'
                    : 'Generalist Online Resume defaults to Continental Standard for French/Portuguese.',
                company_summary: '',
                engineering_focus: '',
                sources: [],
                corpus_precedent: '',
              },
            },
          });
          onEvent({
            event: 'compiled',
            data: {
              document_type: 'resume',
              language: lang,
              artifact_id: `art-${lang}`,
              success: true,
              pdf_path: `output/resumes/${lang}/gen.pdf`,
              tex_path: `output/resumes/${lang}/gen.tex`,
              sanitized_latex: `\\documentclass{article}\\begin{document}CV ${lang}\\end{document}`,
              log_output: 'OK',
              diagnostics: [],
              page_count: 1,
              page_overflow: false,
            },
          });
        }
        onEvent({
          event: 'done',
          data: {
            success: true,
            document_types: ['resume'],
            languages: ['en', 'fr', 'pt-br'],
          },
        });
      });

    const saveSpy = vi.spyOn(api, 'saveDocument').mockResolvedValue({
      record_id: 'gen-1',
      pdf_url: 'https://res.cloudinary.com/demo/raw/upload/gen.pdf',
      uploaded_to_cloudinary: true,
      portfolio_deploy_triggered: true,
    });

    render(<App api={api} initialView="studio" />);

    await user.click(screen.getByRole('button', { name: /Baseline CVs/i }));
    const select = screen.getByLabelText(/Baseline Document/i);
    expect(selectedValue(select)).toBe('generalist_online_resume');
    await user.click(select);
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Generalist Online Resume',
      'Master Reference CV',
    ]);
    await user.keyboard('{Escape}');
    expect(screen.queryByLabelText(/Job Title/i)).not.toBeInTheDocument();

    const enBtn = screen.getByRole('button', { name: /^EN$/i });
    const frBtn = screen.getByRole('button', { name: /^FR$/i });
    const ptBtn = screen.getByRole('button', { name: /^PT-BR$/i });
    expect(enBtn).toHaveAttribute('aria-pressed', 'true');
    expect(frBtn).toHaveAttribute('aria-pressed', 'true');
    expect(ptBtn).toHaveAttribute('aria-pressed', 'true');

    const generateAllBtn = screen.getByRole('button', {
      name: /Generate Generalist Resumes \(EN, FR, PT-BR\)/i,
    });
    expect(generateAllBtn).toBeEnabled();
    await user.click(generateAllBtn);

    expect(streamSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        strategy: 'generalist_online_resume',
        languages: ['en', 'fr', 'pt-br'],
      }),
      expect.any(Function),
      expect.any(AbortSignal),
    );

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /^EN/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /^FR/i })).toBeInTheDocument();
      expect(screen.getByRole('tab', { name: /^PT-BR/i })).toBeInTheDocument();
    });

    // After batch completes, EN is selected first with its own Anglo-Saxon standard
    // while the batch process strip summarizes all 3 completed languages.
    expect(screen.getByTestId('batch-process-summary')).toHaveTextContent(
      /Batch \(3\/3\):.*EN.*Anglo-Saxon.*FR.*Continental.*PT-BR.*Continental/i,
    );
    expect(screen.getByTestId('strategy-resolution-banner')).toHaveTextContent(
      /Viewing EN:.*Anglo-Saxon \(No Photo\)/i,
    );
    await user.click(screen.getByRole('tab', { name: /^PT-BR/i }));
    expect(screen.getByTestId('strategy-resolution-banner')).toHaveTextContent(
      /Viewing PT-BR:.*Continental \(Photo \+ Interests\)/i,
    );

    await user.click(screen.getByRole('button', { name: /^Save All \(3\)$/i }));
    await waitFor(() => {
      expect(saveSpy).toHaveBeenCalledTimes(3);
    });
    expect(saveSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        language: 'en',
        artifact_id: 'art-en',
        trigger_portfolio_deploy: false,
      }),
      expect.any(AbortSignal),
    );
    expect(saveSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        language: 'fr',
        artifact_id: 'art-fr',
        trigger_portfolio_deploy: false,
      }),
      expect.any(AbortSignal),
    );
    expect(saveSpy).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        language: 'pt-br',
        artifact_id: 'art-pt-br',
        trigger_portfolio_deploy: true,
      }),
      expect.any(AbortSignal),
    );
  });

  it('attaches dropped screenshots and pasted image paths, and reads them once when Generate is clicked', async () => {
    const api = createMockApi();
    const extractSpy = vi
      .spyOn(api, 'extractJdFromImages')
      .mockResolvedValueOnce({
        job_description: 'Build autonomous robotics software in C++ and ROS.',
        role: 'Robotics Software Intern',
        company: 'Exotec',
        country: 'France',
        content_type: 'job_posting',
      })
      .mockResolvedValueOnce({
        job_description: 'Skypod robots operate across 100+ warehouses worldwide.',
        role: '',
        company: 'Exotec',
        country: 'France',
        content_type: 'company_info',
      });
    const streamSpy = vi.spyOn(api, 'streamPipeline').mockResolvedValue(undefined);

    render(<App api={api} initialView="studio" />);

    // 1. Drop a PNG on the sidebar and paste a path copied in a file manager.
    const textarea = screen.getByLabelText(/Job Description & Context/i);
    const sidebar = textarea.closest('aside')!;
    const pngFile = new File(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      'job-print.png',
      { type: 'image/png' },
    );
    fireEvent.drop(sidebar, { dataTransfer: { files: [pngFile], getData: () => '' } });
    fireEvent.paste(textarea, {
      clipboardData: {
        files: [],
        items: [],
        getData: (type: string) =>
          type === 'text/plain' ? '/home/user/Pictures/exotec_about.png' : '',
      },
    });
    const chips = screen.getByRole('list', { name: 'Attachments' });
    expect(within(chips).getByRole('img', { name: 'job-print.png' })).toBeInTheDocument();
    expect(within(chips).getByRole('img', { name: 'exotec_about.png' })).toBeInTheDocument();
    expect(extractSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('missing-fields-hint')).toHaveTextContent(
      'Job Title, Company, Country will be read from the attached screenshots when you generate',
    );

    // 2. Generate reads both, fills the empty fields, and sends the text along.
    fireEvent.click(screen.getByRole('button', { name: 'Generate Resume' }));
    await waitFor(() => expect(streamSpy).toHaveBeenCalledTimes(1));
    expect(extractSpy).toHaveBeenNthCalledWith(1, {
      images: [expect.stringMatching(/^data:image\/png;base64,/)],
      provider: 'gemini',
    });
    expect(extractSpy).toHaveBeenNthCalledWith(2, {
      local_paths: ['/home/user/Pictures/exotec_about.png'],
      provider: 'gemini',
    });
    expect(screen.getByLabelText(/Job Title/i)).toHaveValue('Robotics Software Intern');
    expect(screen.getByLabelText(/Company/i)).toHaveValue('Exotec');
    const jobContext =
      'Build autonomous robotics software in C++ and ROS.\n\n[Company Info]\nSkypod robots operate across 100+ warehouses worldwide.';
    expect(streamSpy.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        role: 'Robotics Software Intern',
        company: 'Exotec',
        country: 'France',
        job_description: jobContext,
      }),
    );
    // Nothing is transcribed into the text box; the chips say they were used.
    expect(textarea).toHaveValue('');
    expect(screen.getByTitle('job-print.png — Added to context')).toBeInTheDocument();
    expect(screen.getByTitle('exotec_about.png — Added to context')).toBeInTheDocument();

    // 3. A second run reuses what was already read.
    const generate = screen.getByRole('button', { name: 'Generate Resume' });
    await waitFor(() => expect(generate).toBeEnabled());
    fireEvent.click(generate);
    await waitFor(() => expect(streamSpy).toHaveBeenCalledTimes(2));
    expect(extractSpy).toHaveBeenCalledTimes(2);
    expect(streamSpy.mock.calls[1][0].job_description).toBe(jobContext);
  });

  it('applies semantic cursor classes across interactive, locked, disabled, and zoom controls', async () => {
    const user = userEvent.setup();
    const api = createMockApi();

    render(<App api={api} initialView="studio" />);

    // Sole active output button locks cursor-default while toggleable Cover Letter uses cursor-pointer
    const resumeBtn = screen.getByRole('button', { name: /^Resume$/i });
    const coverLetterBtn = screen.getByRole('button', { name: /^Cover Letter$/i });
    expect(resumeBtn).toHaveClass('cursor-default');
    expect(coverLetterBtn).toHaveClass('cursor-pointer');

    await user.click(coverLetterBtn);
    expect(resumeBtn).toHaveClass('cursor-pointer');
    expect(coverLetterBtn).toHaveClass('cursor-pointer');

    // Empty workspace hides tabs and CodeMirror/PDF boxes until output exists
    expect(
      screen.queryByRole('button', { name: /2\. LaTeX & Preview/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/No compiled PDF yet/i)).not.toBeInTheDocument();

    // Field titles are copyable text and clicking them does not focus the input below
    const countryTitle = screen.getByText(/^Country$/i);
    const countryInput = screen.getByLabelText(/Country/i);
    expect(countryTitle).toHaveClass('cursor-text', 'select-text');
    await user.click(countryTitle);
    expect(countryInput).not.toHaveFocus();

    // Compact tiled-window pane switcher toggles cleanly between Configure and Workspace
    const configPaneTab = screen.getByRole('tab', { name: /^Configure$/i });
    const workspacePaneTab = screen.getByRole('tab', { name: /^Workspace$/i });
    expect(configPaneTab).toHaveAttribute('aria-selected', 'true');
    expect(workspacePaneTab).toHaveAttribute('aria-selected', 'false');
    await user.click(workspacePaneTab);
    expect(workspacePaneTab).toHaveAttribute('aria-selected', 'true');

    // Generate a resume so PDF preview zoom buttons appear and carry zoom cursors
    vi.spyOn(api, 'checkClarifications').mockResolvedValue({ questions: [] });
    vi.spyOn(api, 'streamPipeline').mockImplementation(async (_req, onEvent) => {
      onEvent({
        event: 'compiled',
        data: {
          artifact_id: 'art-zoom-1',
          success: true,
          pdf_path: 'output/z.pdf',
          tex_path: 'output/z.tex',
          sanitized_latex: '\\documentclass{article}\\begin{document}Z\\end{document}',
          log_output: '',
          diagnostics: [],
          page_count: 1,
          page_overflow: false,
          document_type: 'resume',
          language: 'en',
        },
      });
      onEvent({ event: 'done', data: { success: true, document_types: ['resume'] } });
    });
    await user.click(configPaneTab);
    await user.type(screen.getByLabelText(/Job Title/i), 'SWE');
    await user.type(screen.getByLabelText(/Company/i), 'Acme');
    await user.type(screen.getByLabelText(/Country/i), 'France');
    await user.type(screen.getByLabelText(/Job Description & Context/i), 'Build apps.');
    await user.click(screen.getByRole('button', { name: /^Generate Resume \+ Cover Letter$/i }));

    expect(await screen.findByRole('button', { name: /Zoom in PDF/i })).toHaveClass(
      'cursor-zoom-in',
      'disabled:cursor-not-allowed',
    );
    expect(screen.getByRole('button', { name: /Zoom out PDF/i })).toHaveClass(
      'cursor-zoom-out',
      'disabled:cursor-not-allowed',
    );
  });

  it('switches between Cloud and Local execution modes and disables Cloud when unconfigured', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    const streamSpy = vi
      .spyOn(api, 'streamPipeline')
      .mockResolvedValue(undefined);

    const { unmount } = render(<App api={api} initialView="studio" />);

    await waitFor(() => {
      expect(
        screen.getByText(/Career Document Studio • Cloud Mode/i),
      ).toBeInTheDocument();
    });

    const cloudBtn = screen.getByRole('button', { name: /^Cloud$/i });
    const localBtn = screen.getByRole('button', { name: /^Local$/i });
    expect(cloudBtn).toHaveAttribute('aria-pressed', 'true');
    expect(localBtn).toHaveAttribute('aria-pressed', 'false');

    // Switch to Local and confirm generic subtitle + request payload update
    await user.click(localBtn);
    expect(localBtn).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByText(/Career Document Studio • Local Mode/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Baseline CVs/i }));
    await user.click(
      screen.getByRole('button', {
        name: /Generate Generalist Resumes \(EN, FR, PT-BR\)/i,
      }),
    );
    expect(streamSpy).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'ollama' }),
      expect.any(Function),
      expect.any(AbortSignal),
    );
    unmount();

    // When GEMINI_API_KEY is absent, Cloud toggle is disabled and app falls back to Local
    const localOnlyApi = createMockApi({
      active_provider: 'ollama',
      gemini_configured: false,
      reasoner_model: 'qwen3.5:4b',
      coder_model: 'qwen3.5:4b',
    });
    render(<App api={localOnlyApi} initialView="studio" />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Cloud$/i })).toBeDisabled();
    });
    expect(screen.getByRole('button', { name: /^Local$/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('surfaces diagnostic panel only when a backend component fails and locks workspace tabs while running', async () => {
    const user = userEvent.setup();
    const api = createMockApi({
      components: [
        {
          id: 'mongodb',
          name: 'MongoDB',
          status: 'error',
          detail: 'MongoDB ping failed (ServerSelectionTimeoutError).',
          required: true,
        },
        { id: 'gemini', name: 'Gemini API', status: 'ok', detail: 'Verified.', required: false },
        { id: 'pdflatex', name: 'pdflatex', status: 'ok', detail: 'Found.', required: true },
      ],
    });

    let resolveStream!: () => void;
    vi.spyOn(api, 'streamPipeline').mockImplementation(
      (_payload, onEvent) =>
        new Promise<void>((resolve) => {
          onEvent({
            event: 'status',
            data: {
              stage: 'reasoner',
              document_type: 'resume',
              language: 'en',
              message: 'Running Reasoner for Resume (EN)...',
            },
          });
          resolveStream = resolve;
        }),
    );

    render(<App api={api} initialView="studio" />);

    // Diagnostic trigger appears because MongoDB failed live probe
    const diagBtn = await screen.findByTestId('system-diagnostics-trigger');
    expect(diagBtn).toHaveTextContent(/1 issue: MongoDB/i);
    await user.click(diagBtn);
    const popover = screen.getByTestId('system-diagnostics-popover');
    expect(popover).toHaveTextContent(/ServerSelectionTimeoutError/i);

    // Start a multi-language run and verify workspace tabs are hidden while in-flight
    await user.click(screen.getByRole('button', { name: /Baseline CVs/i }));
    await user.click(
      screen.getByRole('button', {
        name: /Generate Generalist Resumes \(EN, FR, PT-BR\)/i,
      }),
    );

    expect(screen.getByTestId('workspace-processing-bar')).toBeInTheDocument();
    // While running without blueprint output, show focused processing state and hide empty viewer chrome
    expect(screen.getByTestId('blueprint-processing-state')).toBeInTheDocument();
    expect(
      screen.queryByText(/Stage 1 Tagged Blueprint/i),
    ).not.toBeInTheDocument();
    // Blocked sidebar controls share consistent disabled opacity visual styling
    expect(screen.getByRole('button', { name: /^EN$/i })).toHaveClass(
      'disabled:opacity-45',
      'disabled:cursor-not-allowed',
    );
    expect(screen.getByLabelText(/Baseline Document/i)).toHaveClass(
      'disabled:opacity-45',
      'disabled:cursor-not-allowed',
    );
    expect(screen.queryByRole('tab', { name: /^FR/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /^PT-BR/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /2\. LaTeX & Preview/i }),
    ).not.toBeInTheDocument();

    // Abort unlocks the UI without exposing incomplete FR/PT-BR tabs
    await user.click(screen.getByRole('button', { name: /^Abort$/i }));
    resolveStream();
    await waitFor(() => {
      expect(screen.queryByTestId('workspace-processing-bar')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('tab', { name: /^FR/i })).not.toBeInTheDocument();
  });

  it('renders Stage 1 Markdown blueprints with hoverable rationale tooltips and Edit Raw toggle', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    streamBlueprintsThenFail(api, {
      professional_id: 'prof-1',
      blueprint: [
        '### 1. Education',
        '',
        '1. **Master of Engineering** — **[TARGET MATCH]** [Why?](#why "Ongoing Grande Ecole degree matches role scope.")',
        '   - **Location:** `France`',
      ].join('\n'),
      resolved_role: 'generalist-software-engineer',
      job_description_used: '',
      language: 'en',
      strategy: 'generalist_online_resume',
      document_type: 'resume',
    });

    render(<App api={api} initialView="studio" />);
    await user.click(screen.getByRole('button', { name: /Baseline CVs/i }));
    // Deselect FR and PT-BR so only EN drafts
    await user.click(screen.getByRole('button', { name: /^FR$/i }));
    await user.click(screen.getByRole('button', { name: /^PT-BR$/i }));
    await user.click(screen.getByRole('button', { name: /^Generate Generalist Resume \(EN\)$/i }));

    const preview = await screen.findByTestId('blueprint-markdown-preview');
    expect(preview).toHaveTextContent(/Master of Engineering/i);
    expect(preview).toHaveTextContent(/TARGET MATCH/i);

    const whyBtn = screen.getByRole('button', { name: /Model rationale:/i });
    await user.hover(whyBtn);
    expect(screen.getByTestId('blueprint-rationale-tooltip')).toHaveTextContent(
      /Ongoing Grande Ecole degree matches role scope/i,
    );

    // Switch to Edit Raw to confirm raw Markdown remains editable
    await user.click(screen.getByRole('button', { name: /Edit Raw/i }));
    const rawEditor = screen.getByLabelText(
      /Reasoner blueprint editor/i,
    ) as HTMLTextAreaElement;
    expect(rawEditor.value).toContain('### 1. Education');
  });

  it('displays cover-letter-specific blueprint heading, subtitle, and register banner without resume photo/tag copy', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    streamBlueprintsThenFail(api, {
      professional_id: 'prof-1',
      blueprint: [
        '### Paragraph 1 — Opening Hook',
        '',
        '- Position double-degree background for Risk & Treasury Quantitative Research [Why?](#why "Connects CentraleSupelec math rigor directly to JPMorganChase risk modeling.")',
      ].join('\n'),
      resolved_role: 'Quantitative Research Analyst',
      job_description_used: '',
      language: 'en',
      strategy: 'targeted_resume',
      document_type: 'cover_letter',
      strategy_resolution: {
        strategy: 'targeted_resume',
        cultural_standard: 'anglo_saxon',
        resolved_language: 'en',
        company_type: 'quant_ib',
        origin_country: 'US',
        rationale: 'JPMorganChase uses Anglo-Saxon business register.',
        company_summary: 'JPMorganChase is a global investment bank.',
        engineering_focus: 'Athena Python risk and derivatives platform.',
        sources: [],
        corpus_precedent: '',
      },
    });

    render(<App api={api} initialView="studio" />);
    await user.click(screen.getByRole('button', { name: /^Cover Letter$/i }));
    await user.click(screen.getByRole('button', { name: /^Resume$/i }));
    await user.type(screen.getByLabelText(/Job Title/i), 'Quantitative Research Analyst');
    await user.type(screen.getByLabelText(/Company/i), 'JPMorganChase');
    await user.type(screen.getByLabelText(/Country/i), 'France');
    await user.type(
      screen.getByLabelText(/Job Description & Context/i),
      'Quantitative risk modeling in Python and C++.',
    );

    await user.click(screen.getByRole('button', { name: /^Generate Cover Letter$/i }));

    await screen.findByText(/^Stage 1 Cover Letter Blueprint$/i);
    expect(
      screen.getByText(/planned narrative angle, employer hooks, and verified proof points/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/\[TARGET MATCH\]/i)).not.toBeInTheDocument();

    const banner = screen.getByTestId('strategy-resolution-banner');
    expect(banner).toHaveTextContent(/Cover Letter/i);
    expect(banner).toHaveTextContent(/Anglo-Saxon Register \(Signature\)/i);
    expect(banner).not.toHaveTextContent(/Anglo-Saxon \(No Photo\)/i);
    expect(banner).not.toHaveTextContent(/Targeted ATS/i);
  });

  it('clears running batch spinners and updates status text when a stream emits an error', async () => {
    const user = userEvent.setup();
    const api = createMockApi();

    vi.spyOn(api, 'streamPipeline').mockImplementation(
      async (_payload, onEvent) => {
        onEvent({
          event: 'strategy',
          data: {
            strategy: 'targeted_resume',
            cultural_standard: 'anglo_saxon',
            resolved_language: 'en',
            company_type: 'quant_ib',
            origin_country: 'US',
            rationale: 'Anglo-Saxon standard.',
            company_summary: 'Investment bank.',
            engineering_focus: '',
            sources: [],
            corpus_precedent: '',
          },
        });
        onEvent({
          event: 'status',
          data: {
            stage: 'reasoner',
            document_type: 'resume',
            language: 'en',
            message: 'Running Reasoner for Resume (EN)...',
          },
        });
        onEvent({
          event: 'error',
          data: {
            message: "ResponseError: model 'qwen3.5:4b' not found (status code: 404)",
          },
        });
      },
    );

    render(<App api={api} initialView="studio" />);

    await user.click(screen.getByRole('button', { name: /^Cover Letter$/i }));
    await user.type(screen.getByLabelText(/Job Title/i), 'Quant Analyst');
    await user.type(screen.getByLabelText(/Company/i), 'JPMorganChase');
    await user.type(screen.getByLabelText(/Country/i), 'France');
    await user.type(
      screen.getByLabelText(/Job Description & Context/i),
      'Quantitative research internship.',
    );

    await user.click(
      screen.getByRole('button', { name: /Generate Resume \+ Cover Letter/i }),
    );

    await screen.findByText(/model 'qwen3\.5:4b' not found/i);

    // Status text must not remain frozen on the in-flight stage message
    expect(
      screen.queryByText(/Running Reasoner for Resume \(EN\)\.\.\./i),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/^Pipeline failed\.$/i)).toBeInTheDocument();

    // Batch summary shows 0/2 ready with no stuck spinning loader
    const batchSummary = screen.getByTestId('batch-process-summary');
    expect(batchSummary).toHaveTextContent(/Batch \(0\/2\):/i);
    expect(batchSummary.querySelector('.animate-spin')).toBeNull();
  });

  it('converts all drafted Stage 1 blueprints to LaTeX in one batch via Generate Both / Generate All LaTeX', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    stubPdfFetch();

    streamBlueprintsThenFail(
      api,
      {
        professional_id: 'prof-1',
        blueprint: '### Resume Blueprint\n- **Python** & **C++**',
        resolved_role: 'Quant Analyst',
        job_description_used: '',
        language: 'en',
        strategy: 'targeted_resume',
        document_type: 'resume',
      },
      {
        professional_id: 'prof-1',
        blueprint: '### Cover Letter Blueprint\n- Opening hook',
        resolved_role: 'Quant Analyst',
        job_description_used: '',
        language: 'en',
        strategy: 'targeted_resume',
        document_type: 'cover_letter',
      },
    );

    const streamLatexSpy = vi
      .spyOn(api, 'streamGenerateLatex')
      .mockImplementation(async (payload, onEvent) => {
        const isCl = payload.document_type === 'cover_letter';
        onEvent({
          event: 'latex',
          data: {
            document_type: payload.document_type,
            language: payload.language,
            latex_code: isCl
              ? '\\documentclass{article}\\begin{document}CL\\end{document}'
              : '\\documentclass{article}\\begin{document}CV\\end{document}',
          },
        });
        onEvent({
          event: 'compiled',
          data: {
            document_type: payload.document_type,
            language: payload.language,
            artifact_id: isCl ? 'art-cl-batch' : 'art-res-batch',
            success: true,
            pdf_path: isCl ? 'output/cl.pdf' : 'output/res.pdf',
            tex_path: isCl ? 'output/cl.tex' : 'output/res.tex',
            sanitized_latex: isCl
              ? '\\documentclass{article}\\begin{document}CL\\end{document}'
              : '\\documentclass{article}\\begin{document}CV\\end{document}',
            log_output: 'OK',
            diagnostics: [],
            page_count: 1,
            page_overflow: false,
          },
        });
        onEvent({
          event: 'done',
          data: { success: true, document_types: [payload.document_type] },
        });
      });

    render(<App api={api} initialView="studio" />);

    await user.click(screen.getByRole('button', { name: /^Cover Letter$/i }));
    await user.type(screen.getByLabelText(/Job Title/i), 'Quant Analyst');
    await user.type(screen.getByLabelText(/Company/i), 'JPMorganChase');
    await user.type(screen.getByLabelText(/Country/i), 'France');
    await user.type(
      screen.getByLabelText(/Job Description & Context/i),
      'Quantitative risk modeling.',
    );

    await user.click(screen.getByRole('button', { name: /^Generate Resume \+ Cover Letter$/i }));
    await screen.findByText(/Stage 2 writer timed out/i);

    const generateBothBtn = await screen.findByRole('button', {
      name: /Generate Both LaTeX/i,
    });
    // The failed run leaves focus on the last drafted slot (the cover letter).
    expect(
      screen.getByRole('button', { name: /Generate LaTeX \(Cover Letter\)/i }),
    ).toBeInTheDocument();

    await user.click(generateBothBtn);

    await waitFor(() => {
      expect(streamLatexSpy).toHaveBeenCalledTimes(2);
    });
    expect(streamLatexSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ document_type: 'resume' }),
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(streamLatexSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ document_type: 'cover_letter' }),
      expect.any(Function),
      expect.any(AbortSignal),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /^Save Both$/i }),
      ).toBeEnabled();
    });
    expect(
      screen.getByText(/Compiled Resume, Cover Letter PDFs from blueprints\./i),
    ).toBeInTheDocument();
  });

  it('hides empty Tab 2 boxes while running, enables safe read-only in-flight inspection, and applies banner cursors', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    stubPdfFetch();

    let emitEvent!: (evt: StreamEvent) => void;
    let resolveStream!: () => void;
    vi.spyOn(api, 'streamPipeline').mockImplementation(
      (_payload, onEvent) =>
        new Promise<void>((resolve) => {
          emitEvent = onEvent;
          resolveStream = resolve;
          onEvent({
            event: 'status',
            data: {
              stage: 'reasoner',
              document_type: 'resume',
              language: 'en',
              message: 'Running Reasoner for Resume (EN)...',
            },
          });
        }),
    );

    render(<App api={api} initialView="studio" />);

    // Fresh category hides Tab 2 and empty boxes before any run starts
    await user.click(screen.getByRole('button', { name: /Baseline CVs/i }));
    expect(
      screen.queryByRole('button', { name: /2\. LaTeX & Preview/i }),
    ).not.toBeInTheDocument();
    await user.click(
      screen.getByRole('button', {
        name: /Generate Generalist Resumes \(EN, FR, PT-BR\)/i,
      }),
    );

    // While running without output, workspace shows focused processing state and hides empty boxes
    expect(screen.getByTestId('blueprint-processing-state')).toBeInTheDocument();
    expect(screen.queryByTestId('latex-codemirror')).not.toBeInTheDocument();
    expect(screen.queryByText(/No compiled PDF yet/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Compiler & AI Repair/i)).not.toBeInTheDocument();

    // Unfinished batch pills are disabled with cursor-not-allowed
    const enPill = screen.getByTestId('process-pill-baseline:en');
    const frPill = screen.getByTestId('process-pill-baseline:fr');
    const ptPill = screen.getByTestId('process-pill-baseline:pt-br');
    expect(enPill).toBeDisabled();
    expect(enPill).toHaveClass('cursor-not-allowed');
    expect(frPill).toBeDisabled();
    expect(frPill).toHaveClass('cursor-not-allowed');
    expect(ptPill).toBeDisabled();
    expect(ptPill).toHaveClass('cursor-not-allowed');

    // EN completes while FR begins running
    act(() => {
      emitEvent({
        event: 'blueprint',
        data: {
          professional_id: 'prof-1',
          blueprint: '### EN Blueprint\n- **Python** systems',
          resolved_role: 'generalist-software-engineer',
          job_description_used: '',
          language: 'en',
          strategy: 'generalist_online_resume',
          document_type: 'resume',
          strategy_resolution: {
            strategy: 'generalist_online_resume',
            cultural_standard: 'anglo_saxon',
            resolved_language: 'en',
            company_type: 'unknown',
            origin_country: '',
            rationale: 'Generalist Online Resume defaults to Anglo-Saxon Standard for English.',
            company_summary: '',
            engineering_focus: '',
            sources: [],
            corpus_precedent: '',
          },
        },
      });
      emitEvent({
        event: 'compiled',
        data: {
          document_type: 'resume',
          language: 'en',
          artifact_id: 'art-en-ready',
          success: true,
          pdf_path: 'output/resumes/en/gen.pdf',
          tex_path: 'output/resumes/en/gen.tex',
          sanitized_latex: '\\documentclass{article}\\begin{document}EN CV\\end{document}',
          log_output: 'OK',
          diagnostics: [],
          page_count: 1,
          page_overflow: false,
        },
      });
      emitEvent({
        event: 'status',
        data: {
          stage: 'reasoner',
          document_type: 'resume',
          language: 'fr',
          message: 'Running Reasoner for Resume (FR)...',
        },
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('process-pill-baseline:en')).toBeEnabled();
    });
    expect(screen.getByTestId('process-pill-baseline:en')).toHaveClass('cursor-pointer');
    expect(screen.getByTestId('process-pill-baseline:fr')).toBeDisabled();
    expect(screen.getByTestId('process-pill-baseline:fr')).toHaveClass('cursor-not-allowed');

    // Clicking finished EN during active FR run opens safe read-only inspection
    await user.click(screen.getByTestId('process-pill-baseline:en'));
    expect(screen.getByTestId('readonly-inspection-badge')).toHaveTextContent(
      /Read-only \(EN\)/i,
    );
    expect(screen.getByTestId('strategy-rationale')).toHaveClass(
      'cursor-text',
      'select-text',
    );
    expect(screen.getByTestId('latex-codemirror')).toHaveAttribute(
      'data-readonly',
      'true',
    );
    // Mutating controls remain locked/absent during active batch
    expect(screen.queryByRole('button', { name: /Save & Publish/i })).not.toBeInTheDocument();
    expect(screen.getByLabelText(/AI repair instructions/i)).toBeDisabled();
    expect(
      screen.getByRole('button', { name: /Fix with AI & Recompile/i }),
    ).toBeDisabled();

    // Subsequent FR stream updates must NOT yank inspection away from EN
    act(() => {
      emitEvent({
        event: 'blueprint',
        data: {
          professional_id: 'prof-1',
          blueprint: '### FR Blueprint\n- Systèmes embarqués',
          resolved_role: 'generalist-software-engineer',
          job_description_used: '',
          language: 'fr',
          strategy: 'generalist_online_resume',
          document_type: 'resume',
        },
      });
    });
    expect(screen.getByTestId('readonly-inspection-badge')).toHaveTextContent(
      /Read-only \(EN\)/i,
    );

    // User can safely inspect EN's Stage 1 Blueprint in read-only mode (no Edit Raw button)
    await user.click(screen.getByRole('button', { name: /1\. Reasoner Blueprint/i }));
    expect(screen.getByTestId('blueprint-markdown-preview')).toHaveTextContent(
      /EN Blueprint/i,
    );
    expect(screen.queryByRole('button', { name: /Edit Raw/i })).not.toBeInTheDocument();

    // Clicking Follow live (FR) returns to the active running FR slot
    await user.click(screen.getByRole('button', { name: /Follow live \(FR\)/i }));
    expect(screen.queryByTestId('readonly-inspection-badge')).not.toBeInTheDocument();
    expect(screen.getByTestId('blueprint-markdown-preview')).toHaveTextContent(
      /FR Blueprint/i,
    );

    act(() => {
      emitEvent({
        event: 'done',
        data: { success: true, languages: ['en', 'fr', 'pt-br'] },
      });
      resolveStream();
    });
    await waitFor(() => {
      expect(
        screen.queryByTestId('workspace-processing-bar'),
      ).not.toBeInTheDocument();
    });
  });

  it('repairs all errored and overflowing documents in a multi-document batch with Fix All with AI', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    stubPdfFetch();

    vi.spyOn(api, 'streamPipeline').mockImplementation(
      async (_payload, onEvent) => {
        onEvent({
          event: 'compiled',
          data: {
            document_type: 'resume',
            language: 'en',
            artifact_id: null,
            success: false,
            pdf_path: '',
            tex_path: 'output/resumes/en/gen.tex',
            sanitized_latex: '\\documentclass{article}\\begin{document}\\badcmd\\end{document}',
            log_output: '! Undefined control sequence.',
            diagnostics: [
              { line: 1, message: 'Undefined control sequence.', severity: 'error' },
            ],
            page_count: null,
            page_overflow: false,
          },
        });
        onEvent({
          event: 'compiled',
          data: {
            document_type: 'resume',
            language: 'fr',
            artifact_id: 'art-fr-overflow',
            success: true,
            pdf_path: 'output/resumes/fr/gen.pdf',
            tex_path: 'output/resumes/fr/gen.tex',
            sanitized_latex:
              '\\documentclass{article}\\begin{document}FR1\\newpage FR2\\end{document}',
            log_output: 'Compiled 2 pages',
            diagnostics: [],
            page_count: 2,
            page_overflow: true,
          },
        });
        onEvent({
          event: 'compiled',
          data: {
            document_type: 'resume',
            language: 'pt-br',
            artifact_id: 'art-pt-ok',
            success: true,
            pdf_path: 'output/resumes/pt-br/gen.pdf',
            tex_path: 'output/resumes/pt-br/gen.tex',
            sanitized_latex: '\\documentclass{article}\\begin{document}PT\\end{document}',
            log_output: 'OK',
            diagnostics: [],
            page_count: 1,
            page_overflow: false,
          },
        });
        onEvent({
          event: 'done',
          data: { success: false, languages: ['en', 'fr', 'pt-br'] },
        });
      },
    );

    const fixSpy = vi
      .spyOn(api, 'fixLatex')
      .mockResolvedValueOnce({
        latex_code: '\\documentclass{article}\\begin{document}Fixed EN\\end{document}',
        compile_result: {
          artifact_id: 'art-en-fixed',
          success: true,
          pdf_path: 'output/resumes/en/fixed.pdf',
          tex_path: 'output/resumes/en/fixed.tex',
          sanitized_latex:
            '\\documentclass{article}\\begin{document}Fixed EN\\end{document}',
          log_output: 'OK',
          diagnostics: [],
          page_count: 1,
          page_overflow: false,
        },
      })
      .mockResolvedValueOnce({
        latex_code: '\\documentclass{article}\\begin{document}Fixed FR\\end{document}',
        compile_result: {
          artifact_id: 'art-fr-fixed',
          success: true,
          pdf_path: 'output/resumes/fr/fixed.pdf',
          tex_path: 'output/resumes/fr/fixed.tex',
          sanitized_latex:
            '\\documentclass{article}\\begin{document}Fixed FR\\end{document}',
          log_output: 'OK',
          diagnostics: [],
          page_count: 1,
          page_overflow: false,
        },
      });

    render(<App api={api} initialView="studio" />);
    await user.click(screen.getByRole('button', { name: /Baseline CVs/i }));
    await user.click(
      screen.getByRole('button', {
        name: /Generate Generalist Resumes \(EN, FR, PT-BR\)/i,
      }),
    );

    const batchFixDrawerBtn = await screen.findByTestId('batch-fix-ai-drawer-button');
    expect(batchFixDrawerBtn).toHaveTextContent(/Fix All with AI \(2\)/i);
    expect(screen.getByTestId('batch-fix-ai-toolbar-button')).toHaveTextContent(
      /Fix All with AI \(2\)/i,
    );

    await user.click(batchFixDrawerBtn);

    await waitFor(() => {
      expect(fixSpy).toHaveBeenCalledTimes(2);
    });
    expect(fixSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        language: 'en',
        error_feedback: expect.stringContaining('Undefined control sequence'),
      }),
      expect.any(AbortSignal),
    );
    expect(fixSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        language: 'fr',
        page_count: 2,
        error_feedback: expect.stringContaining('2 pages'),
      }),
      expect.any(AbortSignal),
    );

    await waitFor(() => {
      expect(
        screen.queryByTestId('batch-fix-ai-drawer-button'),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByText(/Repaired and recompiled EN, FR\./i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Save All \(3\)/i })).toBeEnabled();
  });

  it('prompts skippable pre-generation clarifications and injects answers into active run without mutating sidebar JD', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    stubPdfFetch();

    vi.spyOn(api, 'checkClarifications').mockResolvedValue({
      questions: [
        {
          id: 'preferred_start_date',
          label: 'Preferred Start Date / Availability',
          question: 'When are you available to start this role?',
          placeholder: 'e.g. Jul/Aug 2027',
          suggested_default: 'Jul/Aug 2027',
          multiline: false,
        },
        {
          id: 'role_motivation',
          label: 'Personal Motivation & Focus',
          question: 'What draws you to Datadog for this role?',
          placeholder: 'e.g. Distributed tracing systems',
          suggested_default: '',
          multiline: true,
        },
      ],
    });

    const streamSpy = vi
      .spyOn(api, 'streamPipeline')
      .mockResolvedValue(undefined);

    render(<App api={api} initialView="studio" />);

    await user.click(screen.getByRole('button', { name: /^Cover Letter$/i }));
    await user.type(screen.getByLabelText(/Job Title/i), 'Software Engineering Intern');
    await user.type(screen.getByLabelText(/Company/i), 'Datadog');
    await user.type(screen.getByLabelText(/Country/i), 'France');
    const jdInput = screen.getByLabelText(/Job Description & Context/i);
    await user.type(jdInput, 'Distributed tracing engineering internship in Paris.');

    await user.click(
      screen.getByRole('button', { name: /Generate Resume \+ Cover Letter/i }),
    );

    // Clarification dialog opens with pre-filled suggested default and empty motivation input
    const dialog = await screen.findByTestId('clarification-dialog');
    expect(dialog).toBeInTheDocument();
    expect(streamSpy).not.toHaveBeenCalled();

    const startInput = screen.getByLabelText(
      /Preferred Start Date \/ Availability/i,
    ) as HTMLInputElement;
    expect(startInput.value).toBe('Jul/Aug 2027');

    const motivationInput = screen.getByLabelText(/Personal Motivation & Focus/i);
    await user.type(
      motivationInput,
      'Building low-overhead C++ telemetry collectors at scale.',
    );

    await user.click(screen.getByRole('button', { name: /Apply & Generate/i }));

    await waitFor(() => {
      expect(streamSpy).toHaveBeenCalledTimes(1);
    });
    const sentPayload = streamSpy.mock.calls[0][0];
    expect(sentPayload.job_description).toContain(
      'Distributed tracing engineering internship in Paris.',
    );
    expect(sentPayload.job_description).toContain('[Candidate Clarifications]');
    expect(sentPayload.job_description).toContain(
      '- Preferred Start Date / Availability: Jul/Aug 2027',
    );
    expect(sentPayload.job_description).toContain(
      '- Personal Motivation & Focus: Building low-overhead C++ telemetry collectors at scale.',
    );
    // Sidebar JD remains untouched (clarifications stay scoped to that single run)
    expect(jdInput).toHaveValue(
      'Distributed tracing engineering internship in Paris.',
    );

    // Trigger again and verify Skip & Generate runs cleanly without injecting clarifications
    await user.click(
      screen.getByRole('button', { name: /Generate Resume \+ Cover Letter/i }),
    );
    await screen.findByTestId('clarification-dialog');
    await user.click(screen.getByRole('button', { name: /Skip & Generate/i }));

    await waitFor(() => {
      expect(streamSpy).toHaveBeenCalledTimes(2);
    });
    expect(streamSpy.mock.calls[1][0].job_description).toBe(
      'Distributed tracing engineering internship in Paris.',
    );
  });

  it('deduplicates Save & Publish followed by Save Both and routes Cloudinary PDF links via Tauri', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    vi.spyOn(api, 'checkClarifications').mockResolvedValue({ questions: [] });
    vi.spyOn(api, 'streamPipeline').mockImplementation(async (_req, onEvent) => {
      onEvent({
        event: 'blueprint',
        data: {
          professional_id: 'prof-1',
          blueprint: 'Resume BP',
          resolved_role: 'quant-analyst',
          job_description_used: 'Quant',
          language: 'en',
          strategy: 'targeted_resume',
          document_type: 'resume',
          strategy_resolution: null,
        },
      });
      onEvent({
        event: 'compiled',
        data: {
          artifact_id: 'art-resume-1',
          success: true,
          pdf_path: 'output/r.pdf',
          tex_path: 'output/r.tex',
          sanitized_latex: '\\documentclass{article}\\begin{document}R\\end{document}',
          log_output: '',
          diagnostics: [],
          page_count: 1,
          page_overflow: false,
          document_type: 'resume',
          language: 'en',
        },
      });
      onEvent({
        event: 'blueprint',
        data: {
          professional_id: 'prof-1',
          blueprint: 'Cover Letter BP',
          resolved_role: 'quant-analyst',
          job_description_used: 'Quant',
          language: 'en',
          strategy: 'targeted_resume',
          document_type: 'cover_letter',
          strategy_resolution: null,
        },
      });
      onEvent({
        event: 'compiled',
        data: {
          artifact_id: 'art-cl-1',
          success: true,
          pdf_path: 'output/cl.pdf',
          tex_path: 'output/cl.tex',
          sanitized_latex: '\\documentclass{article}\\begin{document}CL\\end{document}',
          log_output: '',
          diagnostics: [],
          page_count: 1,
          page_overflow: false,
          document_type: 'cover_letter',
          language: 'en',
        },
      });
      onEvent({
        event: 'done',
        data: { success: true, document_types: ['resume', 'cover_letter'] },
      });
    });

    const saveSpy = vi.spyOn(api, 'saveDocument').mockImplementation(async (req) => ({
      record_id: req.document_type === 'resume' ? 'rec-resume-1' : 'rec-cl-1',
      pdf_url:
        req.document_type === 'resume'
          ? 'https://res.cloudinary.com/demo/raw/upload/portfolio/resumes/en/r.pdf'
          : 'https://res.cloudinary.com/demo/raw/upload/portfolio/cover-letters/en/cl.pdf',
      uploaded_to_cloudinary: true,
      portfolio_deploy_triggered: false,
    }));

    const invoke = vi.fn().mockResolvedValue(undefined);
    const win = window as unknown as {
      __TAURI_INTERNALS__?: { invoke?: typeof invoke };
    };
    const prevTauri = win.__TAURI_INTERNALS__;
    win.__TAURI_INTERNALS__ = { invoke };

    try {
      render(<App api={api} initialView="studio" />);

      await user.click(screen.getByRole('button', { name: /^Cover Letter$/i }));
      await user.type(screen.getByLabelText(/Job Title/i), 'Quant Analyst');
      await user.type(screen.getByLabelText(/Company/i), 'JPMorganChase');
      await user.type(screen.getByLabelText(/Country/i), 'France');
      await user.type(
        screen.getByLabelText(/Job Description & Context/i),
        'Quantitative research off-cycle analyst in Paris.',
      );
      await user.click(
        screen.getByRole('button', { name: /Generate Resume \+ Cover Letter/i }),
      );

      await screen.findByRole('button', { name: /Save Both/i });

      // First save only the active Resume via Save & Publish
      await user.click(screen.getByRole('button', { name: /Save & Publish/i }));
      const openSingle = await screen.findByRole('link', {
        name: /Open Cloudinary PDF/i,
      });
      await user.click(openSingle);
      expect(invoke).toHaveBeenCalledWith('open_external_url', {
        url: 'https://res.cloudinary.com/demo/raw/upload/portfolio/resumes/en/r.pdf',
      });

      // Then click Save Both: Resume must NOT be re-saved, only Cover Letter is saved
      await user.click(screen.getByRole('button', { name: /Save Both/i }));
      const batchBanner = await screen.findByTestId('batch-save-banner');
      expect(batchBanner).toHaveTextContent(
        /Saved Resume & Cover Letter to MongoDB & Cloudinary/i,
      );
      expect(saveSpy).toHaveBeenCalledTimes(2);
      expect(saveSpy.mock.calls[0][0].document_type).toBe('resume');
      expect(saveSpy.mock.calls[1][0].document_type).toBe('cover_letter');

      await user.click(
        screen.getByRole('link', { name: /Open Cover Letter PDF/i }),
      );
      expect(invoke).toHaveBeenCalledWith('open_external_url', {
        url: 'https://res.cloudinary.com/demo/raw/upload/portfolio/cover-letters/en/cl.pdf',
      });
    } finally {
      win.__TAURI_INTERNALS__ = prevTauri;
    }
  });

  it('isolates workspaces per category (Targeted, Networking, Generalist, Master) without leaking banners or empty panels', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    vi.spyOn(api, 'checkClarifications').mockResolvedValue({ questions: [] });

    vi.spyOn(api, 'streamPipeline').mockImplementation(async (req, onEvent) => {
      if (req.strategy === 'generalist_online_resume') {
        for (const lang of ['en', 'fr', 'pt-br'] as const) {
          onEvent({
            event: 'blueprint',
            data: {
              professional_id: 'prof-1',
              blueprint: `Generalist BP ${lang}`,
              resolved_role: 'generalist-online-resume',
              job_description_used: 'Generalist',
              language: lang,
              strategy: 'generalist_online_resume',
              document_type: 'resume',
              strategy_resolution: {
                strategy: 'generalist_online_resume',
                cultural_standard: lang === 'en' ? 'anglo_saxon' : 'continental',
                resolved_language: lang,
                company_type: 'unknown',
                origin_country: '',
                rationale: `Generalist rationale for ${lang}`,
                company_summary: '',
                engineering_focus: '',
                sources: [],
                corpus_precedent: '',
              },
            },
          });
          onEvent({
            event: 'compiled',
            data: {
              artifact_id: `art-gen-${lang}`,
              success: true,
              pdf_path: `output/gen-${lang}.pdf`,
              tex_path: `output/gen-${lang}.tex`,
              sanitized_latex: `\\documentclass{article}\\begin{document}Gen ${lang}\\end{document}`,
              log_output: '',
              diagnostics: [],
              page_count: 1,
              page_overflow: false,
              document_type: 'resume',
              language: lang,
            },
          });
        }
        onEvent({
          event: 'done',
          data: {
            success: true,
            document_types: ['resume'],
            languages: ['en', 'fr', 'pt-br'],
          },
        });
        return;
      }

      onEvent({
        event: 'strategy',
        data: {
          strategy: 'targeted_resume',
          cultural_standard: 'anglo_saxon',
          resolved_language: 'en',
          company_type: 'quant_ib',
          origin_country: 'US',
          rationale: 'JPMorganChase Tier-1 bank strategy.',
          company_summary: 'Global financial firm.',
          engineering_focus: '',
          sources: [],
          corpus_precedent: '',
        },
      });
      onEvent({
        event: 'compiled',
        data: {
          artifact_id: 'art-jpm-1',
          success: true,
          pdf_path: 'output/jpm.pdf',
          tex_path: 'output/jpm.tex',
          sanitized_latex: '\\documentclass{article}\\begin{document}JPM\\end{document}',
          log_output: '',
          diagnostics: [],
          page_count: 1,
          page_overflow: false,
          document_type: 'resume',
          language: 'en',
        },
      });
      onEvent({ event: 'done', data: { success: true, document_types: ['resume'] } });
    });

    render(<App api={api} initialView="studio" />);

    // 1. Generate Targeted ATS resume
    await user.type(screen.getByLabelText(/Job Title/i), 'Quant Analyst');
    await user.type(screen.getByLabelText(/Company/i), 'JPMorganChase');
    await user.type(screen.getByLabelText(/Country/i), 'France');
    await user.type(screen.getByLabelText(/Job Description & Context/i), 'Quant risk.');
    await user.click(screen.getByRole('button', { name: /^Generate Resume$/i }));
    await screen.findByText(/JPMorganChase Tier-1 bank strategy\./i);

    // 2. Toggle Networking Handout ON -> shows clean Networking empty state (no JPMorgan leak)
    await user.click(
      screen.getByRole('button', { name: /Networking Handout \(In-Person\)/i }),
    );
    expect(
      screen.getByText(/Ready to build a Networking Handout/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/JPMorganChase Tier-1 bank strategy\./i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /2\. LaTeX & Preview/i }),
    ).not.toBeInTheDocument();

    // Toggle Networking Handout OFF -> Targeted ATS resume is still intact in memory
    await user.click(
      screen.getByRole('button', { name: /Networking Handout \(In-Person\)/i }),
    );
    expect(
      screen.getByText(/JPMorganChase Tier-1 bank strategy\./i),
    ).toBeInTheDocument();

    // 3. Switch to Baseline CVs -> no Targeted strategy leaked and no empty CodeMirror box
    await user.click(screen.getByRole('button', { name: /Baseline CVs/i }));
    expect(
      screen.getByText(/No Generalist Online Resumes generated yet/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/JPMorganChase Tier-1 bank strategy\./i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/No compiled PDF yet/i)).not.toBeInTheDocument();

    // Generate 3 Generalist Online Resumes
    await user.click(
      screen.getByRole('button', { name: /Generate Generalist Resumes/i }),
    );
    await screen.findByRole('button', { name: /Save All \(3\)/i });

    // 4. Switch Baseline selector to Master Reference CV -> clean Master empty state
    chooseOption(screen.getByLabelText(/Baseline Document/i), 'Master Reference CV');
    expect(
      screen.getByText(/No Master Reference CVs generated yet/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Save All \(3\)/i }),
    ).not.toBeInTheDocument();

    // 5. Switch back to Generalist Online Resume -> all 3 generated resumes preserved!
    chooseOption(screen.getByLabelText(/Baseline Document/i), 'Generalist Online Resume');
    expect(
      screen.getByRole('button', { name: /Save All \(3\)/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^EN/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^FR/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /^PT-BR/i })).toBeInTheDocument();
  });

  it('keeps Fix with AI actionable when a stream fails after emitting LaTeX', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    vi.spyOn(api, 'checkClarifications').mockResolvedValue({ questions: [] });
    vi.spyOn(api, 'streamPipeline').mockImplementation(async (_req, onEvent) => {
      onEvent({
        event: 'latex',
        data: {
          document_type: 'resume',
          language: 'en',
          latex_code: '\\begin{verbatim}broken\\end{verbatim}',
        },
      });
      onEvent({
        event: 'error',
        data: { message: 'UnicodeDecodeError: invalid byte' },
      });
    });

    render(<App api={api} initialView="studio" />);
    await user.type(screen.getByLabelText(/Job Title/i), 'Quant');
    await user.type(screen.getByLabelText(/Company/i), 'JPM');
    await user.type(screen.getByLabelText(/Country/i), 'France');
    await user.type(screen.getByLabelText(/Job Description & Context/i), 'Quant role.');
    await user.click(screen.getByRole('button', { name: /^Generate Resume$/i }));

    const fixBtn = await screen.findByRole('button', {
      name: /Fix with AI & Recompile/i,
    });
    expect(fixBtn).toBeEnabled();
  });

  it('keeps header title, subtitle, and processing/empty status prose selectable with cursor-text', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    vi.spyOn(api, 'checkClarifications').mockResolvedValue({ questions: [] });
    vi.spyOn(api, 'streamPipeline').mockImplementation(
      (_req, onEvent) =>
        new Promise(() => {
          onEvent({
            event: 'status',
            data: {
              stage: 'reasoner',
              document_type: 'resume',
              language: 'en',
              message: 'Running Reasoner for Resume (EN)...',
            },
          });
        }),
    );

    render(<App api={api} initialView="studio" />);

    const heading = screen.getByRole('heading', {
      name: /Resume & Cover Letter Architect/i,
    });
    expect(heading).toHaveClass('cursor-text', 'select-text');

    const subtitle = await screen.findByText(/Career Document Studio • Cloud Mode/i);
    expect(subtitle).toHaveClass('cursor-text', 'select-text');

    await user.type(screen.getByLabelText(/Job Title/i), 'SWE');
    await user.type(screen.getByLabelText(/Company/i), 'Stripe');
    await user.type(screen.getByLabelText(/Country/i), 'France');
    await user.type(screen.getByLabelText(/Job Description & Context/i), 'Systems.');
    await user.click(screen.getByRole('button', { name: /^Generate Resume$/i }));

    const processingCard = await screen.findByTestId('blueprint-processing-state');
    const processingMsg = processingCard.querySelector('p');
    expect(processingMsg).toHaveClass('cursor-text', 'select-text');
  });

  it('supports Networking Handout with 5 aligned fields, unified optional context/links box, PDF upload, and blank optional role', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    vi.spyOn(api, 'checkClarifications').mockResolvedValue({ questions: [] });
    const extractFileSpy = vi
      .spyOn(api, 'extractTextFromFile')
      .mockResolvedValue({
        filename: 'forum_brochure.pdf',
        text: 'Squarepoint Capital booth B12 — recruiting Quant & SWE interns.',
        char_count: 64,
      });
    const streamSpy = vi
      .spyOn(api, 'streamPipeline')
      .mockResolvedValue(undefined);

    render(<App api={api} initialView="studio" />);

    await user.click(
      screen.getByRole('button', { name: /Networking Handout \(In-Person\)/i }),
    );
    // Company & Event Location / Country grid bottom-aligns inputs even if labels wrap
    expect(screen.getByTestId('application-fields-grid')).toHaveClass('items-end');
    // Strictly one unified optional context/links box (no separate Event/Company URLs textarea)
    expect(screen.queryByLabelText(/Event \/ Company URLs/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /^Cover Letter$/i }),
    ).not.toBeInTheDocument();

    await user.type(
      screen.getByLabelText(/Event \/ Occasion/i),
      'Forum CentraleSupélec 2026',
    );
    await user.type(screen.getByLabelText(/^Company/i), 'Squarepoint Capital');
    await user.type(
      screen.getByLabelText(/Event Location \/ Country/i),
      'France',
    );

    // Role and Context/Links are optional — Generate is enabled with just Company + Country
    const genBtn = screen.getByRole('button', {
      name: /^Generate Networking Handout$/i,
    });
    expect(genBtn).toBeEnabled();

    const contextBox = screen.getByLabelText(/Context, Links & Notes/i);
    await user.type(
      contextBox,
      'Careers page: https://squarepoint-capital.com/careers',
    );

    // Attach a PDF brochure to the same unified optional context box: it is
    // read when Generate is clicked, not copied into the box.
    const fileInput = screen.getByLabelText(
      /Attach job description files, PDFs, or screenshots/i,
    ) as HTMLInputElement;
    const pdfFile = new File(['%PDF-1.4 brochure'], 'forum_brochure.pdf', {
      type: 'application/pdf',
    });
    await user.upload(fileInput, pdfFile);
    expect(screen.getByRole('list', { name: 'Attachments' })).toHaveTextContent(
      'forum_brochure.pdf',
    );
    expect(extractFileSpy).not.toHaveBeenCalled();
    expect(contextBox).toHaveValue('Careers page: https://squarepoint-capital.com/careers');

    await user.click(genBtn);
    await waitFor(() => {
      expect(streamSpy).toHaveBeenCalledTimes(1);
    });
    expect(extractFileSpy).toHaveBeenCalledWith({
      filename: 'forum_brochure.pdf',
      content_base64: expect.stringMatching(/^data:application\/pdf;base64,/),
    });
    expect(contextBox).toHaveValue('Careers page: https://squarepoint-capital.com/careers');
    expect(streamSpy.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        job_description:
          'Careers page: https://squarepoint-capital.com/careers\n\n[PDF: forum_brochure.pdf]\nSquarepoint Capital booth B12 — recruiting Quant & SWE interns.',
        document_mode: 'resume',
        document_type: 'resume',
        strategy: 'networking_resume',
        role: null,
        company: 'Squarepoint Capital',
        country: 'France',
        event_name: 'Forum CentraleSupélec 2026',
        event_urls: ['https://squarepoint-capital.com/careers'],
      }),
    );
  });

  it('renders a structured spending-cap alert banner with Switch to Local Mode and expandable raw technical details', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    vi.spyOn(api, 'checkClarifications').mockResolvedValue({ questions: [] });
    vi.spyOn(api, 'streamPipeline').mockImplementation(async (_req, onEvent) => {
      onEvent({
        event: 'error',
        data: {
          message:
            "ClientError: 429 RESOURCE_EXHAUSTED. {'error': {'code': 429, 'message': 'Your project is temporarily rate-limited to prevent exceeding its monthly spending cap. Please raise your project spend cap or wait before retrying.', 'status': 'RESOURCE_EXHAUSTED'}}",
        },
      });
    });

    render(<App api={api} initialView="studio" />);
    await user.click(screen.getByRole('button', { name: /Baseline CVs/i }));
    await user.click(
      screen.getByRole('button', { name: /Generate Generalist Resumes/i }),
    );

    const alert = await screen.findByTestId('error-alert-banner');
    expect(alert).toHaveTextContent(/Cloud API Spending Cap Reached/i);
    expect(alert).toHaveTextContent(/monthly spending cap/i);
    expect(alert).not.toHaveTextContent(/RESOURCE_EXHAUSTED/i);

    await user.click(screen.getByRole('button', { name: /Technical details/i }));
    expect(alert).toHaveTextContent(/RESOURCE_EXHAUSTED/i);

    await user.click(
      screen.getByRole('button', { name: /Switch to Local Mode/i }),
    );
    expect(screen.queryByTestId('error-alert-banner')).not.toBeInTheDocument();
    expect(
      screen.getByText(/Career Document Studio • Local Mode/i),
    ).toBeInTheDocument();
  });

  it('proposes Retry with Gemini Free Tier on Paid spend-cap failure, then escalates to Local Mode if Free Tier also fails while keeping header strictly Cloud | Local', async () => {
    const user = userEvent.setup();
    const api = createMockApi({
      gemini_free_configured: true,
      gemini_free_model: 'gemini-2.5-flash',
      ollama_coder_model: 'qwen2.5-coder:7b',
      ollama_num_ctx: 8192,
    });
    vi.spyOn(api, 'checkClarifications').mockResolvedValue({ questions: [] });

    const streamSpy = vi
      .spyOn(api, 'streamPipeline')
      .mockImplementationOnce(async (_req, onEvent) => {
        onEvent({
          event: 'error',
          data: {
            message:
              "ClientError: 429 RESOURCE_EXHAUSTED. {'error': {'code': 429, 'message': 'Your project is temporarily rate-limited to prevent exceeding its monthly spending cap.'}}",
          },
        });
      })
      .mockImplementationOnce(async (_req, onEvent) => {
        onEvent({
          event: 'error',
          data: {
            message:
              'ClientError: 429 RESOURCE_EXHAUSTED: {"error": {"message": "Free tier daily quota exceeded."}}',
          },
        });
      })
      .mockImplementationOnce(async (_req, onEvent) => {
        onEvent({
          event: 'done',
          data: { success: true, languages: ['en'] },
        });
      });

    render(<App api={api} initialView="studio" />);

    // Execution mode switcher stays strictly 2 buttons: Cloud | Local
    const modeGroup = await screen.findByRole('group', {
      name: /Execution mode/i,
    });
    expect(within(modeGroup).getAllByRole('button')).toHaveLength(2);
    expect(
      within(modeGroup).queryByRole('button', { name: /Free/i }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Baseline CVs/i }));
    await user.click(
      screen.getByRole('button', { name: /Generate Generalist Resumes/i }),
    );

    // Step 1: Paid Cloud fails -> proposes Retry with Gemini Free Tier + privacy note (not Local yet)
    const paidAlert = await screen.findByTestId('error-alert-banner');
    expect(paidAlert).toHaveTextContent(/Cloud API Spending Cap Reached/i);
    expect(screen.getByTestId('free-tier-privacy-note')).toHaveTextContent(
      /Gemini API Free Tier/i,
    );
    const freeRetryBtn = screen.getByRole('button', {
      name: /Retry with Gemini Free Tier/i,
    });
    expect(
      screen.queryByRole('button', { name: /Switch to Local Mode/i }),
    ).not.toBeInTheDocument();

    // Step 2: Click Free Tier retry -> replays with gemini_tier: 'free', keeping Cloud active
    await user.click(freeRetryBtn);
    await waitFor(() => {
      expect(streamSpy).toHaveBeenCalledTimes(2);
    });
    expect(streamSpy.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        provider: 'gemini',
        gemini_tier: 'free',
      }),
    );
    expect(
      screen.getByText(/Career Document Studio • Cloud Mode/i),
    ).toBeInTheDocument();

    // Step 3: Free Tier retry also fails -> escalates to Local Mode without looping back to Free Tier
    const freeAlert = await screen.findByTestId('error-alert-banner');
    expect(freeAlert).toHaveTextContent(/Gemini Free Tier Limit Reached/i);
    expect(
      screen.queryByRole('button', { name: /Retry with Gemini Free Tier/i }),
    ).not.toBeInTheDocument();

    const localRetryBtn = screen.getByRole('button', {
      name: /Retry in Local Mode/i,
    });
    expect(
      screen.getByRole('button', { name: /Switch to Local Mode/i }),
    ).toBeInTheDocument();

    // Step 4: Click Retry in Local Mode -> switches to Local and replays with provider: 'ollama'
    await user.click(localRetryBtn);
    await waitFor(() => {
      expect(streamSpy).toHaveBeenCalledTimes(3);
    });
    expect(streamSpy.mock.calls[2][0]).toEqual(
      expect.objectContaining({
        provider: 'ollama',
      }),
    );
    expect(streamSpy.mock.calls[2][0].gemini_tier).toBeUndefined();
    expect(
      screen.getByText(/Career Document Studio • Local Mode/i),
    ).toBeInTheDocument();
  });

  it('exports single PDF and full multi-language batch to a chosen local folder via Tauri', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    stubPdfFetch();
    vi.spyOn(api, 'streamPipeline').mockImplementation(async (_req, onEvent) => {
      for (const lang of ['en', 'fr', 'pt-br'] as const) {
        onEvent({
          event: 'blueprint',
          data: {
            professional_id: 'prof-1',
            blueprint: `Blueprint ${lang}`,
            resolved_role: 'generalist-online-resume',
            job_description_used: '',
            language: lang,
            strategy: 'generalist_online_resume',
            document_type: 'resume',
            strategy_resolution: null,
          },
        });
        onEvent({
          event: 'compiled',
          data: {
            artifact_id: `art-${lang}`,
            success: true,
            pdf_path: `output/resumes/${lang}/2026-12-13_generalist-online-resume_none_none_${lang}_resume.pdf`,
            tex_path: `output/resumes/${lang}/doc.tex`,
            sanitized_latex: '\\documentclass{article}\\begin{document}OK\\end{document}',
            log_output: '',
            diagnostics: [],
            page_count: 1,
            page_overflow: false,
            document_type: 'resume',
            language: lang,
          },
        });
      }
      onEvent({
        event: 'done',
        data: { success: true, languages: ['en', 'fr', 'pt-br'] },
      });
    });

    const exportSpy = vi
      .spyOn(api, 'exportArtifactsToFolder')
      .mockResolvedValueOnce({
        destination_dir: '/home/user/Resumes',
        saved_files: ['2026-12-13_generalist-online-resume_none_none_en_resume.pdf'],
        count: 1,
      })
      .mockResolvedValueOnce({
        destination_dir: '/home/user/Resumes',
        saved_files: [
          '2026-12-13_generalist-online-resume_none_none_en_resume.pdf',
          '2026-12-13_generalist-online-resume_none_none_fr_resume.pdf',
          '2026-12-13_generalist-online-resume_none_none_pt-br_resume.pdf',
        ],
        count: 3,
      });

    const invokeMock = vi.fn().mockImplementation(async (cmd: string) => {
      if (cmd === 'pick_local_folder') {
        return '/home/user/Resumes';
      }
      return undefined;
    });
    (
      window as Window & {
        __TAURI_INTERNALS__?: { invoke: typeof invokeMock };
      }
    ).__TAURI_INTERNALS__ = { invoke: invokeMock };

    render(<App api={api} initialView="studio" />);
    await user.click(screen.getByRole('button', { name: /Baseline CVs/i }));
    await user.click(
      screen.getByRole('button', { name: /Generate Generalist Resumes/i }),
    );

    const saveSingleBtn = await screen.findByRole('button', {
      name: /^Export PDF$/i,
    });
    const saveBatchBtn = screen.getByRole('button', {
      name: /^Export All PDFs \(3\)$/i,
    });

    await user.click(saveSingleBtn);
    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledWith({
        artifact_ids: ['art-en'],
        destination_dir: '/home/user/Resumes',
      });
    });
    const singleBanner = await screen.findByTestId('local-export-banner');
    expect(singleBanner).toHaveTextContent(
      /Saved 2026-12-13_generalist-online-resume_none_none_en_resume\.pdf locally to \/home\/user\/Resumes/i,
    );

    await user.click(saveBatchBtn);
    await waitFor(() => {
      expect(exportSpy).toHaveBeenLastCalledWith({
        artifact_ids: ['art-en', 'art-fr', 'art-pt-br'],
        destination_dir: '/home/user/Resumes',
      });
    });
    const batchBanner = await screen.findByTestId('local-export-banner');
    expect(batchBanner).toHaveTextContent(
      /Saved 3 PDFs locally to \/home\/user\/Resumes/i,
    );

    await user.click(screen.getByRole('button', { name: /Open Folder/i }));
    expect(invokeMock).toHaveBeenCalledWith('open_local_folder', {
      path: '/home/user/Resumes',
    });

    delete (window as Window & { __TAURI_INTERNALS__?: unknown })
      .__TAURI_INTERNALS__;
  });

  it('covers single-blueprint Stage 2, Recompile, Fix with AI Free-Tier retry, layout switch, jump-to-line, save & export errors', async () => {
    const user = userEvent.setup();
    const api = createMockApi({
      gemini_free_configured: true,
      gemini_free_model: 'gemini-3.5-flash-lite',
    });

    vi.spyOn(api, 'checkClarifications').mockResolvedValueOnce({
      questions: [
        {
          id: 'start_date',
          label: 'Start Date',
          question: 'When can you start?',
          placeholder: 'Jul 2027',
          suggested_default: 'Jul 2027',
          multiline: false,
        },
      ],
    });

    streamBlueprintsThenFail(api, {
      professional_id: 'prof-1',
      blueprint: '# Summary\n- **[TARGET MATCH]** Systems work',
      resolved_role: 'systems-engineer',
      job_description_used: 'Systems',
      language: 'en',
      strategy: 'targeted_resume',
      document_type: 'resume',
      strategy_resolution: {
        strategy: 'targeted_resume',
        cultural_standard: 'anglo_saxon',
        resolved_language: 'en',
        company_type: 'multinational',
        origin_country: 'US',
        rationale: 'Anglo standard.',
        company_summary: '',
        engineering_focus: '',
        sources: [],
        corpus_precedent: '',
      },
    });

    const stage2Spy = vi
      .spyOn(api, 'streamGenerateLatex')
      .mockRejectedValueOnce(new Error('429 monthly spending cap exceeded'))
      .mockImplementationOnce(async (_req, onEvent) => {
        onEvent({
          event: 'status',
          data: { stage: 'coder', message: 'Compiling...' },
        });
        onEvent({
          event: 'latex',
          data: {
            document_type: 'resume',
            language: 'en',
            latex_code: '\\documentclass{article}\n\\begin{document}\n\\bad\n\\end{document}',
          },
        });
        onEvent({
          event: 'compiled',
          data: {
            artifact_id: 'art-s2',
            success: false,
            pdf_path: 'output/r.pdf',
            tex_path: 'output/r.tex',
            sanitized_latex:
              '\\documentclass{article}\n\\begin{document}\n\\bad\n\\end{document}',
            log_output: '! Undefined control sequence \\bad',
            diagnostics: [
              { line: 3, message: 'Undefined control sequence', severity: 'error' },
            ],
            page_count: 1,
            page_overflow: false,
            document_type: 'resume',
            language: 'en',
          },
        });
        onEvent({ event: 'done', data: { success: false } });
      });

    const compileSpy = vi
      .spyOn(api, 'compileLatex')
      .mockResolvedValueOnce({
        artifact_id: 'art-recomp',
        success: true,
        pdf_path: 'output/r.pdf',
        tex_path: 'output/r.tex',
        sanitized_latex: '\\documentclass{article}\n\\begin{document}\nOK\n\\end{document}',
        log_output: '',
        diagnostics: [],
        page_count: 1,
        page_overflow: false,
      })
      .mockRejectedValueOnce(new Error('pdflatex crashed'));

    const fixSpy = vi.spyOn(api, 'fixLatex').mockResolvedValueOnce({
      latex_code: '\\documentclass{article}\n\\begin{document}\nStill bad\n\\end{document}',
      compile_result: {
        artifact_id: 'art-fixed',
        success: false,
        pdf_path: 'output/r.pdf',
        tex_path: 'output/r.tex',
        sanitized_latex:
          '\\documentclass{article}\n\\begin{document}\nStill bad\n\\end{document}',
        log_output: '! Err',
        diagnostics: [{ line: 3, message: 'Err', severity: 'error' }],
        page_count: 1,
        page_overflow: false,
      },
    });

    vi.spyOn(api, 'saveDocument').mockRejectedValueOnce(
      new Error('MongoDB unreachable'),
    );

    render(<App api={api} initialView="studio" />);
    await user.type(screen.getByLabelText(/Job Title/i), 'Systems Engineer');
    await user.type(screen.getByLabelText(/Company/i), 'Stripe');
    await user.type(screen.getByLabelText(/Country/i), 'US');
    await user.type(
      screen.getByLabelText(/Job Description & Context/i),
      'Build distributed C++ services.',
    );

    // Run with clarification -> Skip & Generate; Stage 2 fails, leaving the blueprint
    await user.click(screen.getByRole('button', { name: /^Generate Resume$/i }));
    await user.click(
      await screen.findByRole('button', { name: /Skip & Generate/i }),
    );

    // Edit raw blueprint then generate LaTeX (fails first on paid, succeeds on Free Tier retry)
    const editRawBtn = await screen.findByRole('button', { name: /Edit Raw/i });
    await user.click(editRawBtn);
    const bpEditor = screen.getByLabelText('Reasoner blueprint editor');
    fireEvent.change(bpEditor, { target: { value: '# Edited Blueprint' } });

    await user.click(
      screen.getByRole('button', { name: /Generate LaTeX from Blueprint/i }),
    );
    const retryFreeBtn = await screen.findByRole('button', {
      name: /Retry with Gemini Free Tier/i,
    });
    await user.click(retryFreeBtn);
    await waitFor(() => {
      expect(stage2Spy).toHaveBeenCalledTimes(2);
    });
    expect(stage2Spy.mock.calls[1][0].gemini_tier).toBe('free');

    // Click diagnostic line jump & switch layout to Editor only
    const jumpBtn = await screen.findByRole('button', { name: /L3/i });
    await user.click(jumpBtn);
    await user.click(screen.getByRole('button', { name: 'Editor only' }));

    // Edit AI repair instructions -> Fix with AI inherits sticky Free Tier automatically
    const fixInput = screen.getByLabelText('AI repair instructions');
    fireEvent.change(fixInput, { target: { value: 'Fix line 3' } });
    await user.click(
      screen.getByRole('button', { name: /Fix with AI & Recompile/i }),
    );
    await waitFor(() => {
      expect(fixSpy).toHaveBeenCalledTimes(1);
    });
    expect(fixSpy.mock.calls[0][0].gemini_tier).toBe('free');

    // Manual Recompile success then error
    await user.click(screen.getByRole('button', { name: /^Recompile$/i }));
    await waitFor(() => {
      expect(compileSpy).toHaveBeenCalledTimes(1);
    });
    await user.click(screen.getByRole('button', { name: /^Recompile$/i }));
    await screen.findByText(/pdflatex crashed/i);

    // Save & Publish error
    await user.click(screen.getByRole('button', { name: /Save & Publish/i }));
    await screen.findByText(/MongoDB unreachable/i);

    // Local Export cancel and failure via Tauri
    const invokeMock = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce('/tmp/out');
    (window as Window & { __TAURI_INTERNALS__?: { invoke: typeof invokeMock } })
      .__TAURI_INTERNALS__ = { invoke: invokeMock };
    vi.spyOn(api, 'exportArtifactsToFolder').mockRejectedValueOnce(
      new Error('Disk full'),
    );
    try {
      await user.click(screen.getByRole('button', { name: /^Export PDF$/i }));
      await screen.findByText(/Local PDF export cancelled/i);
      await user.click(screen.getByRole('button', { name: /^Export PDF$/i }));
      await screen.findByText(/Disk full/i);
    } finally {
      delete (window as Window & { __TAURI_INTERNALS__?: unknown })
        .__TAURI_INTERNALS__;
    }
  });

  it('covers attachment extraction failures at Generate, chip retries, Free-Tier retries, and offline health errors', async () => {
    const user = userEvent.setup();
    const api = createMockApi({
      gemini_free_configured: true,
      gemini_free_model: 'gemini-3.5-flash-lite',
    });

    const extractImgSpy = vi
      .spyOn(api, 'extractJdFromImages')
      .mockRejectedValueOnce(new Error('429 monthly spending cap exceeded'))
      .mockResolvedValueOnce({
        job_description: 'Screenshot JD body',
        role: 'Firmware Engineer',
        company: 'Safran',
        country: 'France',
        content_type: 'company_info',
      });
    const extractPdfSpy = vi
      .spyOn(api, 'extractTextFromFile')
      .mockRejectedValueOnce(new Error('Corrupt PDF'))
      .mockResolvedValueOnce({ filename: 'bad.pdf', text: '  ', char_count: 0 });
    const streamSpy = vi.spyOn(api, 'streamPipeline').mockResolvedValue(undefined);

    render(<App api={api} initialView="studio" />);
    const fileInput = screen.getByLabelText(/Attach job description files, PDFs, or screenshots/i);
    const generate = () => screen.getByRole('button', { name: 'Generate Resume' });

    // 1. A screenshot fails on the paid tier at Generate -> Retry with Free Tier
    fireEvent.change(fileInput, {
      target: { files: [new File(['png'], 'offer.png', { type: 'image/png' })] },
    });
    expect(extractImgSpy).not.toHaveBeenCalled();
    await user.click(generate());
    const retryFree = await screen.findByRole('button', { name: /Retry with Gemini Free Tier/i });
    expect(screen.getByTitle('offer.png — 429 monthly spending cap exceeded')).toBeInTheDocument();
    expect(streamSpy).not.toHaveBeenCalled();
    await user.click(retryFree);
    await waitFor(() => expect(streamSpy).toHaveBeenCalledTimes(1));
    expect(extractImgSpy.mock.calls[1][0].gemini_tier).toBe('free');
    expect(screen.getByLabelText(/Job Title/i)).toHaveValue('Firmware Engineer');
    expect(screen.getByLabelText(/Job Description & Context/i)).toHaveValue('');
    expect(streamSpy.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        job_description: '[Company Info]\nScreenshot JD body',
        gemini_tier: 'free',
      }),
    );
    expect(screen.getByTitle('offer.png — Added to context')).toBeInTheDocument();

    // 2. A PDF that cannot be read stops the run; its chip offers Retry.
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.change(fileInput, {
      target: { files: [new File(['%PDF-1.4'], 'bad.pdf', { type: 'application/pdf' })] },
    });
    await user.click(generate());
    expect(
      await screen.findByText(/Could not read 'bad.pdf': Corrupt PDF Retry or remove them/),
    ).toBeInTheDocument();
    expect(extractImgSpy).toHaveBeenCalledTimes(2);
    expect(streamSpy).toHaveBeenCalledTimes(1);

    // 2b. Retrying finds no selectable text, which is reported as well.
    await user.click(screen.getByRole('button', { name: 'Retry bad.pdf' }));
    expect(screen.getByTitle(/^bad.pdf — PDF/)).toHaveAttribute('data-status', 'attached');
    await user.click(generate());
    expect(await screen.findByTitle('bad.pdf — No text found')).toBeInTheDocument();
    expect(extractPdfSpy).toHaveBeenCalledTimes(2);

    // 3. Dismissing it lets the run go ahead with the context already read.
    await user.click(screen.getByRole('button', { name: 'Dismiss bad.pdf' }));
    await user.click(generate());
    await waitFor(() => expect(streamSpy).toHaveBeenCalledTimes(2));
    expect(streamSpy.mock.calls[1][0].job_description).toBe('[Company Info]\nScreenshot JD body');

    // 4. Offline health check branch
    vi.spyOn(api, 'fetchHealth').mockRejectedValueOnce(new Error('Backend down'));
    streamSpy.mockRejectedValueOnce(new Error('Network dropped'));
    await waitFor(() => expect(generate()).toBeEnabled());
    await user.click(generate());
    await screen.findByText(/Network dropped/i);
  });

  it('covers baseline Stage 1 batch draft, Stage 2 batch error + Free-Tier retry, batch fix partial issue, and non-Cloudinary save', async () => {
    const user = userEvent.setup();
    const api = createMockApi({
      gemini_free_configured: true,
      gemini_free_model: 'gemini-3.5-flash-lite',
    });

    const blueprintFor = (lang: 'en' | 'fr'): BlueprintResponse => ({
      professional_id: 'prof-1',
      blueprint: `Blueprint ${lang}`,
      resolved_role: 'generalist-online-resume',
      job_description_used: '',
      language: lang,
      strategy: 'generalist_online_resume',
      document_type: 'resume',
      strategy_resolution: {
        strategy: 'generalist_online_resume',
        cultural_standard: lang === 'en' ? 'anglo_saxon' : 'continental',
        resolved_language: lang,
        company_type: 'unknown',
        origin_country: '',
        rationale: `Baseline ${lang}`,
        company_summary: '',
        engineering_focus: '',
        sources: [],
        corpus_precedent: '',
      },
    });
    const pipelineSpy = vi
      .spyOn(api, 'streamPipeline')
      .mockRejectedValueOnce(new Error('429 monthly spending cap exceeded'))
      .mockImplementationOnce(async (_payload, onEvent) => {
        onEvent({ event: 'blueprint', data: blueprintFor('en') });
        onEvent({ event: 'blueprint', data: blueprintFor('fr') });
        onEvent({ event: 'error', data: { message: 'Stage 2 writer timed out.' } });
      });

    const streamLatexSpy = vi
      .spyOn(api, 'streamGenerateLatex')
      .mockImplementation(async (req, onEvent) => {
        onEvent({
          event: 'latex',
          data: {
            document_type: 'resume',
            language: req.language,
            latex_code: `\\documentclass{article}\\begin{document}${req.language}\\end{document}`,
          },
        });
        onEvent({
          event: 'compiled',
          data: {
            artifact_id: `art-${req.language}`,
            success: true,
            pdf_path: `output/${req.language}.pdf`,
            tex_path: `output/${req.language}.tex`,
            sanitized_latex: `\\documentclass{article}\\begin{document}${req.language}\\end{document}`,
            log_output: '',
            diagnostics: [],
            page_count: 2,
            page_overflow: true,
            max_pages: 1,
            document_type: 'resume',
            language: req.language,
          },
        });
        onEvent({ event: 'done', data: { success: true } });
      });

    const fixLatexSpy = vi.spyOn(api, 'fixLatex').mockResolvedValue({
      latex_code: '\\documentclass{article}\\begin{document}Still 2p\\end{document}',
      compile_result: {
        artifact_id: 'art-still-2p',
        success: true,
        pdf_path: 'output/still.pdf',
        tex_path: 'output/still.tex',
        sanitized_latex:
          '\\documentclass{article}\\begin{document}Still 2p\\end{document}',
        log_output: '',
        diagnostics: [],
        page_count: 2,
        page_overflow: true,
        max_pages: 1,
      },
    });

    vi.spyOn(api, 'saveDocument')
      .mockRejectedValueOnce(new Error('Save batch timeout'))
      .mockResolvedValue({
        record_id: 'local-rec-1',
        pdf_url: 'output/local.pdf',
        uploaded_to_cloudinary: false,
        portfolio_deploy_triggered: false,
      });

    render(<App api={api} initialView="studio" />);
    await user.click(screen.getByRole('button', { name: /Baseline CVs/i }));
    // Unselect PT-BR so only EN + FR remain
    await user.click(screen.getByRole('button', { name: 'PT-BR' }));

    // Pipeline fails on paid -> Free Tier retry drafts EN + FR blueprints, then Stage 2 fails
    await user.click(
      screen.getByRole('button', { name: /^Generate Generalist Resumes \(EN, FR\)$/i }),
    );
    await user.click(
      await screen.findByRole('button', { name: /Retry with Gemini Free Tier/i }),
    );
    await waitFor(() => {
      expect(pipelineSpy).toHaveBeenCalledTimes(2);
    });
    expect(pipelineSpy.mock.calls[1][0]).toEqual(
      expect.objectContaining({ provider: 'gemini', gemini_tier: 'free' }),
    );
    expect(await screen.findByText(/Stage 2 writer timed out/i)).toBeInTheDocument();

    // Generate All LaTeX inherits sticky Gemini Free Tier automatically without snapping back to Paid
    await user.click(
      screen.getByRole('button', { name: /Generate All LaTeX \(2\)/i }),
    );
    const batchFixBtn = await screen.findByTestId('batch-fix-ai-toolbar-button');
    expect(streamLatexSpy).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'gemini', gemini_tier: 'free' }),
      expect.any(Function),
      expect.anything(),
    );

    // Batch fix via toolbar button also stays on Gemini Free Tier -> partial issue notice
    await user.click(batchFixBtn);
    await screen.findByText(/still need attention/i);
    expect(fixLatexSpy).toHaveBeenCalledWith(
      expect.objectContaining({ provider: 'gemini', gemini_tier: 'free' }),
      expect.anything(),
    );

    // Save All -> fails once -> succeeds with uploaded_to_cloudinary: false
    await user.click(screen.getByRole('button', { name: /Save All \(2\)/i }));
    await screen.findByText(/Save batch timeout/i);
    await user.click(screen.getByRole('button', { name: /Save All \(2\)/i }));
    const banner = await screen.findByTestId('batch-save-banner');
    expect(banner).toHaveTextContent(/local-rec-1/);
  });

  it('keeps Gemini Free Tier active on Fix with AI and escalates Free Tier failure to Local Mode', async () => {
    const user = userEvent.setup();
    const api = createMockApi({
      gemini_free_configured: true,
      gemini_free_model: 'gemini-3.5-flash-lite',
    });
    vi.spyOn(api, 'checkClarifications').mockResolvedValue({ questions: [] });

    const streamSpy = vi
      .spyOn(api, 'streamPipeline')
      .mockImplementationOnce(async (_req, onEvent) => {
        onEvent({
          event: 'error',
          data: { message: '429 RESOURCE_EXHAUSTED monthly spending cap exceeded' },
        });
      })
      .mockImplementationOnce(async (req, onEvent) => {
        expect(req.gemini_tier).toBe('free');
        onEvent({
          event: 'latex',
          data: {
            document_type: 'resume',
            language: 'en',
            latex_code: '\\documentclass{article}\\begin{document}Broken\\end{document}',
          },
        });
        onEvent({
          event: 'compiled',
          data: {
            artifact_id: 'art-broken',
            success: false,
            pdf_path: '',
            tex_path: 'output/broken.tex',
            sanitized_latex:
              '\\documentclass{article}\\begin{document}Broken\\end{document}',
            log_output: '! Undefined control sequence.',
            diagnostics: [
              { message: 'Undefined control sequence.', line: 1, severity: 'error' },
            ],
            page_count: null,
            page_overflow: false,
            max_pages: 1,
            document_type: 'resume',
            language: 'en',
          },
        });
        onEvent({
          event: 'done',
          data: { success: false, document_types: ['resume'], languages: ['en'] },
        });
      });

    const fixSpy = vi
      .spyOn(api, 'fixLatex')
      .mockRejectedValueOnce(
        new Error('503 UNAVAILABLE This model is currently experiencing high demand.'),
      )
      .mockResolvedValueOnce({
        latex_code: '\\documentclass{article}\\begin{document}Fixed\\end{document}',
        compile_result: {
          artifact_id: 'art-fixed',
          success: true,
          pdf_path: 'output/fixed.pdf',
          tex_path: 'output/fixed.tex',
          sanitized_latex:
            '\\documentclass{article}\\begin{document}Fixed\\end{document}',
          log_output: '',
          diagnostics: [],
          page_count: 1,
          page_overflow: false,
          max_pages: 1,
        },
      });

    render(<App api={api} initialView="studio" />);
    await user.type(screen.getByLabelText(/Job Title/i), 'Quant Analyst');
    await user.type(screen.getByLabelText(/Company/i), 'JPMorganChase');
    await user.type(screen.getByLabelText(/Country/i), 'France');
    await user.type(
      screen.getByLabelText(/Job Description & Context/i),
      'Quantitative Risk Analyst Python C++.',
    );

    await user.click(
      screen.getByRole('button', { name: /^Generate Resume$/i }),
    );
    await user.click(
      await screen.findByRole('button', { name: /Retry with Gemini Free Tier/i }),
    );
    await waitFor(() => {
      expect(streamSpy).toHaveBeenCalledTimes(2);
    });

    // Click Fix with AI & Recompile -> stays on Gemini Free Tier (not Paid!)
    await user.click(
      await screen.findByRole('button', { name: /Fix with AI & Recompile/i }),
    );
    await screen.findByText(/Gemini Free Tier Retry Failed/i);
    expect(fixSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ provider: 'gemini', gemini_tier: 'free' }),
      expect.anything(),
    );
    expect(
      screen.queryByRole('button', { name: /Retry with Gemini Free Tier/i }),
    ).not.toBeInTheDocument();

    // Escalate to Local Mode via banner button
    await user.click(
      screen.getByRole('button', { name: /Retry in Local Mode/i }),
    );
    await waitFor(() => {
      expect(fixSpy).toHaveBeenCalledTimes(2);
    });
    expect(fixSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ provider: 'ollama' }),
      expect.anything(),
    );
  });

  it('boots on Main Menu, navigates to Document Studio and Career Database, and preserves Studio state', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    render(<App api={api} />);

    // Default Phase 2 landing view is Main Menu with live MongoDB summary counts
    // and hides the AI-only Cloud | Local execution mode switcher
    expect(await screen.findByTestId('main-menu-home')).toBeInTheDocument();
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText(/15 projects • 7 exp • 51 skills/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('group', { name: /Execution mode/i }),
    ).not.toBeInTheDocument();
    // The view switcher sits in the centered middle column of a 1fr|auto|1fr
    // grid, so it stays centered with or without the Cloud | Local switcher.
    expect(screen.getByTestId('studio-header')).toHaveClass(
      'grid',
      'grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]',
    );
    expect(screen.getByRole('navigation', { name: /Primary app navigation/i })).toHaveClass(
      'col-start-2',
      'justify-self-center',
    );

    // Launch Document Studio -> Cloud | Local switcher becomes visible, type into Job Title
    await user.click(screen.getByRole('button', { name: /Launch Document Studio/i }));
    expect(
      screen.getByRole('group', { name: /Execution mode/i }),
    ).toBeInTheDocument();
    const roleInput = screen.getByLabelText(/Job Title/i);
    await user.type(roleInput, 'Embedded Firmware Engineer');

    // Switch to Career Database via header navigation -> Cloud | Local switcher hidden again
    await user.click(screen.getByRole('button', { name: /Career Database/i }));
    await screen.findByText(/Profile Core & Identity/i);
    expect(
      screen.queryByRole('group', { name: /Execution mode/i }),
    ).not.toBeInTheDocument();

    // Return to Main Menu -> click Projects quick card -> jumps straight to Projects section
    await user.click(screen.getByRole('button', { name: /Main Menu/i }));
    await screen.findByTestId('main-menu-home');
    await user.click(screen.getByRole('button', { name: /^Projects/i }));
    await screen.findByRole('heading', { name: /Projects \(0\)/i });

    // Return to Document Studio -> previously typed form state is preserved in memory!
    await user.click(screen.getByRole('button', { name: /Open Document Studio/i }));
    expect(screen.getByLabelText(/Job Title/i)).toHaveValue(
      'Embedded Firmware Engineer',
    );
  });

  it('reopens the Career Database on the section that was last open', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    render(<App api={api} initialView="home" />);

    await user.click(screen.getByRole('button', { name: /^Career Database$/i }));
    const sections = () => screen.findByRole('navigation', { name: 'Database sections' });
    expect(within(await sections()).getByRole('button', { name: 'Profile Core' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await user.click(within(await sections()).getByRole('button', { name: /^Projects/ }));

    for (const away of [/^Document Studio$/i, /^Main Menu$/i]) {
      await user.click(screen.getByRole('button', { name: away }));
      await user.click(screen.getByRole('button', { name: /^Career Database$/i }));
      expect(within(await sections()).getByRole('button', { name: /^Projects/ })).toHaveAttribute(
        'aria-current',
        'page',
      );
    }
  });

  it('keeps drafted Career Intake notes when switching to the Studio or Career Database and back', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    render(<App api={api} />);
    await screen.findByTestId('main-menu-home');

    // The hidden intake view is mounted but out of the accessibility tree.
    expect(screen.getByTestId('intake-view-container')).not.toBeVisible();

    await user.click(screen.getByRole('button', { name: /^Career Intake$/i }));
    expect(screen.getByTestId('intake-view-container')).toBeVisible();
    const notes = screen.getByLabelText(/Career Update Notes/i);
    await user.type(notes, 'Won 2nd place at the Paris Quant Hackathon.');

    await user.click(screen.getByRole('button', { name: /Document Studio/i }));
    expect(screen.getByLabelText(/Career Update Notes/i)).not.toBeVisible();
    await user.click(screen.getByRole('button', { name: /^Career Database$/i }));
    await screen.findByText(/Profile Core & Identity/i);

    await user.click(screen.getByRole('button', { name: /^Career Intake$/i }));
    expect(screen.getByLabelText(/Career Update Notes/i)).toHaveValue(
      'Won 2nd place at the Paris Quant Hackathon.',
    );
  });

  it('jumps from Career Database baseline rebuild prompt directly into preconfigured Studio Baseline mode', async () => {
    const user = userEvent.setup();
    const api = createMockApi();
    vi.spyOn(api, 'createProfileSectionItem').mockResolvedValue({
      section: 'projects',
      item_id: 'proj-new',
      item: {
        _id: 'proj-new',
        name: { en: 'Deterministic LaTeX Engine' },
      },
      profile: {
        _id: 'prof-1',
        name: 'Ada Lovelace',
        contact: {
          email: 'ada@example.com',
          phone: '+33 6 00 00 00 00',
          website: 'https://ada.dev',
          linkedin: 'https://linkedin.com/in/ada',
          github: 'https://github.com/ada',
        },
        location: { en: 'Paris Area, France' },
        metadata: { profilePicturePath: 'ProfilePhoto.jpg', defaultLanguage: 'en' },
        i18n_strings: { tagline: { en: 'Engineer' }, about: { en: 'Bio.' } },
        focusAreas: [],
        skills: [],
        languages: [],
        experiences: [],
        education: [],
        projects: [
          {
            _id: 'proj-new',
            url: 'https://github.com/ada/latex-engine',
            timeline: { startDate: '2026-12', endDate: '2026-12' },
            metadata: { showOnWebsite: true, priorityScore: 10 },
            name: { en: 'Deterministic LaTeX Engine' },
            briefDescription: { en: 'Zero-LLM Master CV assembly.' },
            detailedDescription: { en: ['Compiles cleanly in under 10ms.'] },
            techStackRefs: [],
          },
        ],
        volunteering: [],
        achievements: [],
        interests: [],
      },
      counts: {
        focusAreas: 0,
        skills: 0,
        languages: 0,
        experiences: 0,
        education: 0,
        projects: 1,
        volunteering: 0,
        achievements: 0,
        interests: 0,
        resumes: 0,
        coverLetters: 0,
      },
    });

    render(<App api={api} initialView="database" />);
    await user.click(await screen.findByRole('button', { name: /^Projects/i }));
    await user.click(screen.getByRole('button', { name: /Add Project/i }));
    const modal = await screen.findByTestId('section-item-modal');
    await user.click(
      within(modal).getByRole('button', { name: /Create Entry/i }),
    );
    const prompt = await screen.findByTestId('baseline-rebuild-prompt');
    await user.click(
      within(prompt).getByRole('button', { name: /Recreate Master CV/i }),
    );

    const baselineSelect = await screen.findByLabelText(/Baseline Document/i);
    expect(selectedValue(baselineSelect)).toBe('master_cv');
  });
});
