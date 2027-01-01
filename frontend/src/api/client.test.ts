import { describe, expect, it, vi } from 'vitest';
import { ApiError, StudioApiClient, extractSseFrames } from './client';
import type { StreamEvent } from './types';

describe('extractSseFrames', () => {
  it('parses complete multi-event SSE chunks and keeps trailing partial frames', () => {
    const chunk1 =
      'event: status\ndata: {"stage":"reasoner","document_type":"resume","message":"Starting..."}\n\n' +
      'event: latex\ndata: {"document_type":"resume","latex_code":"\\\\documentclass{art';

    const first = extractSseFrames(chunk1);
    expect(first.events).toEqual([
      {
        event: 'status',
        data: {
          stage: 'reasoner',
          document_type: 'resume',
          message: 'Starting...',
        },
      },
    ]);
    expect(first.remainder).toContain('event: latex');

    const chunk2 = `${first.remainder}icle}"}\n\n`;
    const second = extractSseFrames(chunk2);
    expect(second.events).toEqual([
      {
        event: 'latex',
        data: {
          document_type: 'resume',
          latex_code: '\\documentclass{article}',
        },
      },
    ]);
    expect(second.remainder).toBe('');
  });

  it('ignores SSE comment keepalive frames cleanly', () => {
    const parsed = extractSseFrames(
      ': keepalive\n\nevent: status\ndata: {"stage":"coder","message":"Generating..."}\n\n: keepalive\n\n',
    );
    expect(parsed.events).toEqual([
      {
        event: 'status',
        data: { stage: 'coder', message: 'Generating...' },
      },
    ]);
    expect(parsed.remainder).toBe('');
  });
});

