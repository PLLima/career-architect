import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import type { CopiedPageResult } from '../../api/digestTypes';
import { makeDigest, makeFoundJob } from '../../test/digest';
import { renderDigest } from '../../test/renderDigest';
import { chooseOption, selectedValue } from '../../test/selectMenu';

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const links = () => screen.getAllByRole('link', { name: /^Open Search/ });

async function openSearches(digest = makeDigest()) {
  const view = await renderDigest(digest);
  fireEvent.click(screen.getByRole('tab', { name: 'Searches to Open Yourself' }));
  return view;
}

describe('searches to open yourself', () => {
  it('says why the app does not read these sites, and opens each search in the browser', async () => {
    await openSearches();
    expect(screen.getByText(/^These sites do not allow programs to read their lists/)).toBeVisible();
    expect(links().map((link) => link.getAttribute('aria-label'))).toEqual([
      'Open Search: Machine Learning in France, Example Network',
      'Open Search: Quantitative Finance, everywhere, Example Search',
    ]);
    expect(links()[0]).toHaveAttribute('href', 'https://network.example/jobs?q=ml');
    expect(links()[0]).toHaveAttribute('target', '_blank');
  });

  it('is searched, filtered, sorted and has pages', async () => {
    const { unmount } = await openSearches();
    chooseOption(screen.getByRole('combobox', { name: 'Country' }), 'Everywhere');
    expect(links()).toHaveLength(1);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), {
      target: { value: 'france' },
    });
    expect(screen.getByText('No prepared searches match your search and filters.')).toBeInTheDocument();
    press('Clear filters');
    chooseOption(screen.getByRole('combobox', { name: 'Sort by' }), 'Country');
    expect(links()[0]).toHaveAccessibleName(/everywhere/);
    unmount();

    const [search] = makeDigest().searches;
    await openSearches(
      makeDigest({
        searches: Array.from({ length: 25 }, (_, index) => ({
          ...search,
          url: `${search.url}&page=${index}`,
        })),
      }),
    );
    expect(links()).toHaveLength(24);
    press('Page 2');
    expect(links()).toHaveLength(1);
  });

  it('says so when there is none', async () => {
    await openSearches(makeDigest({ searches: [] }));
    expect(screen.getByText('There is no prepared search for what you look for.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Paste a Copied Page' })).toBeInTheDocument();
  });
});

describe('a copied page', () => {
  afterEach(() => vi.restoreAllMocks());

  const HTML =
    '<img src="https://tracker.example/x.png" onerror="alert(1)">' +
    '<a href="https://network.example/jobs/1">Compiler Intern</a>';
  const dialog = () => within(screen.getByRole('dialog', { name: 'Paste a Copied Page' }));
  const field = () => dialog().getByRole<HTMLTextAreaElement>('textbox', { name: 'Copied page' });
  const site = () => dialog().getByRole('combobox', { name: 'Where it is from' });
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
    expect(selectedValue(site())).toBe('Example Network');
    chooseOption(site(), 'Another site');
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
    expect(selectedValue(site())).toBe('');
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
