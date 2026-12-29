import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import type { Digest, DigestSource } from '../../api/digestTypes';
import { makeDigest, makeSource } from '../../test/digest';
import { renderDigest } from '../../test/renderDigest';
import { chooseOption } from '../../test/selectMenu';
import { keptDigestForm } from '../../utils/unsavedForms';

const SOURCES: DigestSource[] = [
  makeSource({
    total: 3629,
    read: 3000,
    status: 'partly',
    message: 'The site ended the list early.',
    left_out: [
      { title: 'Welding Intern', url: 'https://jobs.example/acme/7', why: 'field' },
      { title: 'Sales Intern', url: '', why: 'word' },
    ],
  }),
  makeSource({ key: 'gone', name: 'Gone Drones', status: 'gone', read_at: null, message: '' }),
  makeSource({ key: 'beta', name: 'Beta Trading', group: 'quant', fitting: 0 }),
  makeSource({ key: 'boards', name: 'Example Jobs', group: 'job_sites', is_on: false, status: 'never', read_at: null }),
  makeSource({ key: 'own-1', name: 'My List', group: 'own', fitting: 1, read: 1, total: 1 }),
];
const DIGEST = makeDigest({ sources: SOURCES });

const withSwitch = (digest: Digest, keys: readonly string[], isOn: boolean): Digest => ({
  ...digest,
  sources: digest.sources.map((source) =>
    keys.includes(source.key) ? { ...source, is_on: isOn } : source,
  ),
});
const list = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const row = (name: string) => within(list(name).closest('li')!);
const group = (name: RegExp) => within(screen.getByRole('region', { name }));
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

async function openLists(digest = DIGEST) {
  const view = await renderDigest(digest);
  fireEvent.click(screen.getByRole('tab', { name: 'Where to Look' }));
  return view;
}

