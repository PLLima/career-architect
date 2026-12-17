import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ArchivedDocument } from '../../api/profileTypes';
import { ArchivedDocumentsView } from './ArchivedDocumentsView';
import {
  DEFAULT_ARCHIVE_FILTERS,
  cleanArchiveField,
  filterAndSortArchivedDocuments,
  getDocumentTypeLabel,
} from './archivedDocumentsFilter';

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
  },
  {
    id: 'r-jp',
    collection: 'resumes',
    target_language: 'en',
    target_role: 'Quant Research Analyst',
    target_company: 'JPMorganChase',
    target_country: 'France',
    template_used: 'targeted_resume_2026',
    generated_at: '2026-12-14T18:00:00Z',
    pdf_url: 'https://res.cloudinary.com/demo/raw/upload/jp.pdf',
    has_latex: true,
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
    template_used: 'targeted_resume',
    generated_at: '2026-12-14T18:10:00Z',
    pdf_url: 'https://res.cloudinary.com/demo/raw/upload/cl-jp.pdf',
    has_latex: true,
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
  },
];

describe('archivedDocumentsFilter helpers', () => {
  it('cleans placeholder tokens and formats template labels cleanly', () => {
    expect(cleanArchiveField('none')).toBe('');
    expect(cleanArchiveField('unknown-company')).toBe('');
    expect(cleanArchiveField('JPMorganChase')).toBe('JPMorganChase');
    expect(getDocumentTypeLabel(SAMPLE_RESUMES[0])).toBe('Master CV');
    expect(getDocumentTypeLabel(SAMPLE_RESUMES[1])).toBe(
      'Generalist Online Resume',
    );
    expect(getDocumentTypeLabel(SAMPLE_RESUMES[2])).toBe(
      'Targeted ATS Resume',
    );
    expect(getDocumentTypeLabel(SAMPLE_RESUMES[3])).toBe('Networking Handout');
    expect(getDocumentTypeLabel(SAMPLE_LETTERS[0])).toBe('Cover Letter');
  });

  it('sorts ascending and descending across date, language, type, company, and country', () => {
    const byDateAsc = filterAndSortArchivedDocuments(
      SAMPLE_RESUMES,
      { ...DEFAULT_ARCHIVE_FILTERS, sortBy: 'date', sortDir: 'asc' },
      true,
    );
    expect(byDateAsc[0].id).toBe('r-master');

    const byLangAsc = filterAndSortArchivedDocuments(
      SAMPLE_RESUMES,
      { ...DEFAULT_ARCHIVE_FILTERS, sortBy: 'language', sortDir: 'asc' },
      true,
    );
    expect(byLangAsc[0].target_language).toBe('en');

    const byTypeAsc = filterAndSortArchivedDocuments(
      SAMPLE_RESUMES,
      { ...DEFAULT_ARCHIVE_FILTERS, sortBy: 'type', sortDir: 'asc' },
      true,
    );
    expect(byTypeAsc[0].id).toBe('r-gen');

    const byCompanyDesc = filterAndSortArchivedDocuments(
      SAMPLE_RESUMES,
      { ...DEFAULT_ARCHIVE_FILTERS, sortBy: 'company', sortDir: 'desc' },
      true,
    );
    expect(byCompanyDesc[0].id).toBe('r-jp');

    const byCountryDesc = filterAndSortArchivedDocuments(
      SAMPLE_RESUMES,
      { ...DEFAULT_ARCHIVE_FILTERS, sortBy: 'country', sortDir: 'desc' },
      true,
    );
    expect(byCountryDesc[0].id).toBe('r-handout');
  });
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

    // Filter resumes by Language, Type, Enterprise, Country, and Date interval
    fireEvent.change(screen.getByLabelText('Language'), {
      target: { value: 'en' },
    });
    expect(screen.getByText(/Showing 2 of 4 resume/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Type'), {
      target: { value: 'targeted_resume' },
    });
    expect(screen.getByText(/Showing 1 of 4 resume/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Enterprise'), {
      target: { value: 'JPMorganChase' },
    });
    fireEvent.change(screen.getByLabelText('Country'), {
      target: { value: 'France' },
    });
    fireEvent.change(screen.getByLabelText('From Date'), {
      target: { value: '2026-12-14' },
    });
    fireEvent.change(screen.getByLabelText('To Date'), {
      target: { value: '2026-12-14' },
    });
    expect(screen.getByText(/Showing 1 of 4 resume/i)).toBeInTheDocument();

    // Out-of-range date yields empty filter message, then Clear filters restores all 4
    fireEvent.change(screen.getByLabelText('From Date'), {
      target: { value: '2026-12-20' },
    });
    expect(
      screen.getByText(/No documents match the current filters/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Clear filters/i }));
    expect(screen.getByText(/Showing 4 of 4 resume/i)).toBeInTheDocument();

    // Toggle sort direction and criterion
    fireEvent.change(screen.getByLabelText('Sort documents by'), {
      target: { value: 'type' },
    });
    await user.click(
      screen.getByRole('button', { name: /Sort descending/i }),
    );
    expect(screen.getByRole('button', { name: /Sort ascending/i })).toBeInTheDocument();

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
    await user.click(screen.getByRole('button', { name: /^Confirm$/i }));
    await waitFor(() => {
      expect(onDelete).toHaveBeenCalledWith('coverLetters', 'cl-airbus');
    });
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
    await user.selectOptions(within(nav).getByLabelText('Per page'), '12');
    expect(screen.getByTestId('archive-cards-view').children).toHaveLength(12);
    await user.click(within(nav).getByRole('button', { name: 'Page 3' }));
    expect(within(nav).getByText('25–30 of 30 resumes')).toBeInTheDocument();

    // Filters jump back to page 1 and the bar disappears when one page suffices.
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'en' } });
    const filteredNav = screen.getByRole('navigation', { name: 'Resumes pages' });
    expect(within(filteredNav).getByText('1–12 of 15 resumes')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: '' } });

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
      screen.getByText(/No saved resumes found in MongoDB/i),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /Cover Letters/i }));
    expect(
      screen.getByText(/No saved cover letters found in MongoDB/i),
    ).toBeInTheDocument();
  });
});
