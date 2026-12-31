import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import type { ComponentProps, ReactNode } from 'react';
import type { StudioApiClient } from '../../api/client';
import type {
  IntakeCommitResponse,
  IntakeCoreDraft,
  IntakeDraftResponse,
  IntakeEntryDraft,
  ProfessionalProfile,
  ProfileSectionCounts,
} from '../../api/profileTypes';
import type { HealthResponse } from '../../api/types';
import { MultimodalIntakeView } from './MultimodalIntakeView';
import { FileDropLayer } from '../ui/FileDropLayer';
import { followFieldEdits } from '../../utils/fieldHistory';

const BASE_PROFILE: ProfessionalProfile = {
  _id: 'prof-1',
  name: 'Ada Lovelace',
  contact: {
    email: 'pedro@example.com',
    phone: '+33 6 00 00 00 00',
    website: 'pllima.com',
    linkedin: 'linkedin.com/in/pedro',
    github: 'github.com/PLLima',
  },
  location: { en: 'Paris, France' },
  metadata: { profilePicturePath: '', defaultLanguage: 'en' },
  i18n_strings: { tagline: { en: 'Engineer' }, about: { en: 'Bio' } },
  focusAreas: [],
  skills: [
    {
      _id: 'skill-py',
      category: 'hard_skill',
      subCategory: 'Languages',
      name: { en: 'Python', fr: 'Python', 'pt-br': 'Python' },
      proficiencyLevel: 5,
      metadata: { displayOrder: 1 },
    },
  ],
  languages: [],
  experiences: [],
  education: [],
  projects: [],
  volunteering: [],
  achievements: [],
  interests: [],
};

const BASE_COUNTS: ProfileSectionCounts = {
  focusAreas: 0,
  skills: 2,
  languages: 0,
  experiences: 0,
  education: 0,
  projects: 1,
  volunteering: 0,
  achievements: 0,
  interests: 0,
  resumes: 0,
  coverLetters: 0,
  applications: 0,
};

const SAMPLE_ENTRY: IntakeEntryDraft = {
  section: 'projects',
  item: {
    url: 'https://github.com/PLLima/orderbook',
    timeline: { startDate: '2026-05', endDate: null },
    metadata: { showOnWebsite: true, priorityScore: 90 },
    name: {
      en: 'Order Book Simulator',
      fr: 'Simulateur de carnet d’ordres',
      'pt-br': 'Simulador de Livro de Ofertas',
    },
    briefDescription: {
      en: 'Engineered in *C++* and *Python*.',
      fr: 'Développé en *C++* et *Python*.',
      'pt-br': 'Desenvolvi em *C++* e *Python*.',
    },
    detailedDescription: {
      en: ['Processed *120k ticks/sec*.'],
      fr: ['Traitement de *120k ticks/s*.'],
      'pt-br': ['Processei *120k ticks/s*.'],
    },
    techStackRefs: ['skill-py'],
  },
  matched_skill_ids: ['skill-py'],
  suggested_new_skills: [
    {
      category: 'hard_skill',
      subCategory: 'Languages',
      name: { en: 'Rust', fr: 'Rust', 'pt-br': 'Rust' },
      proficiencyLevel: 4,
    },
    {
      category: 'hard_skill',
      subCategory: 'Tools & Environments',
      name: { en: 'ZeroMQ', fr: 'ZeroMQ', 'pt-br': 'ZeroMQ' },
      proficiencyLevel: 3,
    },
  ],
  rationale: 'Detected quantitative C++/Python project.',
};

/** A draft response holding `SAMPLE_ENTRY` with `overrides` (one entry unless `more`). */
function draftResponse(
  overrides: Partial<IntakeEntryDraft> = {},
  more: IntakeEntryDraft[] = [],
): IntakeDraftResponse {
  return {
    drafts: [{ ...SAMPLE_ENTRY, ...overrides }, ...more],
    provider_used: 'gemini',
    model_used: 'gemini-helium',
    extracted_attachments_count: 0,
  };
}

const SAMPLE_DRAFT = draftResponse();

const SAMPLE_HEALTH: HealthResponse = {
  status: 'ok',
  pdflatex_available: true,
  cloudinary_configured: true,
  github_deploy_configured: false,
  reasoner_model: 'gemini-helium',
  coder_model: 'gemini-helium',
  reasoner_think: true,
  coder_think: false,
  ollama_model: 'qwen3.5:4b',
  ollama_coder_model: 'qwen2.5-coder:7b',
  ollama_num_ctx: 8192,
  gemini_configured: true,
  gemini_model: 'gemini-helium',
  gemini_free_configured: true,
  gemini_free_model: 'gemini-3.5-flash-lite',
};

function IntakeDropLayer({ children }: { children: ReactNode }) {
  return <FileDropLayer activeTarget="intake">{children}</FileDropLayer>;
}

function renderIntake(
  apiOverrides: Partial<Record<keyof StudioApiClient, unknown>>,
  props: Partial<ComponentProps<typeof MultimodalIntakeView>> = {},
) {
  const handlers = {
    onProviderChange: vi.fn(),
    onProfileSynced: vi.fn(),
    onRequestBaselineRebuild: vi.fn(),
    onOpenDatabase: vi.fn(),
  };
  const api = apiOverrides as unknown as StudioApiClient;
  const utils = render(
    <MultimodalIntakeView
      api={api}
      profile={BASE_PROFILE}
      provider="gemini"
      health={SAMPLE_HEALTH}
      {...handlers}
      {...props}
    />,
    { wrapper: IntakeDropLayer },
  );
  return { ...utils, ...handlers };
}

async function draftWithNotes(notes = 'Won Paris hackathon.') {
  fireEvent.change(screen.getByLabelText(/Career Update Notes/i), {
    target: { value: notes },
  });
  fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));
  await waitFor(() =>
    expect(
      screen.getAllByTestId(/^intake-(draft|delete)-review$/).length,
    ).toBeGreaterThan(0),
  );
}

