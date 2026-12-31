import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import type { CopiedPageResult } from '../../api/digestTypes';
import { makeDigest, makeFoundJob, makeSearches, makeSite } from '../../test/digest';
import { renderDigest } from '../../test/renderDigest';
import { chooseOption, selectedValue } from '../../test/selectMenu';

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const site = (name: string) => within(screen.getByRole('article', { name }));
const sites = () =>
  screen.queryAllByRole('article').map((card) => within(card).getByRole('heading').textContent);
const showAll = () => press(/ All sites$/);

async function openSearches(searches = makeSearches()) {
  const view = await renderDigest(makeDigest(), { searches });
  fireEvent.click(screen.getByRole('tab', { name: 'Searches to Open Yourself' }));
  await waitFor(() => expect(screen.queryByText('Loading the sites...')).not.toBeInTheDocument());
  return view;
}

describe('searches to open yourself', () => {
  afterEach(() => vi.restoreAllMocks());

  it('say first how their jobs get into the app', async () => {
    await openSearches();
    const guide = screen.getByRole('region', { name: 'How these jobs get into the app' });
    expect(within(guide).getByText(/^The app never reads these sites by itself/)).toBeVisible();
    expect(within(guide).getAllByRole('listitem').map((step) => step.textContent)).toEqual([
      expect.stringContaining('Open a search'),
      expect.stringContaining('Copy the page'),
      expect.stringContaining('Paste it here'),
    ]);
    expect(within(guide).getByRole('button', { name: 'Paste a Copied Page' })).toBeVisible();
  });

  it('show each site that fits, why the app does not read it, and its links', async () => {
    await openSearches();
    expect(sites()).toEqual(['Example Network', 'Example Clinic']);
    const network = site('Example Network');
    for (const text of ['Job site', 'Worldwide', 'Lets no program read it']) {
      expect(network.getByText(text)).toBeInTheDocument();
    }
    const link = network.getByRole('link', {
      name: 'Open Search: Machine Learning in France, Example Network',
    });
    expect(link).toHaveAttribute('href', 'https://network.example/jobs?q=ml');
    expect(link).toHaveAttribute('target', '_blank');
    expect(network.queryByText('Address never tried')).not.toBeInTheDocument();

    const clinic = site('Example Clinic');
    for (const text of ['Employer', 'France', 'Nursing', 'Address never tried', 'Choose the town first.']) {
      expect(clinic.getByText(text)).toBeInTheDocument();
    }
    // It has no search of its own.
    expect(clinic.getByRole('link', { name: 'Open the Site: Example Clinic' })).toHaveAttribute(
      'href',
      'https://clinic.example/careers',
    );
    expect(screen.getByText(/^Address never tried: nobody could check/)).toBeInTheDocument();
  });

  it('are chapters by sector, which open and close', async () => {
    await openSearches();
    const chapters = () =>
      within(screen.getByRole('list', { name: 'Sectors' }))
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent);
    expect(chapters()).toEqual(['For every kind of work1 site', 'Health and care1 site']);
    press(/^Health and care/);
    expect(sites()).toEqual(['Example Network']);
    showAll();
    expect(chapters()).toHaveLength(3);
    expect(sites()).toEqual(['Example Network', 'Example Clinic', 'Example Town Hall']);
  });

  it('open only the first chapter when there are many sites, and have pages', async () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      makeSite({ key: `s-${index}`, name: `Site ${index + 1}`, sectors: index < 14 ? [] : ['health'] }),
    );
    await openSearches(makeSearches({ sites: many }));
    expect(sites()).toHaveLength(12);
    press('Page 2');
    expect(sites()).toEqual(['Site 13', 'Site 14']);
    chooseOption(screen.getByRole('combobox', { name: 'Sort by' }), 'Name');
    expect(sites()).toHaveLength(24);
    press('Page 2');
    expect(sites()).toHaveLength(6);
  });

  it('are searched, filtered and sorted', async () => {
    await openSearches();
    expect(screen.getByText('Showing 2 of 2 sites')).toBeInTheDocument();
    showAll();
    expect(screen.getByText('Showing 3 of 3 sites')).toBeInTheDocument();
    for (const [filter, option, expected] of [
      ['Kind of site', 'Employers', ['Example Clinic']],
      ['Country', 'Worldwide', ['Example Network']],
      ['Field', 'Every field', ['Example Network', 'Example Town Hall']],
      ['Sector', 'Public service', ['Example Town Hall']],
      ['Why it is here', 'Needs an account', ['Example Town Hall']],
      ['Address', 'Never tried', ['Example Clinic']],
    ] as const) {
      chooseOption(screen.getByRole('combobox', { name: filter }), option);
      expect(sites()).toEqual(expected);
      // The tile stays chosen.
      press('Clear filters');
    }
    chooseOption(screen.getByRole('combobox', { name: 'Sort by' }), 'Name');
    expect(sites()).toEqual(['Example Clinic', 'Example Network', 'Example Town Hall']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), {
      target: { value: 'machine france' },
    });
    expect(sites()).toEqual(['Example Network']);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), {
      target: { value: 'nothing' },
    });
    expect(screen.getByText('No sites match your search and filters.')).toBeInTheDocument();
  });

  it('show a long list of searches on request', async () => {
    const searches = Array.from({ length: 6 }, (_, index) => ({
      label: `Search ${index + 1}`,
      field: '',
      country: '',
      url: `https://network.example/${index}`,
    }));
    await openSearches(makeSearches({ sites: [makeSite({ searches })] }));
    const links = () => screen.getAllByRole('link', { name: /^Open Search/ });
    expect(links()).toHaveLength(4);
    press('2 more searches');
    expect(links()).toHaveLength(6);
    press('Fewer searches');
    expect(links()).toHaveLength(4);
  });

  it('say so when none fits, and lead to what is looked for', async () => {
    await openSearches(makeSearches({ sites: [makeSite({ is_wanted: false })] }));
    expect(screen.getByText(/^No site has a search for what you look for\./)).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    showAll();
    expect(sites()).toEqual(['Example Network']);
    showAll();
    fireEvent.click(
      within(screen.getByRole('tabpanel')).getByRole('button', { name: 'What You Look For' }),
    );
    expect(screen.getByRole('dialog', { name: 'What You Look For' })).toBeInTheDocument();
  });

  it('say so when there is none, and why they could not be loaded', async () => {
    const { unmount } = await openSearches(makeSearches({ sites: [] }));
    expect(screen.getByText('There is no site to open yourself at the moment.')).toBeVisible();
    unmount();
    const { api } = await renderDigest();
    vi.spyOn(api, 'fetchDigestSearches')
      .mockRejectedValueOnce(new ApiError('The database cannot be reached.', 503))
      .mockResolvedValue(makeSearches());
    fireEvent.click(screen.getByRole('tab', { name: 'Searches to Open Yourself' }));
    expect(screen.getByRole('button', { name: 'Paste a Copied Page' })).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('The database cannot be reached.');
    press('Try Again');
    expect(await screen.findByRole('article', { name: 'Example Clinic' })).toBeInTheDocument();
  });

  it('are asked for each time they are opened, because they follow what is looked for', async () => {
    const { api } = await openSearches();
    expect(api.fetchDigestSearches).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('tab', { name: 'Found Jobs' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Searches to Open Yourself' }));
    // What was there stays meanwhile.
    expect(sites()).toHaveLength(2);
    await waitFor(() => expect(api.fetchDigestSearches).toHaveBeenCalledTimes(2));
  });
});