describe('where to look', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows every list in its group, with what the last look found or why not', async () => {
    await openLists();
    expect(
      screen.getAllByRole('heading', { level: 3 }).slice(1).map((title) => title.textContent),
    ).toEqual([
      'Added by you · 1 of 1 in use',
      'Job sites · 0 of 1 in use',
      'Trading and investment · 1 of 1 in use',
      'Aerospace and defense · 2 of 2 in use',
    ]);
    const statusOf = (name: string) => {
      const id = list(name).getAttribute('aria-describedby')!;
      return document.getElementById(id)?.textContent;
    };
    expect(statusOf('Acme Robotics')).toBe(
      'The site ended the list early. Read on December 24, 2026: 3,000 of 3,629 jobs, 3 fit.',
    );
    expect(statusOf('Gone Drones')).toBe('This list is no longer there.');
    expect(statusOf('Beta Trading')).toBe('Read on December 24, 2026: 1,200 jobs, none fit.');
    expect(statusOf('Example Jobs')).toBe('Not read yet.');
    expect(statusOf('My List')).toBe('Read on December 24, 2026: 1 job, 1 fits.');
    expect(row('My List').getByRole('link', { name: 'Open List: My List' })).toHaveAttribute(
      'href',
      'https://jobs.example/acme',
    );
  });

  it.each([
    [{ status: 'partly', message: '' }, 'Only a part of this list could be read. Read on Dec'],
    // The service names the day itself.
    [
      { status: 'refused', message: 'The site said no. Its jobs are from December 20, 2026.' },
      'The site said no. Its jobs are from December 20, 2026.',
    ],
    [{ status: 'failed', message: '' }, 'This list could not be read.'],
  ] as const)('says how a list with a problem stands (%#)', async (patch, text) => {
    await openLists(makeDigest({ sources: [makeSource(patch)] }));
    expect(row('Acme Robotics').getByText(new RegExp(`^${text}`))).toBeInTheDocument();
  });

  it('shows what was left out of a list, and why', async () => {
    await openLists();
    const acme = row('Acme Robotics');
    expect(acme.queryByText('Welding Intern')).not.toBeInTheDocument();
    fireEvent.click(acme.getByRole('button', { name: '2 jobs left out here' }));
    expect(acme.getByRole('link', { name: 'Welding Intern' })).toHaveAttribute(
      'href',
      'https://jobs.example/acme/7',
    );
    expect(acme.getByText('Another field of work')).toBeInTheDocument();
    expect(acme.queryByRole('link', { name: 'Sales Intern' })).not.toBeInTheDocument();
    expect(acme.getByText('One of your words that never fit')).toBeInTheDocument();
    expect(acme.queryByText(/There can be more/)).not.toBeInTheDocument();
    fireEvent.click(acme.getByRole('button', { name: '2 jobs left out here' }));
    expect(acme.queryByText('Another field of work')).not.toBeInTheDocument();
  });

  it('says that more can be left out than it lists', async () => {
    const left_out = Array.from({ length: 100 }, (_, index) => ({
      title: `Intern ${index}`,
      url: `https://jobs.example/${index}`,
      why: 'country' as const,
    }));
    await openLists(makeDigest({ sources: [makeSource({ left_out })] }));
    press('100 jobs left out here');
    expect(screen.getByText(/There can be more than these 100\./)).toBeInTheDocument();
    expect(screen.getAllByText('Another country')).toHaveLength(100);
  });

  it('is searched, filtered and sorted', async () => {
    await openLists();
    const names = () =>
      screen.getAllByRole('checkbox').map((box) => {
        const id = box.getAttribute('aria-labelledby')!;
        return document.getElementById(id)?.textContent;
      });
    const search = screen.getByRole('searchbox', { name: 'Search' });
    fireEvent.change(search, { target: { value: 'trading' } });
    expect(names()).toEqual(['Beta Trading']);
    fireEvent.change(search, { target: { value: 'nothing' } });
    expect(screen.getByText('No lists match your search and filters.')).toBeInTheDocument();
    press('Clear filters');
    chooseOption(screen.getByRole('combobox', { name: 'Last look' }), 'Not read, or only in part');
    expect(names()).toEqual(['Acme Robotics', 'Gone Drones']);
    press('Clear filters');
    chooseOption(screen.getByRole('combobox', { name: 'Sort by' }), 'Name');
    expect(names()).toEqual([
      'Acme Robotics',
      'Beta Trading',
      'Example Jobs',
      'Gone Drones',
      'My List',
    ]);
    expect(screen.queryByRole('button', { name: 'Use All' })).not.toBeInTheDocument();
  });

  it('answers a switch at once and stores one after the other', async () => {
    const { api } = await openLists();
    const answers: ((digest: Digest) => void)[] = [];
    const change = vi
      .spyOn(api, 'switchDigestSources')
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    fireEvent.click(list('Acme Robotics'));
    fireEvent.click(list('Example Jobs'));
    expect(list('Acme Robotics')).not.toBeChecked();
    expect(list('Example Jobs')).toBeChecked();
    await waitFor(() => expect(change).toHaveBeenCalledTimes(1));
    // Back again before the first change was stored.
    fireEvent.click(list('Acme Robotics'));
    const first = withSwitch(DIGEST, ['acme'], false);
    await act(async () => answers[0](first));
    expect(list('Acme Robotics')).toBeChecked();
    const second = withSwitch(first, ['boards'], true);
    await act(async () => answers[1](second));
    await act(async () => answers[2](withSwitch(second, ['acme'], true)));
    expect(change.mock.calls).toEqual([
      [['acme'], false],
      [['boards'], true],
      [['acme'], true],
    ]);
    expect(list('Acme Robotics')).toBeChecked();
    expect(list('Example Jobs')).toBeChecked();
  });

  it('switches a whole group at once, and only what is not that way yet', async () => {
    let now = withSwitch(DIGEST, ['gone'], false);
    const { api } = await openLists(now);
    const change = vi.spyOn(api, 'switchDigestSources').mockImplementation(async (keys, isOn) => {
      now = withSwitch(now, keys, isOn);
      return now;
    });
    const industry = group(/^Aerospace and defense/);
    fireEvent.click(industry.getByRole('button', { name: 'Use All' }));
    await waitFor(() => expect(change.mock.calls).toEqual([[['gone'], true]]));
    expect(industry.getByRole('button', { name: 'Use All' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    fireEvent.click(industry.getByRole('button', { name: 'Use All' }));
    fireEvent.click(industry.getByRole('button', { name: 'Use None' }));
    await waitFor(() => expect(change).toHaveBeenCalledTimes(2));
    expect(change).toHaveBeenLastCalledWith(['acme', 'gone'], false);
    expect(screen.getByRole('heading', { name: /0 of 2 in use/ })).toBeInTheDocument();
  });

  it('says next to a switch why it could not be stored, and shows how it is', async () => {
    const { api } = await openLists();
    const change = vi
      .spyOn(api, 'switchDigestSources')
      .mockRejectedValue(new ApiError('The database cannot be reached.', 503));
    fireEvent.click(list('Beta Trading'));
    expect(await row('Beta Trading').findByRole('alert')).toHaveTextContent(
      'The database cannot be reached.',
    );
    expect(list('Beta Trading')).toBeChecked();
    fireEvent.click(group(/^Aerospace and defense/).getByRole('button', { name: 'Use None' }));
    expect(await group(/^Aerospace and defense/).findByRole('alert')).toBeInTheDocument();
    expect(change).toHaveBeenCalledTimes(2);
    expect(list('Gone Drones')).toBeChecked();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('goes from page to page', async () => {
    const sources = Array.from({ length: 13 }, (_, index) =>
      makeSource({ key: `s-${index}`, name: `Employer ${index + 1}` }),
    );
    await openLists(makeDigest({ sources }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(13);
    chooseOption(screen.getByRole('combobox', { name: 'Per page' }), '12');
    press('Page 2');
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  });

  it('removes only a list that somebody added, after a question', async () => {
    const { api } = await openLists();
    const remove = vi
      .spyOn(api, 'removeDigestSource')
      .mockRejectedValueOnce(new Error('No connection.'))
      .mockResolvedValue(makeDigest({ sources: SOURCES.slice(0, -1) }));
    expect(row('Acme Robotics').queryByRole('button', { name: 'Remove' })).not.toBeInTheDocument();
    const opener = row('My List').getByRole('button', { name: 'Remove' });
    opener.focus();
    fireEvent.click(opener);
    const question = screen.getByRole('alertdialog', { name: 'Remove this list?' });
    expect(question).toHaveTextContent('The app no longer reads “My List”.');
    fireEvent.click(within(question).getByRole('button', { name: 'Remove List' }));
    await waitFor(() => expect(question).toHaveTextContent('No connection.'));
    fireEvent.click(within(question).getByRole('button', { name: 'Remove List' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(remove).toHaveBeenCalledWith('own-1');
    expect(screen.queryByRole('checkbox', { name: 'My List' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add a List' })).toHaveFocus();
  });
});

describe('adding a list', () => {
  afterEach(() => vi.restoreAllMocks());

  const dialog = () => within(screen.getByRole('dialog', { name: 'Add a List' }));
  const field = (name: RegExp) => dialog().getByRole<HTMLInputElement>('textbox', { name });
  const fill = (name: RegExp, value: string) =>
    fireEvent.change(field(name), { target: { value } });
  const submit = () => fireEvent.click(dialog().getByRole('button', { name: 'Add List' }));

  it('refuses what is no address or is there already, and says it at the field', async () => {
    const { api } = await openLists();
    const add = vi.spyOn(api, 'addDigestSource');
    press('Add a List');
    submit();
    expect(dialog().getByRole('alert')).toHaveTextContent('Enter the web address of the list.');
    expect(field(/^Web address/)).toHaveFocus();
    fill(/^Web address/, 'my jobs');
    expect(dialog().getByRole('alert')).toHaveTextContent('Enter a complete web address');
    fill(/^Web address/, 'jobs.example/acme');
    expect(dialog().getByRole('alert')).toHaveTextContent('This list is there already: “Acme Robotics”.');
    fill(/^Web address/, 'https://careers.example/jobs');
    fill(/^Name/, 'x'.repeat(101));
    submit();
    expect(dialog().getByRole('alert')).toHaveTextContent('Use at most 100 characters.');
    expect(add).not.toHaveBeenCalled();
  });

  it('reads the list first, and keeps what was typed when that fails', async () => {
    const { api } = await openLists();
    const added = makeDigest({
      sources: [...SOURCES, makeSource({ key: 'own-2', name: 'Careers', group: 'own' })],
    });
    let answer: (digest: Digest) => void = vi.fn();
    const add = vi
      .spyOn(api, 'addDigestSource')
      .mockRejectedValueOnce(new ApiError('There is no list of jobs on this page.', 422))
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
    press('Add a List');
    fill(/^Web address/, 'careers.example/jobs');
    fill(/^Name/, ' Careers ');
    submit();
    expect(await dialog().findByRole('alert')).toHaveTextContent(
      'There is no list of jobs on this page.',
    );
    submit();
    expect(dialog().getByText(/^Reading the list/)).toBeInTheDocument();
    expect(dialog().getByRole('button', { name: 'Add List' })).toBeDisabled();
    expect(add).toHaveBeenLastCalledWith(
      { url: 'https://careers.example/jobs', name: 'Careers' },
      expect.any(AbortSignal),
    );
    await act(async () => answer(added));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(list('Careers')).toBeChecked();
    expect(keptDigestForm()).toBeUndefined();
  });

  it('stops reading when it is closed, and comes back after the app ended', async () => {
    const { api, unmount } = await openLists();
    const signals: AbortSignal[] = [];
    vi.spyOn(api, 'addDigestSource').mockImplementation(
      (_list, signal) =>
        new Promise((_resolve, reject) => {
          signals.push(signal!);
          signal!.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    press('Add a List');
    fill(/^Web address/, 'careers.example/jobs');
    submit();
    unmount();
    expect(signals[0].aborted).toBe(true);
    const again = await renderDigest(DIGEST);
    expect(dialog().getByText(/^Your changes from last time are back/)).toBeInTheDocument();
    expect(field(/^Web address/)).toHaveValue('careers.example/jobs');
    expect(screen.getByRole('tab', { name: 'Where to Look', hidden: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    vi.spyOn(again.api, 'addDigestSource').mockReturnValue(new Promise(() => undefined));
    submit();
    fireEvent.click(dialog().getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(keptDigestForm()).toBeUndefined();
  });
});