describe('MultimodalIntakeView', () => {
  it('drafts an entry, lets user toggle skills and edit locales, commits to DB, and offers baseline rebuild', async () => {
    const commitResp: IntakeCommitResponse = {
      section: 'projects',
      item_id: 'proj-99',
      item: SAMPLE_ENTRY.item,
      created_skill_ids: ['skill-rust'],
      profile: BASE_PROFILE,
      counts: BASE_COUNTS,
    };
    const draftCareerIntake = vi.fn().mockResolvedValue(SAMPLE_DRAFT);
    const commitCareerIntake = vi.fn().mockResolvedValue(commitResp);
    const onProfileSynced = vi.fn();
    const onRequestBaselineRebuild = vi.fn();
    const onOpenDatabase = vi.fn();
    const api = {
      draftCareerIntake,
      commitCareerIntake,
    } as unknown as StudioApiClient;

    render(
      <MultimodalIntakeView
        api={api}
        profile={BASE_PROFILE}
        provider="gemini"
        health={SAMPLE_HEALTH}
        onProviderChange={vi.fn()}
        onProfileSynced={onProfileSynced}
        onRequestBaselineRebuild={onRequestBaselineRebuild}
        onOpenDatabase={onOpenDatabase}
      />,
    );

    const textarea = screen.getByLabelText(/Career Update Notes/i);
    fireEvent.change(textarea, {
      target: { value: 'Built an Order Book Simulator in C++ and Python.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));

    await waitFor(() =>
      expect(screen.getByTestId('intake-draft-review')).toBeInTheDocument(),
    );
    expect(draftCareerIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        notes: 'Built an Order Book Simulator in C++ and Python.',
        provider: 'gemini',
      }),
    );

    // The review reuses the Career Database editor: one rich-text box per
    // bullet with formatting rendered (no raw asterisks), plus the URL,
    // timeline and skill picker fields.
    const firstBullet = screen.getByRole('textbox', {
      name: 'Detailed Bullets bullet 1 (EN)',
    });
    // Rich editors fill their DOM in an effect, so wait for the content.
    await waitFor(() =>
      expect(firstBullet.querySelector('strong')).toHaveTextContent('120k ticks/sec'),
    );
    expect(firstBullet).toHaveTextContent('Processed 120k ticks/sec.');
    await waitFor(() =>
      expect(
        screen.getByRole('textbox', { name: 'Brief Description (EN)' }).querySelectorAll('strong'),
      ).toHaveLength(2),
    );
    expect(screen.getByLabelText(/Project \/ Repository URL/i)).toHaveValue(
      'https://github.com/PLLima/orderbook',
    );
    fireEvent.click(screen.getByRole('button', { name: /Add bullet/i }));
    expect(
      screen.getByRole('textbox', { name: 'Detailed Bullets bullet 2 (EN)' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Detailed Bullets bullet 2' }));
    // Linked skills are edited in the picker, not shown as a separate list.
    expect(screen.queryByText('Linked Existing Skills')).not.toBeInTheDocument();

    // Switch locale tab to FR: the default-language text is shown as a
    // translation reference under each field, like the manual editor.
    fireEvent.click(screen.getByRole('button', { name: 'fr' }));
    const titleInput = screen.getByLabelText(/Project Name/i);
    expect(titleInput).toHaveValue('Simulateur de carnet d’ordres');
    expect(screen.getByTestId('translation-ref-detailed-bullets-1')).toHaveTextContent(
      /Processed 120k ticks\/sec\./,
    );
    fireEvent.change(titleInput, {
      target: { value: 'Simulateur Haute Fréquence' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: /Start Date/i }), {
      target: { value: '2026-04' },
    });

    // Uncheck the second suggested skill ("ZeroMQ"), keeping only "Rust"
    const suggestions = screen
      .getByText(/Suggested New Skills to Create/i)
      .closest('div') as HTMLElement;
    const checkboxes = within(suggestions).getAllByRole('checkbox');
    expect(checkboxes).toHaveLength(2);
    fireEvent.click(checkboxes[1]);

    // Toggle Raw JSON view on and verify valid JSON editing
    fireEvent.click(screen.getByRole('button', { name: /Raw JSON/i }));
    expect(screen.getByLabelText(/Raw Entry JSON/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Commit to Career Database/i }),
    );

    await waitFor(() =>
      expect(screen.getByTestId('intake-commit-banner')).toBeInTheDocument(),
    );
    expect(commitCareerIntake).toHaveBeenCalledWith(
      expect.objectContaining({
        section: 'projects',
        new_skills: [SAMPLE_ENTRY.suggested_new_skills[0]],
        item: expect.objectContaining({
          name: expect.objectContaining({ fr: 'Simulateur Haute Fréquence' }),
          detailedDescription: SAMPLE_ENTRY.item.detailedDescription,
          timeline: expect.objectContaining({ startDate: '2026-04' }),
        }),
      }),
    );
    expect(onProfileSynced).toHaveBeenCalledWith(BASE_PROFILE, BASE_COUNTS);

    fireEvent.click(
      screen.getByRole('button', { name: /Recreate Generalist Resume/i }),
    );
    expect(onRequestBaselineRebuild).toHaveBeenCalledWith(
      'generalist_online_resume',
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Recreate Master CV/i }),
    );
    expect(onRequestBaselineRebuild).toHaveBeenCalledWith('master_cv');
  });

  it('shows ErrorAlertBanner with Free Tier and Local retry when Cloud Gemini returns 429', async () => {
    const draftCareerIntake = vi
      .fn()
      .mockRejectedValueOnce(
        new Error('429 RESOURCE_EXHAUSTED: spending cap exceeded'),
      )
      .mockResolvedValueOnce({
        ...SAMPLE_DRAFT,
        model_used: 'gemini-3.5-flash-lite',
      });
    const api = { draftCareerIntake } as unknown as StudioApiClient;

    render(
      <MultimodalIntakeView
        api={api}
        profile={BASE_PROFILE}
        provider="gemini"
        health={SAMPLE_HEALTH}
        onProviderChange={vi.fn()}
        onProfileSynced={vi.fn()}
        onRequestBaselineRebuild={vi.fn()}
        onOpenDatabase={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Career Update Notes/i), {
      target: { value: 'Won Paris hackathon.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));

    await waitFor(() =>
      expect(screen.getByTestId('error-alert-banner')).toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Retry with Gemini Free Tier/i }),
    );

    await waitFor(() =>
      expect(screen.getByTestId('intake-draft-review')).toBeInTheDocument(),
    );
    expect(draftCareerIntake).toHaveBeenLastCalledWith(
      expect.objectContaining({
        provider: 'gemini',
        gemini_tier: 'free',
      }),
    );
  });

  it('retries a failed draft in Local Mode and dismisses errors', async () => {
    const draftCareerIntake = vi
      .fn()
      .mockRejectedValueOnce(new Error('429 RESOURCE_EXHAUSTED: quota'))
      .mockResolvedValueOnce({ ...SAMPLE_DRAFT, provider_used: 'ollama' })
      .mockRejectedValueOnce('opaque failure');
    const { onProviderChange } = renderIntake(
      { draftCareerIntake },
      { health: { ...SAMPLE_HEALTH, gemini_free_configured: false } },
    );

    fireEvent.change(screen.getByLabelText(/Career Update Notes/i), {
      target: { value: 'Shipped a C++ engine.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));
    await waitFor(() =>
      expect(screen.getByTestId('error-alert-banner')).toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Retry in Local Mode/i }),
    );
    expect(onProviderChange).toHaveBeenCalledWith('ollama');
    await waitFor(() =>
      expect(screen.getByTestId('intake-draft-review')).toBeInTheDocument(),
    );
    expect(draftCareerIntake).toHaveBeenLastCalledWith(
      expect.objectContaining({ provider: 'ollama' }),
    );
    expect(draftCareerIntake.mock.calls[1][0]).not.toHaveProperty('gemini_tier');

    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));
    await waitFor(() =>
      expect(screen.getByText(/Unable to draft career entry/i)).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: /Dismiss/i }));
    expect(screen.queryByTestId('error-alert-banner')).not.toBeInTheDocument();
  });

  it('attaches images and documents, rejects unsupported files, and sends them with the draft', async () => {
    const draftCareerIntake = vi.fn().mockResolvedValue(SAMPLE_DRAFT);
    const { container } = renderIntake({ draftCareerIntake });
    const fileInput = container.querySelector(
      'input[type="file"]',
    ) as HTMLInputElement;

    const png = new File(['png-bytes'], 'certificate.png', {
      type: 'image/png',
    });
    const pdf = new File(['%PDF-1.4'], 'transcript.pdf', {
      type: 'application/pdf',
    });
    const zip = new File(['zip'], 'archive.zip', { type: 'application/zip' });
    fireEvent.change(fileInput, { target: { files: [png, pdf, zip] } });

    // Chips are ready at once: files are only read when the draft is requested.
    expect(screen.getByText('transcript.pdf')).toBeInTheDocument();
    expect(screen.getByText(/Unsupported file 'archive.zip'/i)).toBeInTheDocument();
    const draftButton = screen.getByRole('button', { name: /Draft Entry/i });
    expect(draftButton).toBeEnabled();
    expect(screen.getByRole('img', { name: 'certificate.png' })).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Attachments' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByText(/PDF • 8 B/)).toBeInTheDocument();

    fireEvent.click(draftButton);
    await waitFor(() => expect(draftCareerIntake).toHaveBeenCalledTimes(1));
    const payload = draftCareerIntake.mock.calls[0][0];
    expect(payload.images).toHaveLength(1);
    expect(payload.images[0]).toMatch(/^data:image\/png;base64,/);
    expect(payload.files).toEqual([
      expect.objectContaining({ filename: 'transcript.pdf' }),
    ]);
    expect(within(list).getByTitle('transcript.pdf — Read for the draft')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Remove transcript.pdf/i }));
    expect(screen.queryByText('transcript.pdf')).not.toBeInTheDocument();
  });

  it('adds pasted and dropped image files as attachments', async () => {
    renderIntake({ draftCareerIntake: vi.fn() });
    const textarea = screen.getByLabelText(/Career Update Notes/i);
    const shot = new File(['img'], 'shot.png', { type: 'image/png' });
    fireEvent.paste(textarea, {
      clipboardData: {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => shot }],
        files: [shot],
        getData: () => '',
      },
    });
    expect(await screen.findByRole('img', { name: 'shot.png' })).toBeInTheDocument();

    const dropped = new File(['# Notes'], 'notes.md', { type: 'text/markdown' });
    fireEvent.drop(textarea, { dataTransfer: { files: [dropped], getData: () => '' } });
    await waitFor(() => expect(screen.getByText('notes.md')).toBeInTheDocument());
  });

  it('attaches files copied in a desktop file manager and leaves ordinary text pastes alone', async () => {
    const invoke = vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      if (cmd === 'read_clipboard_file_paths') {
        return [];
      }
      if (cmd === 'read_clipboard_image') {
        return new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
      }
      if (String(args?.path).endsWith('missing.pdf')) {
        throw 'File not found';
      }
      return new TextEncoder().encode('# Hackathon notes').buffer;
    });
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };
    try {
      renderIntake({ draftCareerIntake: vi.fn() });
      const textarea = screen.getByLabelText(/Career Update Notes/i);

      // Nautilus "Copy" puts file URIs on the clipboard as text, not as files.
      const pasteEvent = fireEvent.paste(textarea, {
        clipboardData: {
          files: [],
          items: [],
          getData: (type: string) =>
            type === 'text/plain'
              ? 'x-special/nautilus-clipboard\ncopy\nfile:///home/pedro/Downloads/README.md\nfile:///home/pedro/missing.pdf'
              : '',
        },
      });
      expect(pasteEvent).toBe(false); // default text paste prevented
      await waitFor(() => expect(screen.getByText('README.md')).toBeInTheDocument());
      expect(invoke).toHaveBeenCalledWith('read_local_attachment', {
        path: '/home/pedro/Downloads/README.md',
      });
      expect(
        await screen.findByText("Could not read 'missing.pdf': File not found"),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Retry missing.pdf' })).toBeInTheDocument();

      // Dropping a file path from a file manager (text/uri-list only).
      fireEvent.dragEnter(textarea, { dataTransfer: { types: ['text/uri-list'] } });
      expect(screen.getByTestId('file-drop-overlay')).toHaveTextContent(
        /Drop files here.*attached to your notes/,
      );
      fireEvent.drop(textarea, {
        dataTransfer: {
          types: ['text/uri-list'],
          files: [],
          items: [],
          getData: (type: string) => (type === 'text/uri-list' ? 'file:///tmp/cert.png' : ''),
        },
      });
      // The thumbnail is drawn again once the file is read, so look it up each time.
      await waitFor(() => expect(screen.getByRole('img', { name: 'cert.png' })).toBeInTheDocument());

      // Regular prose is pasted as text.
      const textPaste = fireEvent.paste(textarea, {
        clipboardData: { files: [], items: [], getData: () => 'Led a team of 4.' },
      });
      expect(textPaste).toBe(true);

      // A PrintScreen image the webview cannot see is read from the system clipboard.
      const opaquePaste = fireEvent.paste(textarea, {
        clipboardData: { files: [], items: [], getData: () => '' },
      });
      expect(opaquePaste).toBe(false);
      await waitFor(() =>
        expect(screen.getByRole('img', { name: /^pasted-image-.*\.png$/ })).toBeInTheDocument(),
      );

      expect(screen.queryByTestId('file-drop-overlay')).not.toBeInTheDocument();

      // A dropped web link is not a file: it is added to the notes as text.
      fireEvent.change(textarea, { target: { value: 'Award page:' } });
      fireEvent.drop(textarea, {
        dataTransfer: {
          types: ['text/uri-list', 'text/plain'],
          files: [],
          items: [],
          getData: (type: string) => (type === 'text/plain' ? 'https://example.com/award' : ''),
        },
      });
      expect(textarea).toHaveValue('Award page:\nhttps://example.com/award');

      // An empty drop does nothing.
      fireEvent.drop(textarea, {
        dataTransfer: { types: ['Files'], files: [], items: [], getData: () => '' },
      });
      expect(textarea).toHaveValue('Award page:\nhttps://example.com/award');
      expect(invoke).toHaveBeenCalledTimes(5);
    } finally {
      delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });

  it('imports GitHub repositories as Markdown attachments for the draft', async () => {
    const draftCareerIntake = vi.fn().mockResolvedValue(SAMPLE_DRAFT);
    const fetchGitHubRepositories = vi.fn().mockResolvedValue({
      username: 'PLLima',
      repositories: [
        {
          name: 'orderbook',
          full_name: 'PLLima/orderbook',
          description: 'Order book simulator',
          html_url: 'https://github.com/PLLima/orderbook',
          homepage: '',
          language: 'C++',
          topics: [],
          stars: 0,
          fork: false,
          archived: false,
          created_at: '',
          pushed_at: '',
          project_id: null,
          project_label: '',
        },
      ],
    });
    const fetchGitHubRepositoryBrief = vi
      .fn()
      .mockResolvedValue({ filename: 'github-orderbook.md', markdown: '# PLLima/orderbook' });
    const { container } = renderIntake({
      draftCareerIntake,
      fetchGitHubRepositories,
      fetchGitHubRepositoryBrief,
    });
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File(['%PDF'], 'cv.pdf', { type: 'application/pdf' })] },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Import from GitHub' }));
    const dialog = await screen.findByTestId('github-import-dialog');
    expect(within(dialog).getByText('0 of up to 4 selected')).toBeInTheDocument();
    fireEvent.click(await within(dialog).findByRole('checkbox', { name: /orderbook/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Attach repository' }));
    await waitFor(() =>
      expect(screen.queryByTestId('github-import-dialog')).not.toBeInTheDocument(),
    );
    expect(fetchGitHubRepositoryBrief).toHaveBeenCalledWith('PLLima', 'orderbook');
    const list = screen.getByRole('list', { name: 'Attachments' });
    expect(within(list).getByTitle(/^github-orderbook.md/)).toHaveAttribute(
      'data-status',
      'attached',
    );

    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));
    await waitFor(() => expect(draftCareerIntake).toHaveBeenCalledTimes(1));
    expect(draftCareerIntake.mock.calls[0][0].files).toEqual([
      expect.objectContaining({ filename: 'cv.pdf' }),
      expect.objectContaining({ filename: 'github-orderbook.md' }),
    ]);
  });

  describe('with links in the notes', () => {
    const PAGE = 'https://rocket.example/about';
    const QUOTE = `[Page: My rocket, ${PAGE}]\nIt flew.\n[End of page]`;
    const page = { url: PAGE, title: 'My rocket', quote: QUOTE };
    const type = (notes: string) =>
      fireEvent.change(screen.getByLabelText(/Career Update Notes/i), { target: { value: notes } });
    const draftEntry = () => screen.getByRole('button', { name: /Draft Entry/i });

    it('sends the pages that somebody had read, and says which links were not', async () => {
      const draftCareerIntake = vi
        .fn()
        .mockRejectedValueOnce(new Error('No connection.'))
        .mockResolvedValue(SAMPLE_DRAFT);
      const readLink = vi.fn().mockResolvedValue(page);
      renderIntake({ draftCareerIntake, readLink });
      type(`Look: ${PAGE} and https://other.example`);
      expect(screen.getByTestId('intake-unread-links-hint')).toHaveTextContent(
        '2 links were not read, so only their addresses are used.',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Read This Link: rocket.example/about' }));
      expect(draftEntry()).toBeDisabled();
      expect(await screen.findByRole('button', { name: 'Show Text: My rocket' })).toBeVisible();
      expect(screen.getByTestId('intake-unread-links-hint')).toHaveTextContent('1 link was not');
      expect(screen.queryByRole('list', { name: 'Attachments' })).toBeNull();

      // A draft that fails keeps the page for the next one.
      fireEvent.click(draftEntry());
      expect(await screen.findByText('No connection.')).toBeInTheDocument();
      fireEvent.click(draftEntry());
      await screen.findByTestId('intake-draft-review');
      for (const [request] of draftCareerIntake.mock.calls) {
        expect(request).toMatchObject({
          notes: `Look: ${PAGE} and https://other.example\n\n${QUOTE}`,
          files: [],
        });
      }
      expect(readLink).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: 'Show Text: My rocket' })).toBeVisible();
    });

    it('drafts from a page alone, and lets go of it once it was used', async () => {
      const draftCareerIntake = vi.fn().mockResolvedValue(SAMPLE_DRAFT);
      const commitCareerIntake = vi.fn().mockResolvedValue({
        profile: BASE_PROFILE,
        counts: BASE_COUNTS,
        section: 'projects',
        item: SAMPLE_ENTRY.item,
        updated: false,
        created_skill_ids: [],
      });
      renderIntake({
        draftCareerIntake,
        commitCareerIntake,
        readLink: vi.fn().mockResolvedValue(page),
      });
      type(PAGE);
      fireEvent.click(screen.getByRole('button', { name: /^Read This Link/ }));
      await screen.findByRole('button', { name: /^Show Text/ });
      type('');
      fireEvent.click(draftEntry());
      await waitFor(() => expect(draftCareerIntake.mock.calls[0][0].notes).toBe(QUOTE));
      fireEvent.click(await screen.findByRole('button', { name: /Commit to Career Database/ }));
      expect(await screen.findByText('Cleared after saving.')).toBeInTheDocument();
      expect(screen.queryByRole('list', { name: 'Links in the text' })).toBeNull();
    });

    it('leads a repository to the import from GitHub', async () => {
      const readLink = vi.fn();
      renderIntake({
        readLink,
        fetchGitHubRepositories: vi.fn().mockResolvedValue({ username: 'ada', repositories: [] }),
        fetchGitHubRepositoryBrief: vi
          .fn()
          .mockResolvedValue({ filename: 'github-Engine.md', markdown: '# grace/Engine' }),
      });
      type('We built https://github.com/grace/engine together.');
      const opener = screen.getByRole('button', {
        name: 'Import from GitHub: github.com/grace/engine',
      });
      opener.focus();
      fireEvent.click(opener);
      const dialog = await screen.findByTestId('github-import-dialog');
      expect(await within(dialog).findByRole('checkbox', { name: /grace\/engine/ })).toBeChecked();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Attach repository' }));
      expect(await screen.findByText('Imported from GitHub')).toBeVisible();
      await waitFor(() => expect(screen.queryByTestId('github-import-dialog')).toBeNull());
      await waitFor(() => expect(screen.getByLabelText(/Career Update Notes/i)).toHaveFocus());
      expect(screen.queryByTestId('intake-unread-links-hint')).toBeNull();
      expect(readLink).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: 'Remove github-Engine.md' })).toBeVisible();
    });
  });

  it('reads attachments only at draft time, enforces per-draft limits, and offers Retry', async () => {
    const draftCareerIntake = vi.fn().mockResolvedValue(SAMPLE_DRAFT);
    const { container } = renderIntake({ draftCareerIntake });
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const images = Array.from({ length: 6 }, (_, i) =>
      new File(['img'], `shot-${i + 1}.png`, { type: 'image/png' }),
    );
    const code = new File(['print(1)'], 'ranker.py', { type: 'text/x-python' });
    const readAsDataURL = FileReader.prototype.readAsDataURL;
    const readSpy = vi.spyOn(FileReader.prototype, 'readAsDataURL');
    fireEvent.change(fileInput, { target: { files: [...images, code] } });

    expect(
      screen.getByText("Skipped 'shot-6.png': attach up to 5 images and 5 documents."),
    ).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Attachments' });
    const statuses = within(list)
      .getAllByRole('listitem')
      .map((item) => item.getAttribute('data-status'));
    expect(statuses).toEqual(Array(6).fill('attached'));
    expect(within(list).getByText(/PY • 8 B/)).toBeInTheDocument();
    // Nothing is read until Draft Entry is clicked.
    expect(readSpy).not.toHaveBeenCalled();

    // Removing a chip frees a slot; a file that cannot be read stops the draft.
    fireEvent.click(screen.getByRole('button', { name: 'Remove shot-1.png' }));
    fireEvent.change(fileInput, {
      target: { files: [new File(['img'], 'broken.png', { type: 'image/png' })] },
    });
    readSpy.mockImplementation(function (this: FileReader, blob: Blob) {
      if ((blob as File).name === 'broken.png') {
        this.onerror?.(new ProgressEvent('error') as ProgressEvent<FileReader>);
        return;
      }
      readAsDataURL.call(this, blob);
    });
    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));
    const brokenChip = await screen.findByTitle(/broken.png — Failed to read/);
    expect(brokenChip).toHaveAttribute('data-status', 'error');
    expect(
      screen.getByText(/Failed to read file "broken.png". Retry or remove the file, then draft again./),
    ).toBeInTheDocument();
    expect(draftCareerIntake).not.toHaveBeenCalled();
    expect(within(list).getByTitle('ranker.py — PY • 8 B')).toHaveAttribute('data-status', 'attached');

    readSpy.mockRestore();
    fireEvent.click(screen.getByRole('button', { name: 'Retry broken.png' }));
    expect(brokenChip).toHaveAttribute('data-status', 'attached');
    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));
    await waitFor(() => expect(draftCareerIntake).toHaveBeenCalledTimes(1));
    const payload = draftCareerIntake.mock.calls[0][0];
    expect(payload.images).toHaveLength(5);
    expect(payload.files).toEqual([expect.objectContaining({ filename: 'ranker.py' })]);
    expect(
      within(list)
        .getAllByRole('listitem')
        .every((item) => item.getAttribute('data-status') === 'processed'),
    ).toBe(true);
  });

  it('keeps attachments when a draft fails and waits for desktop reads to finish', async () => {
    let finishRead: () => void = () => undefined;
    const invoke = vi.fn(
      () =>
        new Promise<ArrayBuffer>((resolve) => {
          finishRead = () => resolve(new TextEncoder().encode('# Notes').buffer);
        }),
    );
    (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = { invoke };
    try {
      const draftCareerIntake = vi.fn().mockRejectedValue(new Error('Model offline'));
      renderIntake({ draftCareerIntake });
      const textarea = screen.getByLabelText(/Career Update Notes/i);
      fireEvent.change(textarea, { target: { value: 'Shipped v2.' } });
      fireEvent.drop(textarea, {
        dataTransfer: {
          types: ['text/uri-list'],
          files: [],
          getData: (type: string) => (type === 'text/uri-list' ? 'file:///home/pedro/notes.md' : ''),
        },
      });
      const draftButton = screen.getByRole('button', { name: /Draft Entry/i });
      expect(screen.getByTitle('notes.md — Attaching…')).toBeInTheDocument();
      expect(draftButton).toBeDisabled();
      expect(draftButton).toHaveAttribute('title', 'Waiting for attachments to finish attaching…');

      await act(async () => {
        finishRead();
      });
      expect(draftButton).toBeEnabled();
      fireEvent.click(draftButton);
      expect(await screen.findByText('Model offline')).toBeInTheDocument();
      expect(screen.getByTitle('notes.md — MD • 7 B')).toHaveAttribute('data-status', 'attached');
    } finally {
      delete (window as Window & { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    }
  });

  it('asks which shown project to hide before committing a project to a full website', async () => {
    const commitCareerIntake = vi.fn().mockResolvedValue({
      section: 'projects',
      item_id: 'proj-99',
      item: SAMPLE_ENTRY.item,
      created_skill_ids: [],
      profile: BASE_PROFILE,
      counts: BASE_COUNTS,
    });
    const fullWebsite: ProfessionalProfile = {
      ...BASE_PROFILE,
      metadata: { ...BASE_PROFILE.metadata, websiteMaxProjects: 1 },
      projects: [
        {
          _id: 'proj-1',
          url: '',
          timeline: { startDate: '2025-01', endDate: '2025-01' },
          metadata: { showOnWebsite: true, priorityScore: 3 },
          name: { en: 'Pricing Engine' },
          briefDescription: {},
          detailedDescription: {},
          techStackRefs: [],
        },
      ],
    };
    renderIntake(
      { draftCareerIntake: vi.fn().mockResolvedValue(SAMPLE_DRAFT), commitCareerIntake },
      { profile: fullWebsite },
    );
    await draftWithNotes();

    const commit = screen.getByRole('button', { name: /Commit to Career Database/i });
    fireEvent.click(commit);
    let dialog = await screen.findByTestId('website-slot-dialog');
    expect(dialog).toHaveTextContent('To show “Order Book Simulator” on the website');
    expect(within(dialog).getByRole('checkbox', { name: /Pricing Engine/ }).closest('label')).toHaveTextContent('2025');
    expect(commitCareerIntake).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByTestId('website-slot-dialog')).not.toBeInTheDocument();

    // Keep the drafted project off the website.
    fireEvent.click(commit);
    dialog = await screen.findByTestId('website-slot-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save without showing it' }));
    await waitFor(() => expect(commitCareerIntake).toHaveBeenCalledTimes(1));
    const keptOff = commitCareerIntake.mock.calls[0][0];
    expect(keptOff.item.metadata.showOnWebsite).toBe(false);
    expect(keptOff).not.toHaveProperty('hide_on_website');

    // Draft again and hide the shown project instead.
    await draftWithNotes();
    fireEvent.click(screen.getByRole('button', { name: /Commit to Career Database/i }));
    dialog = await screen.findByTestId('website-slot-dialog');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Pricing Engine/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hide & save' }));
    await waitFor(() => expect(commitCareerIntake).toHaveBeenCalledTimes(2));
    expect(commitCareerIntake.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        hide_on_website: ['proj-1'],
        item: expect.objectContaining({
          metadata: expect.objectContaining({ showOnWebsite: true }),
        }),
      }),
    );
  });

  it('validates raw JSON edits, discards drafts, and reports commit failures', async () => {
    const draftCareerIntake = vi.fn().mockResolvedValue(SAMPLE_DRAFT);
    const commitCareerIntake = vi
      .fn()
      .mockRejectedValueOnce(new Error('section item validation failed'))
      .mockRejectedValueOnce('opaque');
    renderIntake({ draftCareerIntake, commitCareerIntake });
    await draftWithNotes();

    fireEvent.click(screen.getByRole('button', { name: /Raw JSON/i }));
    const jsonBox = screen.getByLabelText(/Raw Entry JSON/i);
    fireEvent.change(jsonBox, { target: { value: '{ broken' } });
    expect(
      screen.getByRole('button', { name: /Commit to Career Database/i }),
    ).toBeDisabled();
    fireEvent.change(jsonBox, { target: { value: '[1, 2]' } });
    expect(screen.getByText('JSON root must be an object.')).toBeInTheDocument();
    fireEvent.change(jsonBox, {
      target: { value: JSON.stringify(SAMPLE_ENTRY.item) },
    });
    expect(screen.queryByText('JSON root must be an object.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Hide JSON/i }));

    fireEvent.click(
      screen.getByRole('button', { name: /Commit to Career Database/i }),
    );
    await waitFor(() =>
      expect(screen.getByText(/section item validation failed/i)).toBeInTheDocument(),
    );
    fireEvent.click(
      screen.getByRole('button', { name: /Commit to Career Database/i }),
    );
    await waitFor(() =>
      expect(screen.getByText(/Failed to save the entry/i)).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole('button', { name: /Discard Draft/i }));
    expect(screen.queryByTestId('intake-draft-review')).not.toBeInTheDocument();
  });

  it('renders section-specific summary fields and navigates to the database', async () => {
    const achievementDraft = draftResponse({
      section: 'achievements',
      item: {
        link: '',
        dateIssued: ['2026-05'],
        event: { en: 'Paris Quant Hackathon' },
        awardOrRole: { en: '*2nd Place*' },
        issuer: { en: 'Quant Society' },
        eventType: { en: 'Hackathon' },
      },
      matched_skill_ids: ['skill-py', 'skill-ghost'],
      suggested_new_skills: [],
    });
    const commitCareerIntake = vi.fn().mockResolvedValue({
      section: 'achievements',
      item_id: 'ach-1',
      item: achievementDraft.drafts[0].item,
      created_skill_ids: [],
      profile: BASE_PROFILE,
      counts: BASE_COUNTS,
    });
    const { onOpenDatabase } = renderIntake({
      draftCareerIntake: vi.fn().mockResolvedValue(achievementDraft),
      commitCareerIntake,
    });

    fireEvent.click(screen.getByRole('button', { name: /Open Career Database/i }));
    expect(onOpenDatabase).toHaveBeenCalledWith();

    const targets = screen.getByRole('group', { name: 'Target sections:' });
    const autoDetect = within(targets).getByRole('button', { name: 'Auto-detect' });
    expect(autoDetect).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(targets).getByRole('button', { name: 'Achievements' }));
    expect(within(targets).getByRole('button', { name: 'Achievements' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(autoDetect).toHaveAttribute('aria-pressed', 'false');
    await draftWithNotes('Won 2nd place at the Paris Quant Hackathon.');
    expect(screen.getByLabelText(/Event \/ Award Name/i)).toHaveValue(
      'Paris Quant Hackathon',
    );
    expect(screen.getByLabelText(/Award or Role/i)).toHaveValue('*2nd Place*');
    expect(screen.getByText('Python')).toBeInTheDocument();
    expect(screen.getByText('skill-ghost')).toBeInTheDocument();
    // Badges and skill pills are selectable text with the I-beam cursor.
    for (const el of [
      within(screen.getByTestId('intake-draft-section-badge')).getByText('Achievements'),
      screen.getByTestId('intake-draft-provider-badge').parentElement,
      screen.getByText('Python'),
      screen.getByText('Linked Existing Skills'),
    ]) {
      expect(el).toHaveClass('cursor-text', 'select-text');
    }
    expect(screen.queryByText(/Detailed Bullets/i)).not.toBeInTheDocument();
    // Section and provider read as display names; the model id stays verbatim.
    expect(screen.getByTestId('intake-draft-section-badge')).toHaveTextContent(/^Achievements$/);
    expect(screen.getByTestId('intake-draft-provider-badge')).toHaveTextContent(
      /^Gemini • gemini-/,
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Commit to Career Database/i }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('intake-commit-banner')).toBeInTheDocument(),
    );
    expect(screen.getByTestId('intake-commit-banner')).toHaveTextContent(
      'Saved a new entry to Achievements in your Career Database',
    );
    fireEvent.click(screen.getByRole('button', { name: /View in Career Database/i }));
    expect(onOpenDatabase).toHaveBeenLastCalledWith('achievements');
    fireEvent.click(screen.getByRole('button', { name: /Dismiss saved changes/i }));
    expect(screen.queryByTestId('intake-commit-banner')).not.toBeInTheDocument();
  });

  it('drafts with Ctrl+Enter only when there is something to draft', async () => {
    const draftCareerIntake = vi.fn().mockResolvedValue(SAMPLE_DRAFT);
    renderIntake({ draftCareerIntake });
    const notes = screen.getByLabelText(/Career Update Notes/i);
    expect(notes).toHaveAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter');
    fireEvent.keyDown(notes, { key: 'Enter', ctrlKey: true });
    expect(draftCareerIntake).not.toHaveBeenCalled();

    fireEvent.change(notes, { target: { value: 'Won Paris hackathon.' } });
    fireEvent.keyDown(notes, { key: 'Enter', metaKey: true });
    await waitFor(() => expect(screen.getByTestId('intake-draft-review')).toBeInTheDocument());
    expect(draftCareerIntake).toHaveBeenCalledTimes(1);
  });

  it('asks STAR follow-up questions and adds them to the notes for a richer redraft', async () => {
    onTestFinished(followFieldEdits(document));
    const draftCareerIntake = vi
      .fn()
      .mockResolvedValueOnce(
        draftResponse({
          star_gaps: ['How much faster was it than before?', 'How many users relied on it?'],
        }),
      )
      .mockResolvedValueOnce(draftResponse({ star_gaps: [] }));
    renderIntake({ draftCareerIntake });

    await draftWithNotes('Built an order-book simulator.');
    const panel = screen.getByTestId('intake-star-gaps');
    expect(within(panel).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'How much faster was it than before?',
      'How many users relied on it?',
    ]);

    fireEvent.click(within(panel).getByRole('button', { name: /Answer in notes/i }));
    const notes = screen.getByLabelText(/Career Update Notes/i) as HTMLTextAreaElement;
    expect(notes.value).toBe(
      'Built an order-book simulator.\n\nFollow-up details:\n' +
        'Q: How much faster was it than before?\nA: \n' +
        'Q: How many users relied on it?\nA: ',
    );
    await waitFor(() => expect(notes).toHaveFocus());
    expect(notes.value.slice(0, notes.selectionStart)).toMatch(/before\?\nA: $/);

    // The inserted template is one undo step; redo brings it back.
    fireEvent.keyDown(notes, { key: 'z', ctrlKey: true });
    expect(notes).toHaveValue('Built an order-book simulator.');
    fireEvent.keyDown(notes, { key: 'z', ctrlKey: true, shiftKey: true });
    expect(notes.value).toContain('Follow-up details:');

    // Drafting again (Ctrl+Enter) with the answers clears the questions once complete.
    expect(screen.getByRole('button', { name: /Draft Entry/i })).toHaveAttribute(
      'title',
      'Draft Entry (Ctrl+Enter)',
    );
    fireEvent.keyDown(notes, { key: 'Enter', ctrlKey: true });
    await waitFor(() =>
      expect(screen.queryByTestId('intake-star-gaps')).not.toBeInTheDocument(),
    );
    expect(draftCareerIntake).toHaveBeenLastCalledWith(
      expect.objectContaining({ notes: expect.stringContaining('Follow-up details:') }),
    );
  });

  it('drafts languages, interests, focus areas, education, volunteering, and experiences with their primary fields', async () => {
    const cases: Array<
      [IntakeEntryDraft['section'], Record<string, unknown>, RegExp, string]
    > = [
      ['languages', { language: { en: 'Italian' }, level: { en: 'B2' } }, /^Language/, 'Italian'],
      ['interests', { title: { en: 'Chess' }, description: { en: 'Club' } }, /Interest Title/, 'Chess'],
      ['focusAreas', { title: { en: 'Quant' }, description: { en: 'Risk' } }, /^Title/, 'Quant'],
      ['education', { degree: { en: 'MEng' }, detailedDescription: { en: ['Thesis'] } }, /Degree \/ Program/, 'MEng'],
      ['volunteering', { roleTitle: { en: 'Mentor' }, detailedDescription: { en: [] } }, /Role Title/, 'Mentor'],
      ['experiences', { title: { en: 'Intern' }, detailedDescription: { en: ['Shipped'] } }, /Role Title/, 'Intern'],
    ];
    for (const [section, item, label, expectedTitle] of cases) {
      const { unmount } = renderIntake({
        draftCareerIntake: vi.fn().mockResolvedValue(
          draftResponse({ section, item, matched_skill_ids: [], suggested_new_skills: [] }),
        ),
      });
      await draftWithNotes(`Notes for ${section}`);
      expect(screen.getByLabelText(label)).toHaveValue(expectedTitle);
      unmount();
    }
  });

  it('says that the website switch of a drafted interest changes nothing there', async () => {
    const item = { title: { en: 'Chess' }, metadata: { showOnWebsite: true } };
    renderIntake({
      draftCareerIntake: vi.fn().mockResolvedValue(
        draftResponse({ section: 'interests', item, matched_skill_ids: [], suggested_new_skills: [] }),
      ),
    });
    await draftWithNotes('I play chess.');
    fireEvent.click(screen.getByRole('button', { name: /Portfolio Website/ }));
    expect(screen.getByRole('checkbox', { name: /Show on website/ })).toHaveAccessibleDescription(
      'Interests are not shown on the website, so this changes nothing there.',
    );
  });

  it('offers to update a similar stored entry instead of adding a duplicate', async () => {
    const stored = {
      _id: 'proj-7',
      url: '',
      timeline: { startDate: '2026-04', endDate: null },
      metadata: { showOnWebsite: false, priorityScore: 3 },
      name: { en: 'Order Book Sim' },
      briefDescription: { en: 'Old pitch.' },
      detailedDescription: {},
      techStackRefs: ['skill-c'],
    };
    const similar = { item_id: 'proj-7', label: 'Order Book Sim', score: 0.88, identical: false };
    const findSimilarEntries = vi
      .fn()
      .mockResolvedValue({ section: 'projects', matches: [similar] });
    const commitCareerIntake = vi.fn().mockImplementation(async (req) => ({
      section: 'projects',
      item_id: req.item_id ?? 'proj-new',
      item: req.item,
      created_skill_ids: [],
      profile: BASE_PROFILE,
      counts: BASE_COUNTS,
      updated: Boolean(req.item_id),
    }));
    const { onOpenDatabase } = renderIntake(
      {
        draftCareerIntake: vi.fn().mockResolvedValue(SAMPLE_DRAFT),
        findSimilarEntries,
        commitCareerIntake,
      },
      { profile: { ...BASE_PROFILE, projects: [stored] } },
    );
    const commitButton = () =>
      screen.getByRole('button', { name: /(Commit to|Update in) Career Database/ });

    // 1. Choosing the similar entry merges the draft into it for review.
    await draftWithNotes();
    fireEvent.click(commitButton());
    let dialog = await screen.findByTestId('duplicate-entry-dialog');
    expect(findSimilarEntries).toHaveBeenCalledWith('projects', SAMPLE_ENTRY.item);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Review & update it' }));
    const target = screen.getByTestId('intake-update-target');
    expect(target).toHaveTextContent('Updating “Order Book Sim”');
    expect(commitButton()).toHaveTextContent('Update in Career Database');

    // 2. ...and can be undone, restoring the draft as a new entry.
    fireEvent.click(within(target).getByRole('button', { name: 'Save as a new entry instead' }));
    expect(screen.queryByTestId('intake-update-target')).not.toBeInTheDocument();
    expect(commitButton()).toHaveTextContent('Commit to Career Database');

    // 3. Updating sends the merged entry with the stored entry's id, unchecked.
    fireEvent.click(commitButton());
    dialog = await screen.findByTestId('duplicate-entry-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Review & update it' }));
    fireEvent.click(commitButton());
    await waitFor(() => expect(commitCareerIntake).toHaveBeenCalledTimes(1));
    expect(findSimilarEntries).toHaveBeenCalledTimes(2);
    const updateRequest = commitCareerIntake.mock.calls[0][0];
    expect(updateRequest.item_id).toBe('proj-7');
    expect(updateRequest.item).toMatchObject({
      _id: 'proj-7',
      url: 'https://github.com/PLLima/orderbook',
      metadata: { showOnWebsite: false, priorityScore: 3 },
      name: SAMPLE_ENTRY.item.name,
      techStackRefs: ['skill-c', 'skill-py'],
    });
    const updated = await screen.findByTestId('intake-commit-banner');
    expect(updated).toHaveTextContent('Updated an entry in Projects in your Career Database.');
    expect(within(updated).getByRole('button', { name: /Recreate Generalist Resume/i })).toBeInTheDocument();
    expect(within(updated).getByRole('button', { name: /Recreate Master CV/i })).toBeInTheDocument();

    // 4. An identical entry is not saved; it can be opened in the database.
    findSimilarEntries.mockResolvedValueOnce({
      section: 'projects',
      matches: [{ ...similar, score: 1, identical: true }],
    });
    await draftWithNotes();
    fireEvent.click(commitButton());
    dialog = await screen.findByTestId('duplicate-entry-dialog');
    expect(dialog).toHaveTextContent('nothing was saved');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Open existing entry' }));
    expect(onOpenDatabase).toHaveBeenCalledWith('projects');
    expect(commitCareerIntake).toHaveBeenCalledTimes(1);

    // 5. "Add as new" saves the draft as a new entry.
    fireEvent.click(commitButton());
    dialog = await screen.findByTestId('duplicate-entry-dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add as new' }));
    await waitFor(() => expect(commitCareerIntake).toHaveBeenCalledTimes(2));
    expect(commitCareerIntake.mock.calls[1][0]).not.toHaveProperty('item_id');
    expect(await screen.findByTestId('intake-commit-banner')).toHaveTextContent(
      'Saved a new entry to Projects',
    );
  });

  it('drafts several entries into their own cards and saves or discards each one', async () => {
    const award: IntakeEntryDraft = {
      section: 'achievements',
      item: {
        link: '',
        dateIssued: ['2026-05'],
        event: { en: 'Paris Quant Hackathon' },
        awardOrRole: { en: '2nd Place' },
        issuer: { en: 'Quant Society' },
        eventType: { en: 'Hackathon' },
      },
      matched_skill_ids: [],
      suggested_new_skills: [],
      rationale: 'The project won an award.',
    };
    const draftCareerIntake = vi.fn().mockResolvedValue(draftResponse({}, [award]));
    const commitCareerIntake = vi.fn().mockImplementation(async (req) => ({
      section: req.section,
      item_id: `${req.section}-1`,
      item: req.item,
      created_skill_ids: req.new_skills.length > 0 ? ['skill-rust'] : [],
      profile: BASE_PROFILE,
      counts: BASE_COUNTS,
    }));
    const findSimilarEntries = vi
      .fn()
      .mockImplementation(async (section) => ({ section, matches: [] }));
    const { onProfileSynced, onOpenDatabase } = renderIntake({
      draftCareerIntake,
      commitCareerIntake,
      findSimilarEntries,
    });

    // Targets are sent in the section order, whatever order they were picked in.
    const targets = screen.getByRole('group', { name: 'Target sections:' });
    fireEvent.click(within(targets).getByRole('button', { name: 'Achievements' }));
    fireEvent.click(within(targets).getByRole('button', { name: 'Interests' }));
    fireEvent.click(within(targets).getByRole('button', { name: 'Interests' }));
    fireEvent.click(within(targets).getByRole('button', { name: 'Projects' }));
    await draftWithNotes('My order-book simulator won 2nd place.');
    expect(draftCareerIntake).toHaveBeenCalledWith(
      expect.objectContaining({ target_sections: ['projects', 'achievements'] }),
    );
    expect(screen.getByText(/The assistant drafted 2 entries/)).toBeInTheDocument();
    let cards = screen.getAllByTestId('intake-draft-review');
    expect(cards).toHaveLength(2);
    expect(cards[0]).toHaveTextContent('1 of 2');
    expect(cards[1]).toHaveTextContent('2 of 2');
    expect(cards[1]).toHaveTextContent('The project won an award.');

    // Saving one card keeps the other and the notes.
    fireEvent.click(
      within(cards[1]).getByRole('button', { name: /Commit to Career Database/i }),
    );
    await waitFor(() => expect(commitCareerIntake).toHaveBeenCalledTimes(1));
    expect(commitCareerIntake.mock.calls[0][0].section).toBe('achievements');
    expect(onProfileSynced).toHaveBeenCalledTimes(1);
    expect(await screen.findByTestId('intake-commit-banner')).toHaveTextContent(
      'Saved a new entry to Achievements in your Career Database.',
    );
    cards = screen.getAllByTestId('intake-draft-review');
    expect(cards).toHaveLength(1);
    expect(cards[0]).not.toHaveTextContent('1 of 1');
    expect(screen.getByLabelText(/Career Update Notes/i)).toHaveValue(
      'My order-book simulator won 2nd place.',
    );

    // Saving the last card lists both changes and clears the notes.
    fireEvent.click(
      within(cards[0]).getByRole('button', { name: /Commit to Career Database/i }),
    );
    await waitFor(() => expect(commitCareerIntake).toHaveBeenCalledTimes(2));
    const banner = await screen.findByTestId('intake-commit-banner');
    await waitFor(() =>
      expect(banner).toHaveTextContent('Saved 2 changes to your Career Database:'),
    );
    expect(within(banner).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'New entry in Achievements',
      'New entry in Projects and linked 1 new skill',
    ]);
    expect(within(banner).getByRole('button', { name: /Recreate Generalist Resume/i })).toBeInTheDocument();
    // One sentence for both changes, not one per section.
    expect(banner.textContent?.match(/can be recreated/g)).toHaveLength(1);
    // New projects and awards go to LinkedIn; new projects to GitHub too.
    fireEvent.click(within(banner).getByRole('button', { name: /Open LinkedIn export/i }));
    expect(onOpenDatabase).toHaveBeenLastCalledWith('linkedin');
    fireEvent.click(within(banner).getByRole('button', { name: /Open GitHub section/i }));
    expect(onOpenDatabase).toHaveBeenLastCalledWith('github');
    fireEvent.click(within(banner).getByRole('button', { name: /View in Career Database/i }));
    expect(onOpenDatabase).toHaveBeenLastCalledWith('projects');
    expect(screen.queryByTestId('intake-draft-review')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Career Update Notes/i)).toHaveValue('');

    // Discarding every card of a round that saved nothing keeps the notes.
    fireEvent.click(within(targets).getByRole('button', { name: 'Auto-detect' }));
    await draftWithNotes('Another idea.');
    expect(draftCareerIntake).toHaveBeenLastCalledWith(
      expect.objectContaining({ target_sections: [] }),
    );
    expect(screen.queryByTestId('intake-commit-banner')).not.toBeInTheDocument();
    for (const card of screen.getAllByTestId('intake-draft-review')) {
      fireEvent.click(within(card).getByRole('button', { name: /Discard Draft/i }));
    }
    expect(screen.queryByTestId('intake-draft-review')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Career Update Notes/i)).toHaveValue('Another idea.');
  });

  it('commits all drafted entries at once, confirming deletions and stopping at questions', async () => {
    const entry = (title: string, extra: Partial<IntakeEntryDraft> = {}): IntakeEntryDraft => ({
      section: 'interests',
      item: { title: { en: title }, description: { en: 'x' } },
      matched_skill_ids: [],
      suggested_new_skills: [],
      rationale: 'r',
      ...extra,
    });
    const core: IntakeCoreDraft = {
      section: 'profileCore',
      action: 'update',
      item: { tagline: { en: 'Quant engineer' }, about: { en: 'Bio' } },
      matched_skill_ids: [],
      suggested_new_skills: [],
      rationale: 'r',
    };
    const saved: string[] = [];
    const draftCareerIntake = vi.fn().mockResolvedValue({
      ...draftResponse(),
      drafts: [
        entry('Chess', { action: 'delete', item_id: 'chess-1', item_label: 'Chess' }),
        entry('Sailing'),
        core,
        entry('Piano'),
      ],
    });
    const { onProfileSynced } = renderIntake({
      draftCareerIntake,
      commitCareerIntake: vi.fn().mockImplementation(async (req) => {
        saved.push(req.item.title.en);
        return {
          section: req.section,
          item_id: 'new',
          item: req.item,
          created_skill_ids: [],
          profile: BASE_PROFILE,
          counts: BASE_COUNTS,
        };
      }),
      updateProfileCore: vi.fn().mockImplementation(async () => {
        saved.push('core');
        return { profile: BASE_PROFILE, counts: BASE_COUNTS };
      }),
      deleteProfileSectionItem: vi.fn().mockImplementation(async (section, id) => {
        saved.push(`deleted ${id}`);
        return { section, item_id: id, profile: BASE_PROFILE, counts: BASE_COUNTS };
      }),
      findSimilarEntries: vi.fn().mockImplementation(async (section, item) => ({
        section,
        matches:
          item.title.en === 'Piano'
            ? [{ item_id: 'p', label: 'Piano playing', score: 0.9, identical: false }]
            : [],
      })),
    });
    await draftWithNotes('Replace chess with sailing and piano.');

    // Deletions are named and can be called off before anything is saved.
    const commitAll = () => screen.getByRole('button', { name: /^Commit All to Database/ });
    fireEvent.click(commitAll());
    const dialog = screen.getByRole('alertdialog', {
      name: 'Delete 1 entry and save the rest?',
    });
    expect(dialog).toHaveTextContent('Chess (Interests)');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(saved).toEqual([]);

    fireEvent.click(commitAll());
    fireEvent.click(screen.getByRole('button', { name: 'Commit All' }));
    const question = await screen.findByTestId('duplicate-entry-dialog');
    expect(saved).toEqual(['Sailing', 'core']);
    expect(screen.getByText(/“Piano” needs your attention/)).toBeInTheDocument();
    fireEvent.click(within(question).getByRole('button', { name: 'Add as new' }));
    await waitFor(() => expect(saved).toEqual(['Sailing', 'core', 'Piano']));

    // The last one is deleted from its own card.
    fireEvent.click(await screen.findByRole('button', { name: /Delete from Career Database/ }));
    await waitFor(() => expect(saved.at(-1)).toBe('deleted chess-1'));
    expect(onProfileSynced).toHaveBeenCalledTimes(4);
    expect(await screen.findByTestId('intake-commit-banner')).toHaveTextContent('Saved 4 changes');
    expect(screen.getByLabelText(/Career Update Notes/i)).toHaveValue('');
  });

  it('saves and deletes everything in one go when nothing needs an answer', async () => {
    const stored: IntakeEntryDraft = {
      section: 'interests',
      item: { title: { en: 'Chess' } },
      matched_skill_ids: [],
      suggested_new_skills: [],
      rationale: 'r',
      action: 'delete',
      item_id: 'chess-1',
    };
    const deleteProfileSectionItem = vi
      .fn()
      .mockRejectedValueOnce(new Error('Database offline'))
      .mockImplementation(async (section, id) => ({
        section,
        item_id: id,
        profile: BASE_PROFILE,
        counts: BASE_COUNTS,
      }));
    renderIntake({
      draftCareerIntake: vi.fn().mockResolvedValue({
        ...draftResponse(),
        drafts: [stored, { ...stored, item_id: 'go-1', item: { title: { en: 'Go' } } }],
      }),
      deleteProfileSectionItem,
    });
    await draftWithNotes('Delete chess and go.');
    const run = () => {
      fireEvent.click(screen.getByRole('button', { name: /^Commit All to Database \(2\)/ }));
      const dialog = screen.getByRole('alertdialog', {
        name: 'Delete 2 entries?',
      });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Commit All' }));
    };
    run();
    expect(await screen.findByText('Database offline')).toBeInTheDocument();
    expect(screen.getAllByTestId('intake-delete-review')).toHaveLength(2);
    run();
    await waitFor(() =>
      expect(screen.queryByTestId('intake-delete-review')).not.toBeInTheDocument(),
    );
    expect(deleteProfileSectionItem.mock.calls.map(([, id]) => id)).toEqual([
      'chess-1',
      'chess-1',
      'go-1',
    ]);
  });

  it('answers a review request that changes nothing and marks suggested entries', async () => {
    const suggested: IntakeCoreDraft = {
      section: 'profileCore',
      action: 'update',
      item: { tagline: { en: 'Award-winning engineer' }, about: { en: 'Bio' } },
      matched_skill_ids: [],
      suggested_new_skills: [],
      rationale: 'Adds your win.',
      implied: true,
    };
    const draftCareerIntake = vi
      .fn()
      .mockResolvedValueOnce({
        ...draftResponse(),
        drafts: [],
        message: 'Your focus areas already match your profile.',
      })
      .mockResolvedValueOnce({
        ...draftResponse({ implied: true }),
        drafts: [{ ...SAMPLE_ENTRY, implied: true }, suggested],
        message: 'I drafted a project.',
      });
    renderIntake({ draftCareerIntake });
    const notes = screen.getByLabelText(/Career Update Notes/i);
    const question = 'Analyse to see if these sections are updated.';
    fireEvent.change(notes, { target: { value: question } });
    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));

    const reply = await screen.findByRole('status', { name: 'Assistant reply' });
    expect(reply).toHaveTextContent('Your focus areas already match your profile.');
    expect(screen.queryByTestId(/^intake-.*-review$/)).not.toBeInTheDocument();
    expect(notes).toHaveValue(question);
    fireEvent.click(within(reply).getByRole('button', { name: 'Dismiss reply' }));
    expect(screen.queryByRole('status', { name: 'Assistant reply' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));
    expect(await screen.findByTestId('intake-core-review')).toHaveTextContent('Suggested');
    const suggestedCard = within(screen.getByTestId('intake-draft-review'));
    // Only what waits for an answer has a color.
    expect(suggestedCard.getByText('Suggested')).not.toHaveClass('text-warning');
    expect(suggestedCard.getByText('To review')).toHaveClass('text-warning');
    expect(screen.getByText('I drafted a project.')).toBeInTheDocument();
  });

  it('updates or deletes stored entries when the notes ask for it', async () => {
    const chess = {
      _id: 'int-1',
      title: { en: 'Chess' },
      description: { en: 'Blitz.' },
      metadata: { showOnWebsite: true, displayOrder: 1 },
    };
    const update: IntakeEntryDraft = {
      section: 'interests',
      action: 'update',
      item_id: 'int-1',
      item_label: 'Chess',
      item: { ...chess, description: { en: 'Rapid and blitz.' } },
      matched_skill_ids: [],
      suggested_new_skills: [],
      rationale: 'You play rapid chess too.',
    };
    const removal: IntakeEntryDraft = {
      section: 'experiences',
      action: 'delete',
      item_id: 'exp-1',
      item_label: 'Intern · Acme',
      item: {
        _id: 'exp-1',
        title: { en: 'Intern' },
        company: { en: 'Acme' },
        timeline: { startDate: '2024-01', endDate: '2024-06' },
      },
      matched_skill_ids: [],
      suggested_new_skills: [],
      rationale: 'You asked to remove the Acme internship.',
    };
    const findSimilarEntries = vi.fn();
    const commitCareerIntake = vi.fn().mockImplementation(async (req) => ({
      section: req.section,
      item_id: req.item_id,
      item: req.item,
      created_skill_ids: [],
      profile: BASE_PROFILE,
      counts: BASE_COUNTS,
      updated: true,
    }));
    const deleteProfileSectionItem = vi
      .fn()
      .mockRejectedValueOnce(new Error('Item not found'))
      .mockResolvedValue({
        section: 'experiences',
        item_id: 'exp-1',
        deleted: true,
        cleaned_skill_refs: 0,
        profile: BASE_PROFILE,
        counts: BASE_COUNTS,
      });
    renderIntake({
      draftCareerIntake: vi
        .fn()
        .mockResolvedValueOnce({ ...draftResponse(update, [removal]) })
        .mockResolvedValueOnce(draftResponse(removal)),
      findSimilarEntries,
      commitCareerIntake,
      deleteProfileSectionItem,
    });

    await draftWithNotes('I play rapid chess too. Remove the Acme internship.');
    const updateCard = screen.getByTestId('intake-draft-review');
    // The edge of a card has the color of its state: only a deletion is red.
    expect(within(updateCard).getByText('Update')).toBeInTheDocument();
    expect(within(updateCard).getByText('To review')).toBeInTheDocument();
    expect(updateCard).toHaveClass('border-l-amber-500');
    expect(within(updateCard).getByTestId('intake-update-target')).toHaveTextContent(
      'Updating “Chess” as your notes asked: review the changes before saving.',
    );
    expect(
      within(updateCard).queryByRole('button', { name: 'Save as a new entry instead' }),
    ).not.toBeInTheDocument();
    const deleteCard = screen.getByTestId('intake-delete-review');
    expect(within(deleteCard).getByText('Delete')).toBeInTheDocument();
    expect(within(deleteCard).queryByText('To review')).not.toBeInTheDocument();
    expect(deleteCard).toHaveClass('border-l-red-500');
    expect(deleteCard).toHaveTextContent('Remove “Intern · Acme” from Experiences?');
    expect(deleteCard).toHaveTextContent('Acme');
    expect(deleteCard).toHaveTextContent('You asked to remove the Acme internship.');
    expect(deleteCard).toHaveTextContent('2 of 2');

    // The update goes to the stored entry without a duplicate check.
    fireEvent.click(
      within(updateCard).getByRole('button', { name: /Update in Career Database/i }),
    );
    await waitFor(() => expect(commitCareerIntake).toHaveBeenCalledTimes(1));
    expect(findSimilarEntries).not.toHaveBeenCalled();
    expect(commitCareerIntake.mock.calls[0][0]).toMatchObject({
      section: 'interests',
      item_id: 'int-1',
      item: { description: { en: 'Rapid and blitz.' } },
    });

    // A failed delete keeps the card; confirming again removes the entry.
    const deleteButton = within(deleteCard).getByRole('button', {
      name: /Delete from Career Database/i,
    });
    fireEvent.click(deleteButton);
    expect(await within(deleteCard).findByRole('alert')).toHaveTextContent('Item not found');
    fireEvent.click(deleteButton);
    await waitFor(() => expect(deleteProfileSectionItem).toHaveBeenCalledTimes(2));
    expect(deleteProfileSectionItem).toHaveBeenLastCalledWith('experiences', 'exp-1');
    const banner = await screen.findByTestId('intake-commit-banner');
    expect(within(banner).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Updated an entry in Interests',
      'Deleted an entry from Experiences',
    ]);
    // Updates and deletions offer the same rebuilds as new entries, said once.
    expect(within(banner).getByRole('button', { name: /Recreate Generalist Resume/i })).toBeInTheDocument();
    expect(within(banner).getByRole('button', { name: /Recreate Master CV/i })).toBeInTheDocument();
    expect(banner).toHaveTextContent(
      'Your Generalist Online Resume and Master CV can be recreated with these changes.',
    );
    expect(banner).toHaveTextContent('LinkedIn keeps deleted entries until you remove them there.');
    expect(within(banner).getByRole('button', { name: /Open LinkedIn export/i })).toBeInTheDocument();
    expect(within(banner).queryByRole('button', { name: /Open GitHub section/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId('intake-delete-review')).not.toBeInTheDocument();

    // "Keep it" closes a delete without removing anything.
    await draftWithNotes('Remove the Acme internship.');
    expect(screen.getByTestId('intake-delete-review')).toHaveTextContent(
      'Remove “Intern · Acme” from Experiences?',
    );
    expect(screen.getByTestId('intake-delete-review')).not.toHaveTextContent('1 of 1');
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByTestId('intake-delete-review')).not.toBeInTheDocument();
    expect(deleteProfileSectionItem).toHaveBeenCalledTimes(2);
    expect(screen.getByLabelText(/Career Update Notes/i)).toHaveValue('Remove the Acme internship.');
  });

  it('rewrites the tagline and about and saves them to Profile Core', async () => {
    const coreDraft: IntakeCoreDraft = {
      section: 'profileCore',
      action: 'update',
      item: {
        tagline: { en: 'Quant engineer', fr: 'Ingénieur quant', 'pt-br': 'Engenheiro quant' },
        about: { en: 'Bio', fr: 'Bio', 'pt-br': 'Bio' },
      },
      matched_skill_ids: [],
      suggested_new_skills: [],
      rationale: 'Leads with your quant focus.',
      star_gaps: ['Which result should the about lead with?'],
      item_label: 'Tagline & About',
    };
    const draftCareerIntake = vi.fn().mockResolvedValue({
      ...draftResponse(),
      drafts: [coreDraft],
    });
    const updateProfileCore = vi
      .fn()
      .mockRejectedValueOnce(new Error('Profile Core validation failed'))
      .mockResolvedValue({ profile: BASE_PROFILE, counts: BASE_COUNTS });
    const { onOpenDatabase, onProfileSynced } = renderIntake({
      draftCareerIntake,
      updateProfileCore,
    });

    const targets = screen.getByRole('group', { name: 'Target sections:' });
    fireEvent.click(within(targets).getByRole('button', { name: 'Tagline & About' }));
    fireEvent.change(screen.getByLabelText(/Career Update Notes/i), {
      target: { value: 'Make my tagline about quant work.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));
    const card = await screen.findByTestId('intake-core-review');
    expect(draftCareerIntake).toHaveBeenCalledWith(
      expect.objectContaining({ target_sections: ['profileCore'] }),
    );
    expect(card).toHaveTextContent('Tagline & About');
    expect(card).toHaveTextContent('Leads with your quant focus.');
    expect(within(card).getByTestId('intake-star-gaps')).toHaveTextContent(
      'Which result should the about lead with?',
    );
    const tagline = within(card).getByLabelText(/^Tagline/);
    expect(tagline).toHaveValue('Quant engineer');
    fireEvent.change(tagline, { target: { value: 'Quant engineer & builder' } });
    fireEvent.click(within(card).getByRole('button', { name: 'fr' }));
    expect(within(card).getByLabelText(/^Tagline/)).toHaveValue('Ingénieur quant');

    const save = within(card).getByRole('button', { name: /Update Tagline & About/i });
    fireEvent.click(save);
    expect(await within(card).findByRole('alert')).toHaveTextContent(
      'Profile Core validation failed',
    );
    fireEvent.click(save);
    await waitFor(() => expect(updateProfileCore).toHaveBeenCalledTimes(2));
    expect(updateProfileCore).toHaveBeenLastCalledWith(
      expect.objectContaining({
        name: BASE_PROFILE.name,
        contact: expect.objectContaining({ email: BASE_PROFILE.contact?.email }),
        i18n_strings: {
          tagline: { ...coreDraft.item.tagline, en: 'Quant engineer & builder' },
          about: coreDraft.item.about,
        },
      }),
    );
    expect(onProfileSynced).toHaveBeenCalledWith(BASE_PROFILE, BASE_COUNTS);
    const banner = await screen.findByTestId('intake-commit-banner');
    expect(banner).toHaveTextContent('Updated your tagline and about in your Career Database.');
    expect(within(banner).getByRole('button', { name: /Recreate Master CV/i })).toBeInTheDocument();
    fireEvent.click(within(banner).getByRole('button', { name: /View in Career Database/i }));
    expect(onOpenDatabase).toHaveBeenLastCalledWith('core');
    expect(screen.queryByTestId('intake-core-review')).not.toBeInTheDocument();
  });

  it('needs a loaded profile to save the tagline and about', async () => {
    const coreDraft: IntakeCoreDraft = {
      section: 'profileCore',
      item: { tagline: { en: 'Quant engineer' }, about: { en: 'Bio' } },
      matched_skill_ids: [],
      suggested_new_skills: [],
      rationale: 'Shorter tagline.',
    };
    renderIntake(
      { draftCareerIntake: vi.fn().mockResolvedValue({ ...draftResponse(), drafts: [coreDraft] }) },
      { profile: null },
    );
    fireEvent.change(screen.getByLabelText(/Career Update Notes/i), {
      target: { value: 'Shorter tagline please.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Draft Entry/i }));
    const card = await screen.findByTestId('intake-core-review');
    expect(within(card).queryByTestId('intake-star-gaps')).not.toBeInTheDocument();
    const save = within(card).getByRole('button', { name: /Update Tagline & About/i });
    expect(save).toBeDisabled();
    expect(save).toHaveAttribute('title', 'Load your Career Database profile first');
    fireEvent.click(within(card).getByRole('button', { name: /Discard Draft/i }));
    expect(screen.queryByTestId('intake-core-review')).not.toBeInTheDocument();
  });

  it('labels the fields of each card on its own when two entries share a section', async () => {
    const { container } = renderIntake({
      draftCareerIntake: vi.fn().mockResolvedValue(
        draftResponse({}, [{ ...SAMPLE_ENTRY, item: { ...SAMPLE_ENTRY.item, url: '' } }]),
      ),
    });
    await draftWithNotes();
    const cards = screen.getAllByTestId('intake-draft-review');
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      for (const label of [/^Project Name/, /^Project \/ Repository URL/, /^Start Date/, /^End Date/]) {
        expect(card).toContainElement(within(card).getByRole('textbox', { name: label }));
      }
    }
    const ids = [...container.querySelectorAll('[id]')].map(({ id }) => id);
    expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([]);
  });

  it('shows what a draft leaves open right away, and saves nothing until it is filled in', async () => {
    const commitSpy = vi.fn();
    renderIntake({
      draftCareerIntake: vi.fn().mockResolvedValue(
        draftResponse({
          item: {
            ...SAMPLE_ENTRY.item,
            name: { en: '', fr: '', 'pt-br': '' },
            timeline: { startDate: '2025', endDate: '' },
          },
        }),
      ),
      commitCareerIntake: commitSpy,
    });
    await draftWithNotes();
    const focused = document.activeElement;
    const name = screen.getByRole('textbox', { name: /^Project Name/ });
    const start = screen.getByRole('textbox', { name: /^Start Date/ });
    // The card says so once it is drawn.
    await waitFor(() =>
      expect(name).toHaveAccessibleDescription('Enter the name of the project.'),
    );
    expect(start).toHaveValue('2025');
    expect(start).toHaveAccessibleDescription(/^Enter the month it started/);
    expect(screen.getByRole('textbox', { name: /^End Date/ })).toHaveAccessibleDescription(
      /or select Present/,
    );
    expect(document.activeElement).toBe(focused);
    fireEvent.click(screen.getByRole('button', { name: /^Commit to Career/ }));
    expect(name).toHaveFocus();
    expect(commitSpy).not.toHaveBeenCalled();
  });

  describe('links the assistant wrote', () => {
    const MADE_UP = 'https://github.com/PLLima/order-book-pro';
    const commit = () => screen.getByRole('button', { name: /^(Commit to|Update in) Career/ });
    const linkField = () => screen.getByRole('textbox', { name: 'Project / Repository URL' });
    const savedLinks: unknown[] = [];

    function renderDraft(overrides: Partial<IntakeEntryDraft>, more: IntakeEntryDraft[] = []) {
      savedLinks.length = 0;
      return renderIntake({
        draftCareerIntake: vi.fn().mockResolvedValue(draftResponse(overrides, more)),
        findSimilarEntries: vi.fn().mockResolvedValue({ section: 'projects', matches: [] }),
        commitCareerIntake: vi.fn().mockImplementation(async (req) => {
          savedLinks.push(req.item.url);
          return {
            section: 'projects',
            item_id: 'new',
            item: req.item,
            created_skill_ids: [],
            profile: BASE_PROFILE,
            counts: BASE_COUNTS,
          };
        }),
      });
    }

    it('are left out, shown, and used only when the user says so', async () => {
      renderDraft({ item: { ...SAMPLE_ENTRY.item, url: '' }, left_out_link: MADE_UP });
      await draftWithNotes();
      expect(linkField()).toHaveValue('');
      const notice = screen.getByTestId('intake-left-out-link');
      expect(notice).toHaveTextContent('not in the text of your notes and files');
      expect(within(notice).getByRole('link', { name: 'Open Link' })).toHaveAttribute(
        'href',
        MADE_UP,
      );
      fireEvent.click(within(notice).getByRole('button', { name: 'Use This Link' }));
      expect(linkField()).toHaveValue(MADE_UP);
      expect(screen.queryByTestId('intake-left-out-link')).not.toBeInTheDocument();
      fireEvent.click(commit());
      await waitFor(() => expect(savedLinks).toEqual([MADE_UP]));
    });

    it('do not replace the link of a stored entry by themselves', async () => {
      const stored = String(SAMPLE_ENTRY.item.url);
      renderDraft({
        action: 'update',
        item_id: 'p1',
        item_label: 'Order Book Simulator',
        left_out_link: MADE_UP,
      });
      await draftWithNotes();
      expect(linkField()).toHaveValue(stored);
      fireEvent.click(screen.getByRole('button', { name: 'Use This Link' }));
      expect(linkField()).toHaveValue(MADE_UP);
      expect(screen.queryByTestId('intake-left-out-link')).not.toBeInTheDocument();
    });

    it('are only named when they are no web address', async () => {
      renderDraft({ item: { ...SAMPLE_ENTRY.item, url: '' }, left_out_link: 'not provided' });
      await draftWithNotes();
      const notice = screen.getByTestId('intake-left-out-link');
      expect(notice).toHaveTextContent('not a web address');
      expect(notice).toHaveTextContent('not provided');
      expect(within(notice).queryByRole('button')).not.toBeInTheDocument();
      expect(within(notice).queryByRole('link')).not.toBeInTheDocument();
      // One the user types ends it.
      fireEvent.change(linkField(), { target: { value: 'example.com' } });
      expect(screen.queryByTestId('intake-left-out-link')).not.toBeInTheDocument();
    });

    it('are checked like typed ones before a draft is saved, alone or with others', async () => {
      const { container } = renderDraft({}, [
        { ...SAMPLE_ENTRY, item: { ...SAMPLE_ENTRY.item, url: '' } },
      ]);
      await draftWithNotes();
      const [first] = screen.getAllByRole('textbox', { name: 'Project / Repository URL' });
      fireEvent.change(first, { target: { value: 'htps://example.com' } });
      fireEvent.click(screen.getByRole('button', { name: /^Commit All to Database/ }));
      expect(await screen.findByText(/needs your attention/)).toBeInTheDocument();
      expect(savedLinks).toEqual([]);
      expect(first).toHaveFocus();
      expect(first).toHaveAccessibleDescription(/Enter a complete web address/);

      fireEvent.change(first, { target: { value: 'example.com' } });
      fireEvent.click(screen.getByRole('button', { name: /^Commit All to Database/ }));
      await waitFor(() => expect(savedLinks).toHaveLength(2));
      expect(container.querySelector('[aria-invalid]')).toBeNull();
    });
  });
});