describe('a copied page', () => {
  afterEach(() => vi.restoreAllMocks());

  const HTML =
    '<img src="https://tracker.example/x.png" onerror="alert(1)">' +
    '<a href="https://network.example/jobs/1">Compiler Intern</a>';
  const dialog = () => within(screen.getByRole('dialog', { name: 'Paste a Copied Page' }));
  const field = () => dialog().getByRole<HTMLTextAreaElement>('textbox', { name: 'Copied page' });
  const from = () => dialog().getByRole('button', { name: /^Where it is from: / });
  const paste = (html: string, text: string) =>
    fireEvent.paste(field(), {
      clipboardData: { getData: (type: string) => (type === 'text/html' ? html : text) },
    });
  const find = () => fireEvent.click(dialog().getByRole('button', { name: 'Find Jobs' }));
  const FOUND: CopiedPageResult = {
    digest: makeDigest({
      jobs: [makeFoundJob(), makeFoundJob({ id: 'j-9', title: 'Compiler Intern', is_new: true })],
    }),
    read: 25,
    added: 1,
    known: 4,
    left_out: 20,
  };

  async function openDialog() {
    const view = await openSearches();
    const opener = screen.getByRole('button', { name: 'Paste a Copied Page' });
    opener.focus();
    fireEvent.click(opener);
    expect(field()).toHaveFocus();
    return { ...view, opener, read: vi.spyOn(view.api, 'readCopiedPage') };
  }

  it('is counted and never shown, and its site is recognized', async () => {
    const { read } = await openDialog();
    paste(HTML, 'Compiler Intern '.repeat(100));
    expect(dialog().getByText('Pasted: 1,600 characters.')).toBeInTheDocument();
    expect(field()).toHaveValue('');
    expect(document.querySelector('img[src*="tracker"]')).toBeNull();
    expect(document.body).not.toHaveTextContent('Compiler Intern');
    expect(selectedValue(from())).toBe('network');
    chooseOption(from(), 'Another site');
    let answer: (result: CopiedPageResult) => void = vi.fn();
    read.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    find();
    expect(read).toHaveBeenCalledExactlyOnceWith({
      html: HTML,
      text: 'Compiler Intern '.repeat(100),
      source: '',
    });
    expect(dialog().getByRole('button', { name: 'Reading...' })).toBeDisabled();
    // It is being stored, so the dialog waits for the answer.
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(field()).toBeInTheDocument();
    await act(async () => answer(FOUND));
    expect(
      dialog().getByText(
        '25 jobs were read: 1 new, 4 found before, and 20 left out because of what you look for.',
      ),
    ).toBeInTheDocument();
    expect(dialog().queryByRole('alert')).not.toBeInTheDocument();
    expect(dialog().queryByText(/^Pasted:/)).not.toBeInTheDocument();

    fireEvent.click(dialog().getByRole('button', { name: 'Show 1 New Job' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getAllByRole('article').map((job) => job.textContent)).toHaveLength(1);
    expect(screen.getByRole('article', { name: 'Compiler Intern' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Found Jobs' })).toHaveFocus();
  });

  it('is asked for when nothing was pasted, something was typed or it has no text', async () => {
    const { read, opener } = await openDialog();
    find();
    expect(dialog().getByRole('alert')).toHaveTextContent(
      'Paste a page that you copied in your browser.',
    );
    expect(field()).toHaveFocus();
    fireEvent.change(field(), { target: { value: 'Intern at Acme' } });
    expect(dialog().getByRole('alert')).toHaveTextContent('instead of typing.');
    expect(field()).toHaveValue('Intern at Acme');
    paste('', '  ');
    expect(dialog().getByRole('alert')).toHaveTextContent('There is no text in what you pasted.');
    paste('', 'Compiler Intern');
    expect(dialog().getByRole('alert')).toHaveTextContent('without the links of the jobs');
    find();
    expect(field()).toHaveFocus();
    paste('<b>x</b>', 'x');
    expect(dialog().queryByRole('alert')).not.toBeInTheDocument();
    expect(dialog().getByText('Pasted: 1 character.')).toBeInTheDocument();
    expect(selectedValue(from())).toBe('');
    expect(read).not.toHaveBeenCalled();
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(opener).toHaveFocus();
  });

  it('stays there when it could not be read, and says when it has no jobs', async () => {
    const { read } = await openDialog();
    read.mockRejectedValueOnce(new ApiError('This page has no list of jobs.', 422));
    paste('<b>Jobs</b>', 'Jobs');
    find();
    expect(await dialog().findByRole('alert')).toHaveTextContent('This page has no list of jobs.');
    expect(dialog().getByText('Pasted: 4 characters.')).toBeInTheDocument();
    read.mockResolvedValue({ ...FOUND, read: 0, added: 0, known: 0, left_out: 0 });
    find();
    expect(await dialog().findByText('No jobs were found on this page.')).toBeInTheDocument();
    expect(dialog().queryByRole('button', { name: /^Show/ })).not.toBeInTheDocument();
    paste('<b>More</b>', 'More');
    read.mockResolvedValue({ ...FOUND, read: 1, added: 0, known: 1, left_out: 0 });
    find();
    await waitFor(() => expect(dialog().getByText(/^1 job was read: 0 new/)).toBeInTheDocument());
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