describe('StudioApiClient', () => {
  it('builds safe artifact PDF URLs and handles non-OK JSON errors', async () => {
    const client = new StudioApiClient('http://127.0.0.1:8000/');
    expect(client.getArtifactPdfUrl('abc123')).toBe(
      'http://127.0.0.1:8000/api/artifacts/abc123/pdf',
    );

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ detail: 'Profile missing' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      client.generateLatex({
        blueprint: '# Blueprint',
        document_type: 'resume',
        language: 'en',
        strategy: 'targeted_resume',
        role: 'Engineer',
        company: 'acme',
        country: 'france',
        compile_pdf: false,
      }),
    ).rejects.toMatchObject({
      name: ApiError.name,
      status: 404,
      message: 'Profile missing',
    });

    vi.unstubAllGlobals();
  });

  it('reports structured error details by their message', async () => {
    const client = new StudioApiClient('http://127.0.0.1:8000');
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            detail: { code: 'website_project_limit', message: 'The website shows at most 6 projects.' },
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    await expect(
      client.createProfileSectionItem('projects', {}, { hideOnWebsite: [] }),
    ).rejects.toMatchObject({ status: 409, message: 'The website shows at most 6 projects.' });
    vi.unstubAllGlobals();
  });

  it('calls POST /api/strategy/resolve and parses strategy resolution response', async () => {
    const mockResolution = {
      strategy: 'targeted_resume',
      cultural_standard: 'anglo_saxon',
      resolved_language: 'en',
      company_type: 'multinational',
      origin_country: 'US',
      rationale: 'Stripe follows the Anglo-Saxon standard.',
      company_summary: 'Stripe is an Irish-American financial services firm.',
      engineering_focus: 'Distributed payment APIs.',
      sources: ['https://en.wikipedia.org/wiki/Stripe,_Inc.'],
      corpus_precedent: '',
    };

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify(mockResolution), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const client = new StudioApiClient('http://127.0.0.1:8000');
    const result = await client.resolveStrategy({
      company: 'Stripe',
      role: 'Backend Engineer',
      country: 'France',
      language: 'en',
    });

    expect(result).toEqual(mockResolution);
    vi.unstubAllGlobals();
  });

  it('has a company looked up again', async () => {
    const fetchSpy = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('{"company":"Stripe"}', { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);

    await new StudioApiClient('http://127.0.0.1:8000').lookUpCompanyAgain('Stripe');

    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('http://127.0.0.1:8000/api/companies/look-up-again');
    expect(init).toMatchObject({ method: 'POST', body: '{"company":"Stripe"}' });
    vi.unstubAllGlobals();
  });

  it('calls POST /api/jd/extract-image and parses screenshot extraction response', async () => {
    const extracted = {
      job_description: 'Embedded C++ engineer in Paris.',
      role: 'Embedded C++ Engineer',
      company: 'Mistral AI',
      country: 'France',
    };

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify(extracted), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const client = new StudioApiClient('http://127.0.0.1:8000');
    const result = await client.extractJdFromImages({
      images: ['data:image/png;base64,iVBORw0KGgo='],
    });

    expect(result).toEqual(extracted);
    vi.unstubAllGlobals();
  });

  it('has one link read, which can be stopped', async () => {
    const page = { url: 'https://a.example', title: 'A', quote: '[Page: ...' };
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(page), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: 'This page asks for a login.' }), { status: 422 }),
      );
    vi.stubGlobal('fetch', mockFetch);
    const client = new StudioApiClient('http://127.0.0.1:8000');
    const { signal } = new AbortController();
    expect(await client.readLink('https://a.example', signal)).toEqual(page);
    expect(mockFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:8000/api/links/read',
      expect.objectContaining({ body: '{"url":"https://a.example"}', signal }),
    );
    await expect(client.readLink('https://a.example')).rejects.toThrow(
      /^This page asks for a login\.$/,
    );
    vi.unstubAllGlobals();
  });

  it('shows what is wrong with a typed value without the name of its field', async () => {
    const detail = [
      { type: 'entered_value', loc: ['body', 'contact', 'email'], msg: 'Enter a complete email.' },
      { type: 'missing', loc: ['body', 'name'], msg: 'Field required' },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ detail }), { status: 422 }),
      ),
    );
    await expect(
      new StudioApiClient('http://127.0.0.1:8000').updateProfileCore(
        {} as Parameters<StudioApiClient['updateProfileCore']>[0],
      ),
    ).rejects.toThrow(/^Enter a complete email\. \| body\.name: Field required$/);
    vi.unstubAllGlobals();
  });

  it('formats FastAPI 422 validation arrays into readable text instead of raw JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            detail: [
              {
                type: 'literal_error',
                loc: ['body', 'strategy'],
                msg: 'Input should be targeted_resume',
              },
            ],
          }),
          { status: 422, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    const client = new StudioApiClient('http://127.0.0.1:8000');
    await expect(
      client.generateLatex({
        blueprint: '# Blueprint',
        document_type: 'resume',
        language: 'en',
        strategy: 'targeted_resume',
        role: 'Engineer',
        company: 'Acme',
        country: 'France',
        compile_pdf: false,
      }),
    ).rejects.toThrow(/body\.strategy: Input should be targeted_resume/);

    vi.unstubAllGlobals();
  });

  it('streams SSE strategy and dual-document events incrementally through streamPipeline', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'event: strategy\ndata: {"strategy":"targeted_resume","cultural_standard":"continental","resolved_language":"fr","company_type":"multinational","origin_country":"France","rationale":"French firm.","company_summary":"Thales Group.","engineering_focus":"","sources":[],"corpus_precedent":""}\n\n',
          ),
        );
        controller.enqueue(
          encoder.encode(
            'event: done\ndata: {"success":true,"document_types":["resume","cover_letter"]}\n\n',
          ),
        );
        controller.close();
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      ),
    );

    const client = new StudioApiClient('http://127.0.0.1:8000');
    const received: StreamEvent[] = [];
    await client.streamPipeline(
      {
        document_type: 'resume',
        document_mode: 'both',
        language: 'fr',
        strategy: 'auto',
        company: 'Thales',
        country: 'France',
        job_description: 'Embedded systems role',
      },
      (evt) => received.push(evt),
    );

    expect(received).toEqual([
      {
        event: 'strategy',
        data: {
          strategy: 'targeted_resume',
          cultural_standard: 'continental',
          resolved_language: 'fr',
          company_type: 'multinational',
          origin_country: 'France',
          rationale: 'French firm.',
          company_summary: 'Thales Group.',
          engineering_focus: '',
          sources: [],
          corpus_precedent: '',
        },
      },
      {
        event: 'done',
        data: { success: true, document_types: ['resume', 'cover_letter'] },
      },
    ]);

    vi.unstubAllGlobals();
  });

  it('streams Stage 2 LaTeX generation via streamGenerateLatex and enriches opaque Load failed errors', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(': keepalive\n\n'));
        controller.enqueue(
          encoder.encode(
            'event: latex\ndata: {"document_type":"resume","language":"fr","latex_code":"\\\\documentclass{article}"}\n\n',
          ),
        );
        controller.enqueue(
          encoder.encode('event: done\ndata: {"success":true}\n\n'),
        );
        controller.close();
      },
    });

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' },
        }),
      ),
    );

    const client = new StudioApiClient('http://127.0.0.1:8000');
    const received: StreamEvent[] = [];
    await client.streamGenerateLatex(
      {
        blueprint: '[TARGET MATCH] Data Science',
        document_type: 'resume',
        language: 'fr',
        strategy: 'targeted_resume',
        role: 'Stage - Data Scientist H/F',
        company: 'BNP Paribas',
        country: 'France',
        cultural_standard: 'continental',
        compile_pdf: true,
      },
      (evt) => received.push(evt),
    );

    expect(received).toEqual([
      {
        event: 'latex',
        data: {
          document_type: 'resume',
          language: 'fr',
          latex_code: '\\documentclass{article}',
        },
      },
      {
        event: 'done',
        data: { success: true },
      },
    ]);

    // Opaque WebKitGTK 'Load failed' TypeError gets enriched with endpoint and hint
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Load failed')),
    );
    await expect(
      client.generateLatex({
        blueprint: 'Test',
        document_type: 'resume',
        language: 'fr',
        strategy: 'targeted_resume',
        role: 'Role',
        company: 'BNP Paribas',
        country: 'France',
        compile_pdf: true,
      }),
    ).rejects.toThrow(/POST \/api\/pipeline\/latex.*Load failed/i);

    vi.unstubAllGlobals();
  });

  it('falls back from 404 /api/pipeline/latex/stream to POST /api/pipeline/latex', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ detail: 'Not Found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            latex_code: '\\documentclass{article}\\begin{document}OK\\end{document}',
            compile_result: {
              artifact_id: 'art-fallback',
              success: true,
              pdf_path: 'output/cover-letters/en/cl.pdf',
              tex_path: 'output/cover-letters/en/cl.tex',
              sanitized_latex:
                '\\documentclass{article}\\begin{document}OK\\end{document}',
              log_output: 'OK',
              diagnostics: [],
              page_count: 1,
              page_overflow: false,
            },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const client = new StudioApiClient('http://127.0.0.1:8000');
    const received: StreamEvent[] = [];
    await client.streamGenerateLatex(
      {
        blueprint: 'Cover Letter Blueprint',
        document_type: 'cover_letter',
        language: 'en',
        strategy: 'targeted_resume',
        role: 'Quant Analyst',
        company: 'JPMorganChase',
        country: 'France',
        compile_pdf: true,
      },
      (evt) => received.push(evt),
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(received.map((e) => e.event)).toEqual(['latex', 'compiled', 'done']);
    vi.unstubAllGlobals();
  });

  it('covers all remaining REST endpoints, error formats, AbortError, and non-stream SSE bodies', async () => {
    const client = new StudioApiClient('http://127.0.0.1:8000');
    expect(client.getArtifactPdfUrl('a/b', true)).toBe(
      'http://127.0.0.1:8000/api/artifacts/a%2Fb/pdf?download=true',
    );

    // Non-JSON text error body + stale-backend 404 hint
    const staleResp = new Response('plain error text', { status: 404 });
    Object.defineProperty(staleResp, 'url', {
      value: 'http://127.0.0.1:8000/api/jd/extract-image',
    });
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(staleResp));
    await expect(client.extractJdFromImages({ images: ['x'] })).rejects.toThrow(
      /plain error text.*Restart Career Architect/i,
    );

    // Object detail & mixed array detail formatting
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ detail: { code: 'E_CUSTOM' } }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    await expect(client.fetchHealth(undefined, false)).rejects.toThrow(/E_CUSTOM/);

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            detail: ['raw-item', { msg: 'missing field' }, { foo: 1 }],
          }),
          { status: 422, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    await expect(client.fetchHealth()).rejects.toThrow(
      /raw-item \| missing field \| \{"foo":1\}/,
    );

    // Empty error text falls back to HTTP status
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 502 })),
    );
    await expect(client.fetchHealth()).rejects.toThrow('HTTP 502');

    // AbortError propagates unwrapped without ApiError wrapping
    const abortErr = new Error('aborted');
    abortErr.name = 'AbortError';
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(abortErr));
    await expect(client.fetchHealth()).rejects.toBe(abortErr);
    await expect(
      client.checkClarifications({
        strategy: 'targeted_resume',
        company: 'Acme',
        country: 'France',
        job_description: 'JD',
      }),
    ).rejects.toBe(abortErr);

    // checkClarifications returns [] on 404 or network failure
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(new Response('not found', { status: 404 })),
    );
    expect(
      await client.checkClarifications({
        strategy: 'targeted_resume',
        company: 'Acme',
        country: 'France',
        job_description: 'JD',
      }),
    ).toEqual({ questions: [] });

    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockRejectedValue(new Error('offline')),
    );
    expect(
      await client.checkClarifications({
        strategy: 'targeted_resume',
        company: 'Acme',
        country: 'France',
        job_description: 'JD',
      }),
    ).toEqual({ questions: [] });

    // Happy paths for exportArtifactsToFolder, extractTextFromFile, compileLatex, fixLatex, saveDocument, checkClarifications
    const okJson = (body: unknown) =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(
          okJson({ destination_dir: '/tmp', saved_files: ['a.pdf'], count: 1 }),
        )
        .mockResolvedValueOnce(okJson({ questions: [] }))
        .mockResolvedValueOnce(
          okJson({ filename: 'jd.txt', text: 'Hello', chars: 5 }),
        )
        .mockResolvedValueOnce(
          okJson({
            success: true,
            pdf_path: 'a.pdf',
            tex_path: 'a.tex',
            sanitized_latex: 'tex',
            log_output: '',
            diagnostics: [],
            page_count: 1,
            page_overflow: false,
            artifact_id: 'art1',
          }),
        )
        .mockResolvedValueOnce(okJson({ latex_code: 'fixed', compile_result: null }))
        .mockResolvedValueOnce(
          okJson({
            record_id: 'rec-1',
            pdf_url: 'https://cdn.example/a.pdf',
            uploaded_to_cloudinary: true,
            portfolio_deploy_triggered: false,
          }),
        ),
    );

    expect(
      (
        await client.exportArtifactsToFolder({
          artifact_ids: ['a'],
          destination_dir: '/tmp',
        })
      ).count,
    ).toBe(1);
    expect(
      (
        await client.checkClarifications({
          strategy: 'targeted_resume',
          company: 'Acme',
          country: 'France',
          job_description: 'JD',
        })
      ).questions,
    ).toEqual([]);
    expect(
      (
        await client.extractTextFromFile({
          filename: 'jd.txt',
          content_base64: 'SGVsbG8=',
        })
      ).text,
    ).toBe('Hello');
    expect(
      (
        await client.compileLatex({
          latex_code: 'tex',
          document_type: 'resume',
          language: 'en',
          strategy: 'targeted_resume',
          role: 'Engineer',
          company: 'Acme',
          country: 'France',
        })
      ).success,
    ).toBe(true);
    expect(
      (
        await client.fixLatex({
          latex_code: 'tex',
          error_feedback: 'err',
          document_type: 'resume',
          language: 'en',
          strategy: 'targeted_resume',
          role: 'Engineer',
          company: 'Acme',
          country: 'France',
          page_count: 1,
          compile_pdf: true,
        })
      ).latex_code,
    ).toBe('fixed');
    expect(
      (
        await client.saveDocument({
          artifact_id: 'art1',
          document_type: 'resume',
          language: 'en',
          strategy: 'targeted_resume',
          role: 'Engineer',
          company: 'Acme',
          country: 'France',
          blueprint: 'BP',
          latex_code: 'tex',
          upload_to_cloudinary: true,
          trigger_portfolio_deploy: false,
        })
      ).record_id,
    ).toBe('rec-1');

    // streamSsePost: non-streaming response (body=null), trailing buffer without \n\n, and non-404 error rethrow
    const noBodyResp = new Response(
      'event: done\ndata: {"success":true}\n\n',
      { status: 200 },
    );
    Object.defineProperty(noBodyResp, 'body', { value: null });
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(noBodyResp));
    const noBodyEvents: StreamEvent[] = [];
    await client.streamPipeline(
      {
        document_type: 'resume',
        language: 'en',
        strategy: 'auto',
        company: 'Acme',
        country: 'France',
        job_description: 'JD',
      },
      (e) => noBodyEvents.push(e),
    );
    expect(noBodyEvents).toEqual([{ event: 'done', data: { success: true } }]);

    const encoder = new TextEncoder();
    const trailingStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('event: done\ndata: {"success":true}'),
        );
        controller.close();
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(new Response(trailingStream, { status: 200 })),
    );
    const trailingEvents: StreamEvent[] = [];
    await client.streamPipeline(
      {
        document_type: 'resume',
        language: 'en',
        strategy: 'auto',
        company: 'Acme',
        country: 'France',
        job_description: 'JD',
      },
      (e) => trailingEvents.push(e),
    );
    expect(trailingEvents).toEqual([{ event: 'done', data: { success: true } }]);

    // Non-404 error in streamGenerateLatex rethrows without calling generateLatex
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ detail: 'Rate limited' }), { status: 429 }),
      ),
    );
    await expect(
      client.streamGenerateLatex(
        {
          blueprint: 'BP',
          document_type: 'resume',
          language: 'en',
          strategy: 'targeted_resume',
          role: 'Eng',
          company: 'Acme',
          country: 'France',
          compile_pdf: true,
        },
        () => {},
      ),
    ).rejects.toThrow('Rate limited');

    vi.unstubAllGlobals();
  });

  it('looks up entries similar to a new one, optionally skipping the one being edited', async () => {
    const matches = [{ item_id: 'int-1', label: 'Chess', score: 1, identical: true }];
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify({ section: 'interests', matches }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', mockFetch);

    const client = new StudioApiClient('http://127.0.0.1:8000');
    const payload = { title: { en: 'Chess' } };
    await expect(client.findSimilarEntries('interests', payload)).resolves.toEqual({
      section: 'interests',
      matches,
    });
    await client.findSimilarEntries('interests', payload, { excludeId: 'int 1' });

    expect(mockFetch.mock.calls[0][0]).toBe(
      'http://127.0.0.1:8000/api/profile/sections/interests/similar',
    );
    expect(mockFetch.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify(payload),
    });
    expect(mockFetch.mock.calls[1][0]).toBe(
      'http://127.0.0.1:8000/api/profile/sections/interests/similar?exclude_id=int%201',
    );

    vi.unstubAllGlobals();
  });

  it('calls all Phase 2 profile CRUD, archive, and deploy endpoints', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', mockFetch);

    const client = new StudioApiClient('http://127.0.0.1:8000');
    await client.fetchProfile();
    await client.updateProfileCore({
      name: 'Ada',
      contact: { email: 'a@b.c', website: '', linkedin: '', github: '' },
      location: { en: 'Paris' },
      metadata: { profilePicturePath: '', defaultLanguage: 'en' },
      i18n_strings: { tagline: {}, about: {} },
    });
    await client.createProfileSectionItem('interests', { title: { en: 'Chess' } });
    await client.updateProfileSectionItem('interests', 'id-1', { title: { en: 'Go' } }, {
      hideOnWebsite: ['p 1', 'p2'],
    });
    await client.deleteProfileSectionItem('interests', 'id-1');
    await client.fetchArchivedDocuments();
    await client.deleteArchivedDocument('resumes', 'res-1');
    await client.deployPortfolio();
    await client.fetchEarlierResume();
    await client.fetchStartingResumes({ role: 'Quant', company: 'Acme', country: 'France' });
    await client.fetchStartingResumes({ role: '', company: 'Acme', country: '' });

    expect(mockFetch).toHaveBeenCalledTimes(11);
    // A country that is not chosen yet is left out: it is none of the list.
    const positions = mockFetch.mock.calls.slice(9).map(([address, request]) => {
      expect(address).toBe('http://127.0.0.1:8000/api/pipeline/starting-resumes');
      return JSON.parse(String(request?.body));
    });
    expect(positions).toEqual([
      { role: 'Quant', company: 'Acme', country: 'France' },
      { role: '', company: 'Acme' },
    ]);
    expect(mockFetch.mock.calls[8][0]).toBe('http://127.0.0.1:8000/api/profile/earlier-resume');
    expect(mockFetch.mock.calls[0][0]).toBe('http://127.0.0.1:8000/api/profile');
    expect(mockFetch.mock.calls[1][0]).toBe('http://127.0.0.1:8000/api/profile/core');
    expect(mockFetch.mock.calls[2][0]).toBe(
      'http://127.0.0.1:8000/api/profile/sections/interests',
    );
    expect(mockFetch.mock.calls[3][0]).toBe(
      'http://127.0.0.1:8000/api/profile/sections/interests/id-1?hide_on_website=p+1&hide_on_website=p2',
    );
    expect(mockFetch.mock.calls[4][1]?.method).toBe('DELETE');
    expect(mockFetch.mock.calls[5][0]).toBe(
      'http://127.0.0.1:8000/api/profile/documents',
    );
    expect(mockFetch.mock.calls[6][0]).toBe(
      'http://127.0.0.1:8000/api/profile/documents/resumes/res-1',
    );
    expect(mockFetch.mock.calls[7][0]).toBe(
      'http://127.0.0.1:8000/api/profile/deploy-portfolio',
    );
    expect(client.getArchivedDocumentPreviewUrl('resumes', 'res-1')).toBe(
      'http://127.0.0.1:8000/api/profile/documents/resumes/res-1/preview.png',
    );
    expect(client.getArchivedDocumentPdfUrl('resumes', 'res-1')).toBe(
      'http://127.0.0.1:8000/api/profile/documents/resumes/res-1/pdf',
    );
    expect(client.getArchivedDocumentOpenUrl('coverLetters', 'cl 1')).toBe(
      'http://127.0.0.1:8000/api/profile/documents/coverLetters/cl%201/open',
    );
    expect(client.getArchivedDocumentPdfUrl('coverLetters', 'cl 1', true)).toBe(
      'http://127.0.0.1:8000/api/profile/documents/coverLetters/cl%201/pdf?download=true',
    );

    vi.unstubAllGlobals();
  });

  it('calls Visual Media Manager and Career Intake endpoints with JSON payloads', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', mockFetch);

    const client = new StudioApiClient('http://127.0.0.1:8000/');
    await client.fetchMediaAssets();
    await client.uploadProfilePhoto({
      filename: 'me.png',
      content_base64: 'data:image/png;base64,AAAA',
    });
    await client.uploadSignature({
      filename: 'sig.pdf',
      content_base64: 'data:application/pdf;base64,AAAA',
    });
    await client.syncMediaAssets();
    await client.deleteMediaAsset('Signature.pdf');
    await client.saveMediaToFolder({ filenames: ['Signature.pdf'], destination_dir: '/home/ada' });
    await client.saveArchivedDocumentsToFolder({
      items: [{ collection: 'resumes', doc_id: 'res-1' }],
      destination_dir: '/home/ada',
    });
    await client.draftCareerIntake({
      notes: 'Won a hackathon',
      target_sections: ['projects', 'achievements'],
      images: [],
      files: [],
      provider: 'gemini',
    });
    await client.commitCareerIntake({
      section: 'projects',
      item: { name: { en: 'Engine' } },
      new_skills: [],
    });

    const calls = mockFetch.mock.calls.map(([url, init]) => [
      url,
      init?.method ?? 'GET',
    ]);
    expect(calls).toEqual([
      ['http://127.0.0.1:8000/api/media/assets', 'GET'],
      ['http://127.0.0.1:8000/api/media/profile-photo', 'POST'],
      ['http://127.0.0.1:8000/api/media/signature', 'POST'],
      ['http://127.0.0.1:8000/api/media/sync', 'POST'],
      ['http://127.0.0.1:8000/api/media/assets/Signature.pdf', 'DELETE'],
      ['http://127.0.0.1:8000/api/media/save-local', 'POST'],
      ['http://127.0.0.1:8000/api/profile/documents/save-local', 'POST'],
      ['http://127.0.0.1:8000/api/intake/draft', 'POST'],
      ['http://127.0.0.1:8000/api/intake/commit', 'POST'],
    ]);
    expect(JSON.parse(String(mockFetch.mock.calls[6][1]?.body))).toEqual({
      items: [{ collection: 'resumes', doc_id: 'res-1' }],
      destination_dir: '/home/ada',
    });
    expect(JSON.parse(String(mockFetch.mock.calls[7][1]?.body))).toMatchObject(
      { notes: 'Won a hackathon', provider: 'gemini' },
    );

    expect(client.getLocalMediaUrl('ProfilePhoto.jpg')).toBe(
      'http://127.0.0.1:8000/api/media/local/ProfilePhoto.jpg',
    );
    expect(client.getLocalMediaUrl('Signature.pdf', true, 3)).toBe(
      'http://127.0.0.1:8000/api/media/local/Signature.pdf?as_png=true&v=3',
    );
    expect(client.getLocalMediaUrl('Signature.pdf', false, 0, true)).toBe(
      'http://127.0.0.1:8000/api/media/local/Signature.pdf?download=true',
    );

    vi.unstubAllGlobals();
  });

  it('calls the GitHub profile sync endpoints', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', mockFetch);

    const client = new StudioApiClient('http://127.0.0.1:8000');
    await client.fetchGitHubStatus();
    await client.fetchGitHubRepositories();
    await client.fetchGitHubRepositoryBrief('PLLima', 'my repo');
    await client.fetchGitHubProfileReadme();
    await client.publishGitHubProfileReadme('# Hi');
    await client.updateGitHubRepository('PLLima', 'x', { description: 'New' });
    await client.suggestGitHubRepository('PLLima', 'x', { provider: 'gemini' });
    await client.draftLinkedInText({ section: 'profileCore' });
    await client.draftLinkedInPost({ section: 'projects', item_id: 'p1', locales: ['en'], notes: '' });
    await client.checkApplicationMatch('a/1', { provider: 'gemini' });

    expect(mockFetch.mock.calls.map(([url, init]) => [url, init?.method ?? 'GET'])).toEqual([
      ['http://127.0.0.1:8000/api/github/status', 'GET'],
      ['http://127.0.0.1:8000/api/github/repos', 'GET'],
      ['http://127.0.0.1:8000/api/github/repos/PLLima/my%20repo/brief', 'GET'],
      ['http://127.0.0.1:8000/api/github/profile-readme', 'GET'],
      ['http://127.0.0.1:8000/api/github/profile-readme', 'PUT'],
      ['http://127.0.0.1:8000/api/github/repos/PLLima/x', 'PATCH'],
      ['http://127.0.0.1:8000/api/github/repos/PLLima/x/suggestions', 'POST'],
      ['http://127.0.0.1:8000/api/linkedin/texts', 'POST'],
      ['http://127.0.0.1:8000/api/linkedin/posts', 'POST'],
      ['http://127.0.0.1:8000/api/applications/a%2F1/match', 'POST'],
    ]);
    expect(JSON.parse(String(mockFetch.mock.calls[4][1]?.body))).toEqual({ content: '# Hi' });
    expect(JSON.parse(String(mockFetch.mock.calls[5][1]?.body))).toEqual({ description: 'New' });
    expect(JSON.parse(String(mockFetch.mock.calls[6][1]?.body))).toEqual({ provider: 'gemini' });
    expect(JSON.parse(String(mockFetch.mock.calls[7][1]?.body))).toEqual({
      section: 'profileCore',
    });

    vi.unstubAllGlobals();
  });

  it('surfaces JSON errors returned by a failed SSE stream request', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>().mockResolvedValue(
        new Response(JSON.stringify({ detail: 'Stream refused' }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    const client = new StudioApiClient('http://127.0.0.1:8000');
    await expect(
      client.streamPipeline(
        {
          language: 'en',
          document_type: 'resume',
          strategy: 'targeted_resume',
          role: 'Engineer',
          company: 'Acme',
          country: 'France',
          job_description: 'Build things',
        },
        () => {},
      ),
    ).rejects.toThrow(/Stream refused/);
    vi.unstubAllGlobals();
  });
});
