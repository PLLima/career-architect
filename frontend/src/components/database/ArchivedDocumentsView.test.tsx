import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ArchivedDocument } from '../../api/profileTypes';
import { ArchivedDocumentsView } from './ArchivedDocumentsView';
import { browseItems, defaultState, type BrowseState } from '../../utils/browse';
import {
  DOCUMENT_BROWSE,
  cleanName,
  documentText,
  documentTone,
  documentType,
} from './documentBrowse';
import { accessibilityProblems } from '../../test/axe';
import { chooseOption, selectedValue } from '../../test/selectMenu';

const SAMPLE_RESUMES: ArchivedDocument[] = [
  {
    id: 'r-master',
    collection: 'resumes',
    target_language: 'pt-br',
    target_role: 'Master CV',
    target_company: 'none',
    target_country: 'none',
    template_used: 'master_cv',
    generated_at: '2026-12-10T10:00:00Z',
    pdf_url: 'https://res.cloudinary.com/demo/raw/upload/master.pdf',
    has_latex: true,
    applications: [],
  },
  {
    id: 'r-gen',
    collection: 'resumes',
    target_language: 'en',
    target_role: 'Generalist Online Resume',
    target_company: 'none',
    target_country: 'none',
    template_used: 'generalist_online_resume',
    generated_at: '2026-12-12T10:00:00Z',
    pdf_url: 'https://res.cloudinary.com/demo/raw/upload/gen.pdf',
    has_latex: true,
    applications: [],
  },
  {
    id: 'r-jp',
    collection: 'resumes',
    target_language: 'en',
    target_role: 'Quant Research Analyst',
    target_company: 'JPMorganChase',
    target_country: 'France',
    template_used: 'targeted_resume',
    generated_at: '2026-12-14T18:00:00Z',
    pdf_url: 'https://res.cloudinary.com/demo/raw/upload/jp.pdf',
    has_latex: true,
    applications: [],
  },
  {
    id: 'r-handout',
    collection: 'resumes',
    target_language: 'fr',
    target_role: 'Ingénieur Systèmes',
    target_company: 'Airbus',
    target_country: 'Germany',
    template_used: 'networking_resume',
    generated_at: '2026-12-13T12:00:00Z',
    pdf_url: '',
    has_latex: false,
    applications: [],
  },
];

const SAMPLE_LETTERS: ArchivedDocument[] = [
  {
    id: 'cl-jp',
    collection: 'coverLetters',
    target_language: 'en',
    target_role: 'Quant Research Analyst',
    target_company: 'JPMorganChase',
    target_country: 'France',
    template_used: 'cover_letter',
    generated_at: '2026-12-14T18:10:00Z',
    pdf_url: 'https://res.cloudinary.com/demo/raw/upload/cl-jp.pdf',
    has_latex: true,
    applications: [],
  },
  {
    id: 'cl-airbus',
    collection: 'coverLetters',
    target_language: 'fr',
    target_role: 'Stage IA',
    target_company: 'Airbus',
    target_country: 'Germany',
    template_used: 'cover_letter',
    generated_at: '2026-12-11T09:00:00Z',
    pdf_url: 'https://res.cloudinary.com/demo/raw/upload/cl-airbus.pdf',
    has_latex: true,
    applications: [],
  },
];

describe('what saved documents are browsed by', () => {
  const first = (patch: Partial<BrowseState>) =>
    browseItems(DOCUMENT_BROWSE, SAMPLE_RESUMES, { ...defaultState(DOCUMENT_BROWSE), ...patch }, null)[0]
      .id;

  it('names the types and drops what only says that there is nothing', () => {
    expect(cleanName('none')).toBe('');
    expect(cleanName(null)).toBe('');
    expect(cleanName('unknown-company')).toBe('');
    expect(cleanName('JPMorganChase')).toBe('JPMorganChase');
    expect([...SAMPLE_RESUMES, SAMPLE_LETTERS[0]].map(documentType)).toEqual([
      'Master CV',
      'Generalist Online Resume',
      'Targeted ATS Resume',
      'Networking Handout',
      'Cover Letter',
    ]);
    expect(documentText(SAMPLE_RESUMES[0])).toContain('Portuguese');
  });

  it.each([
    ['date', 'desc', 'r-jp'],
    ['date', 'asc', 'r-master'],
    ['title', 'asc', 'r-gen'],
    ['type', 'asc', 'r-gen'],
    ['language', 'desc', 'r-master'],
    ['company', 'desc', 'r-jp'],
    ['country', 'desc', 'r-handout'],
  ] as const)('sorts by %s, %s', (sortBy, sortDir, id) => {
    expect(first({ sortBy, sortDir })).toBe(id);
  });
});

/** The notice about saved files; the number of documents shown is a status too. */
const findNotice = (text: string) =>
  waitFor(() => {
    const notice = screen.getAllByRole('status').find((area) => area.textContent.includes(text));
    expect(notice).toBeDefined();
    return notice!;
  });

describe('ArchivedDocumentsView', () => {
  it('separates Resumes & CVs from Cover Letters, formats enums, filters, sorts, and renders PDF preview cards', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockResolvedValue(undefined);
    const getPreviewUrl = vi.fn(
      (col: string, id: string) =>
        `http://127.0.0.1:8000/api/profile/documents/${col}/${id}/preview.png`,
    );

    render(
      <ArchivedDocumentsView
        resumes={SAMPLE_RESUMES}
        coverLetters={SAMPLE_LETTERS}
        loading={false}
        getPreviewUrl={getPreviewUrl}
        onDelete={onDelete}
      />,
    );

    // Defaults to Resumes & CVs tab in List view with human-readable template names
    expect(screen.getByTestId('archive-list-view')).toBeInTheDocument();
    expect(screen.getByText('Quant Research Analyst')).toBeInTheDocument();
    expect(screen.getAllByText('Master CV').length).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByText('Generalist Online Resume').length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/^none$/i)).not.toBeInTheDocument();

    // Filter resumes by Language, Type, Company, Country, and Date interval
    chooseOption(screen.getByLabelText('Language'), 'English');
    expect(screen.getByText(/Showing 2 of 4 resume/i)).toBeInTheDocument();

    chooseOption(screen.getByLabelText('Type'), 'Targeted ATS Resume');
    expect(screen.getByText(/Showing 1 of 4 resume/i)).toBeInTheDocument();

    chooseOption(screen.getByLabelText('Company'), 'JPMorganChase');
    chooseOption(screen.getByLabelText('Country'), 'France');
    fireEvent.change(screen.getByLabelText('Saved from'), { target: { value: '2026-12-14' } });
    fireEvent.change(screen.getByLabelText('Saved until'), { target: { value: '2026-12-14' } });
    expect(screen.getByText(/Showing 1 of 4 resume/i)).toBeInTheDocument();

    // Out-of-range date yields empty filter message, then Clear filters restores all 4
    fireEvent.change(screen.getByLabelText('Saved from'), {
      target: { value: '2026-12-20' },
    });
    expect(
      screen.getByText(/No documents match the current filters/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Clear filters/i }));
    expect(screen.getByText(/Showing 4 of 4 resume/i)).toBeInTheDocument();

    // Toggle sort direction and criterion
    chooseOption(screen.getByLabelText('Sort by'), 'Type');
    expect(selectedValue(screen.getByLabelText('Sort by'))).toBe('type');
    await user.click(
      screen.getByRole('button', { name: /Sort ascending/i }),
    );
    expect(screen.getByRole('button', { name: /Sort descending/i })).toBeInTheDocument();

    // Switch to Cards view with PDF previews + verify image fallback & retry on load error
    await user.click(screen.getByRole('button', { name: /^Cards$/i }));
    expect(screen.getByTestId('archive-cards-view')).toBeInTheDocument();
    const previewImg = screen.getByAltText(
      /Page 1 preview of Quant Research Analyst/i,
    ) as HTMLImageElement;
    expect(previewImg.src).toContain(
      '/api/profile/documents/resumes/r-jp/preview.png',
    );
    fireEvent.error(previewImg);
    expect(await screen.findByText(/Preview unavailable/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Retry preview/i }));
    expect(
      (
        screen.getByAltText(
          /Page 1 preview of Quant Research Analyst/i,
        ) as HTMLImageElement
      ).src,
    ).toContain('?r=1');
    expect(screen.getByText(/No PDF attached/i)).toBeInTheDocument();

    // Switch to Cover Letters tab (no Type filter shown) and delete a cover letter
    await user.click(screen.getByRole('tab', { name: /Cover Letters/i }));
    expect(screen.queryByLabelText('Type')).not.toBeInTheDocument();
    expect(screen.getByText('Stage IA')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Delete Stage IA/i }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent(
      '“Stage IA” (Airbus) is deleted for good, and so is its published PDF.',
    );
    await user.click(screen.getByRole('button', { name: 'Delete Cover Letter' }));
    expect(onDelete).toHaveBeenCalledWith('coverLetters', 'cl-airbus');
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
  });

  it('asks before it deletes, and says in the dialog why a document is still there', async () => {
    const letter = {
      ...SAMPLE_LETTERS[0],
      pdf_url: '',
      applications: [
        { id: 'a-1', stage: 'documents', state: 'waiting' } as const,
        { id: 'a-2', stage: 'preparation', state: 'to_do' } as const,
      ],
    };
    const view = (letters: ArchivedDocument[]) => (
      <ArchivedDocumentsView
        initialCollection="coverLetters"
        resumes={[]}
        coverLetters={letters}
        loading={false}
        onDelete={onDelete}
      />
    );
    const onDelete = vi.fn().mockRejectedValueOnce(new Error('Cloudinary did not answer.'));
    const { rerender } = render(view([letter]));
    const button = screen.getByRole('button', { name: 'Delete Quant Research Analyst' });
    button.focus();
    fireEvent.click(button);
    const dialog = within(screen.getByRole('alertdialog', { name: 'Delete this cover letter?' }));
    expect(
      dialog.getByText(/is deleted for good\. Its applications stay, and say that/),
    ).toBeInTheDocument();
    fireEvent.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(button).toHaveFocus();
    expect(onDelete).not.toHaveBeenCalled();

    fireEvent.click(button);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Cover Letter' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Cloudinary did not answer.');

    onDelete.mockImplementation(async () => rerender(view([])));
    fireEvent.click(screen.getByRole('button', { name: 'Delete Cover Letter' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    // The focus moves a moment after the dialog is gone.
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Saved Documents Archive' })).toHaveFocus(),
    );
  });

  it('marks whose turn it is with the applications of a document', () => {
    const at = (state: 'waiting' | 'to_do' | 'rejected') =>
      ({ id: state, stage: 'documents', state }) as const;
    const toneOf = (...applications: ArchivedDocument['applications']) =>
      documentTone({ ...SAMPLE_RESUMES[0], applications });
    expect(toneOf()).toBe('neutral');
    expect(toneOf(at('rejected'))).toBe('neutral');
    expect(toneOf(at('rejected'), at('waiting'))).toBe('theirs');
    expect(toneOf(at('waiting'), at('to_do'))).toBe('yours');
  });

  it('finds documents by where their applications stand, and by any word', async () => {
    const user = userEvent.setup();
    const [master, generalist, quant, handout] = SAMPLE_RESUMES;
    render(
      <main>
        <ArchivedDocumentsView
          resumes={[
            master,
            generalist,
            { ...quant, applications: [{ id: 'a-1', stage: 'documents', state: 'waiting' }] },
            {
              ...handout,
              applications: [
                { id: 'a-2', stage: 'preparation', state: 'withdrawn' },
                { id: 'a-3', stage: 'documents', state: 'waiting' },
              ],
            },
          ]}
          coverLetters={SAMPLE_LETTERS}
          loading={false}
          onDelete={vi.fn()}
        />
      </main>,
    );
    const shown = () =>
      SAMPLE_RESUMES.filter((doc) => screen.queryByText(doc.target_role)).map(({ id }) => id);
    const status = screen.getByLabelText('Application status');
    for (const [option, found] of [
      ['Sent, awaiting an answer', ['r-jp', 'r-handout']],
      ['Not used', ['r-handout']],
      ['No application', ['r-master', 'r-gen']],
    ] as const) {
      chooseOption(status, option);
      expect(
        SAMPLE_RESUMES.filter(({ id }) => (found as readonly string[]).includes(id)).length,
      ).toBe(found.length);
      expect(screen.getByText(`Showing ${found.length} of 4 resumes`)).toBeInTheDocument();
    }
    chooseOption(status, 'All statuses');
    await user.type(screen.getByRole('searchbox'), 'airbus french');
    expect(shown()).toEqual(['r-handout']);
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('paginates large archives with a per-page selector and resets on tab or filter changes', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockResolvedValue(undefined);
    const getPreviewUrl = vi.fn((col: string, id: string) => `http://127.0.0.1:8000/${col}/${id}.png`);
    const manyResumes: ArchivedDocument[] = Array.from({ length: 30 }, (_, index) => ({
      ...SAMPLE_RESUMES[2],
      id: `bulk-${index}`,
      target_role: `Bulk Role ${String(index).padStart(2, '0')}`,
      target_language: index % 2 === 0 ? 'en' : 'fr',
      generated_at: new Date(Date.UTC(2026, 0, 1, index)).toISOString(),
    }));
    const { rerender } = render(
      <ArchivedDocumentsView
        resumes={manyResumes}
        coverLetters={SAMPLE_LETTERS}
        loading={false}
        getPreviewUrl={getPreviewUrl}
        onDelete={onDelete}
      />,
    );

    const nav = screen.getByRole('navigation', { name: 'Resumes pages' });
    expect(within(nav).getByText('1–24 of 30 resumes')).toBeInTheDocument();
    // Newest first: page 1 renders only the 24 most recent rows.
    expect(screen.getByText('Bulk Role 29')).toBeInTheDocument();
    expect(screen.queryByText('Bulk Role 05')).not.toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Previous page' })).toBeDisabled();
    expect(within(nav).getByRole('button', { name: 'Page 1' })).toHaveAttribute('aria-current', 'page');

    await user.click(within(nav).getByRole('button', { name: 'Next page' }));
    expect(within(nav).getByText('25–30 of 30 resumes')).toBeInTheDocument();
    expect(screen.getByText('Bulk Role 05')).toBeInTheDocument();
    expect(screen.queryByText('Bulk Role 29')).not.toBeInTheDocument();
    expect(within(nav).getByRole('button', { name: 'Next page' })).toBeDisabled();

    // Cards view only requests previews for the current page.
    await user.click(screen.getByRole('button', { name: /Cards/i }));
    expect(screen.getByTestId('archive-cards-view').children).toHaveLength(6);

    await user.click(within(nav).getByRole('button', { name: 'Previous page' }));
    expect(screen.getByTestId('archive-cards-view').children).toHaveLength(24);
    chooseOption(within(nav).getByLabelText('Per page'), '12');
    expect(screen.getByTestId('archive-cards-view').children).toHaveLength(12);
    await user.click(within(nav).getByRole('button', { name: 'Page 3' }));
    expect(within(nav).getByText('25–30 of 30 resumes')).toBeInTheDocument();

    // Filters jump back to page 1 and the bar disappears when one page suffices.
    chooseOption(screen.getByLabelText('Language'), 'English');
    const filteredNav = screen.getByRole('navigation', { name: 'Resumes pages' });
    expect(within(filteredNav).getByText('1–12 of 15 resumes')).toBeInTheDocument();
    chooseOption(screen.getByLabelText('Language'), 'All languages');

    await user.click(screen.getByRole('tab', { name: /Cover Letters/i }));
    expect(screen.queryByRole('navigation', { name: /pages/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Resumes/i }));
    expect(
      within(screen.getByRole('navigation', { name: 'Resumes pages' })).getByText('1–12 of 30 resumes'),
    ).toBeInTheDocument();

    // A page emptied by deletions is clamped to the last remaining page.
    await user.click(screen.getByRole('button', { name: 'Page 3' }));
    rerender(
      <ArchivedDocumentsView
        resumes={manyResumes.slice(0, 20)}
        coverLetters={SAMPLE_LETTERS}
        loading={false}
        getPreviewUrl={getPreviewUrl}
        onDelete={onDelete}
      />,
    );
    expect(
      within(screen.getByRole('navigation', { name: 'Resumes pages' })).getByText('13–20 of 20 resumes'),
    ).toBeInTheDocument();
  });

  it('enlarges a saved document inside the app and pages through it', async () => {
    const user = userEvent.setup();
    // The lightbox reads the PDF for its selectable text; here it is not found.
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(null, { status: 404 }));
    vi.stubGlobal('fetch', fetchMock);
    const fetchPageCount = vi.fn().mockResolvedValueOnce(2).mockRejectedValueOnce(new Error('x'));
    render(
      <ArchivedDocumentsView
        resumes={SAMPLE_RESUMES}
        coverLetters={[]}
        loading={false}
        getPreviewUrl={(_col, id) => `http://127.0.0.1:8000/${id}/preview.png`}
        getPdfUrl={(_col, id) => `http://127.0.0.1:8000/${id}/pdf`}
        getOpenUrl={(_col, id) => `http://127.0.0.1:8000/${id}/open`}
        getPageUrl={(_col, id, page, dpi) => `http://127.0.0.1:8000/${id}/pages/${page}.png?dpi=${dpi}`}
        fetchPageCount={fetchPageCount}
        onDelete={vi.fn()}
      />,
    );
    // The list has no picture to select, so it has a button.
    const preview = screen.getByRole('button', { name: 'Preview: Quant Research Analyst' });
    expect(screen.getAllByRole('button', { name: /^Preview: / })).toHaveLength(
      SAMPLE_RESUMES.filter((doc) => doc.pdf_url || doc.has_latex).length,
    );
    await user.click(preview);

    const dialog = screen.getByRole('dialog', { name: 'Quant Research Analyst' });
    expect(await within(dialog).findByText('Page 1 of 2')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Next page' }));
    expect(within(dialog).getByRole('img')).toHaveAttribute(
      'src',
      'http://127.0.0.1:8000/r-jp/pages/2.png?dpi=115',
    );
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(preview).toHaveFocus();

    // Without a page count the first page still shows.
    await user.click(screen.getByRole('button', { name: /^Cards$/i }));
    await user.click(screen.getByRole('button', { name: 'Enlarge Quant Research Analyst' }));
    expect(screen.getByRole('dialog').querySelector('img')).toHaveAttribute(
      'src',
      'http://127.0.0.1:8000/r-jp/pages/1.png?dpi=115',
    );
    expect(
      screen.getByRole('link', { name: 'Open PDF: Quant Research Analyst' }),
    ).toHaveAttribute('href', 'http://127.0.0.1:8000/r-jp/open');
    expect(fetchMock).toHaveBeenCalledWith('http://127.0.0.1:8000/r-jp/pdf', expect.anything());
    vi.unstubAllGlobals();
  });

  it('downloads one document or every one the tab and filters show', async () => {
    const onSaveDocuments = vi
      .fn()
      .mockResolvedValueOnce({
        mode: 'tauri_folder',
        destinationDir: '/home/ada/Downloads',
        savedFiles: ['quant-research-analyst_en_resume.pdf'],
        count: 1,
        labels: ['Quant Research Analyst'],
      })
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('The chosen folder cannot be written to.'))
      .mockResolvedValueOnce({
        mode: 'browser_download',
        destinationDir: 'Downloads',
        savedFiles: ['a.pdf', 'b.pdf'],
        count: 2,
        labels: ['A', 'B'],
      });
    render(
      <main>
        <ArchivedDocumentsView
          resumes={SAMPLE_RESUMES}
          coverLetters={SAMPLE_LETTERS}
          loading={false}
          onDelete={vi.fn()}
          onSaveDocuments={onSaveDocuments}
        />
      </main>,
    );

    // A document without a PDF has nothing to download and is left out of "all".
    expect(screen.queryByRole('button', { name: 'Download Ingénieur Systèmes' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download all shown (3)' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Download Quant Research Analyst' }));
    const saved = await findNotice(
      'Saved quant-research-analyst_en_resume.pdf to /home/ada/Downloads.',
    );
    expect(onSaveDocuments).toHaveBeenLastCalledWith([SAMPLE_RESUMES[2]]);
    expect(within(saved).getByRole('button', { name: 'Open Folder' })).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);

    // "All shown" follows the filters, on every page: a cancelled picker keeps the last notice.
    chooseOption(screen.getByLabelText('Language'), 'English');
    fireEvent.click(screen.getByRole('button', { name: 'Download all shown (2)' }));
    await waitFor(() => expect(onSaveDocuments).toHaveBeenCalledTimes(2));
    expect(onSaveDocuments).toHaveBeenLastCalledWith([SAMPLE_RESUMES[2], SAMPLE_RESUMES[1]]);
    await findNotice('Saved quant-research-analyst');

    fireEvent.click(screen.getByRole('button', { name: 'Download all shown (2)' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The chosen folder cannot be written to.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss save error' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // The cover letters tab downloads its own documents, from the cards too.
    fireEvent.click(screen.getByRole('tab', { name: /Cover Letters/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    fireEvent.click(screen.getByRole('button', { name: /^Download all shown/ }));
    await findNotice('Downloading 2 files.');
    expect(onSaveDocuments.mock.calls[3][0].every((doc: ArchivedDocument) => doc.collection === 'coverLetters')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Open Folder' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Download Quant Research Analyst/ }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss save notice' }));
    expect(screen.queryByText(/^Downloading/)).not.toBeInTheDocument();
  });

  it('renders loading and empty states cleanly', async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ArchivedDocumentsView
        resumes={[]}
        coverLetters={[]}
        loading={true}
        onDelete={async () => {}}
      />,
    );
    expect(screen.getByText(/Loading archived documents/i)).toBeInTheDocument();

    rerender(
      <ArchivedDocumentsView
        resumes={[]}
        coverLetters={[]}
        loading={false}
        onDelete={async () => {}}
      />,
    );
    expect(
      screen.getByText(/No saved resumes yet/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Cover Letters/i }));
    expect(
      screen.getByText(/No saved cover letters yet/i),
    ).toBeInTheDocument();
  });
});
