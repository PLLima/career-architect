import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import type { DigestSource, DigestSources, ListCheck } from '../../api/digestTypes';
import { makeDigest, makeListCheck, makeSource, makeSources } from '../../test/digest';
import { renderDigest } from '../../test/renderDigest';
import { chooseOption } from '../../test/selectMenu';
import { keptDigestForms } from '../../utils/unsavedForms';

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
  makeSource({
    key: 'gone',
    name: 'Gone Drones',
    status: 'gone',
    read_at: null,
    message: '',
    is_wanted: false,
    countries: [],
    fields: [],
  }),
  makeSource({ key: 'beta', name: 'Beta Trading', sector: 'finance', fitting: 0 }),
  makeSource({
    key: 'boards',
    name: 'Example Jobs',
    sector: 'job_sites',
    is_on: false,
    status: 'never',
    read_at: null,
    is_everywhere: true,
  }),
  makeSource({ key: 'own-1', name: 'My List', sector: 'own', fitting: 1, read: 1, total: 1 }),
];
const LISTS = makeSources({ sources: SOURCES });

const withSwitch = (
  lists: DigestSources,
  keys: readonly string[],
  isOn: boolean,
): DigestSources => ({
  ...lists,
  sources: lists.sources.map((source) =>
    keys.includes(source.key) ? { ...source, is_on: isOn } : source,
  ),
});
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const list = (name: string) => screen.getByRole<HTMLInputElement>('checkbox', { name });
const row = (name: string) => within(list(name).closest('li')!);
const chapters = () =>
  screen.getAllByRole('heading', { level: 4 }).map((heading) => heading.textContent);
const names = () =>
  within(screen.getByRole('region', { name: 'Lists of employers and job sites' }))
    .getAllByRole<HTMLInputElement>('checkbox')
    .map((box) => box.labels?.[0]?.textContent);
const tile = (name: string) =>
  fireEvent.click(
    within(screen.getByRole('group', { name: 'Show lists by how they stand' })).getByRole(
      'button',
      { name },
    ),
  );
const byName = () =>
  chooseOption(screen.getByRole('combobox', { name: 'Sort by' }), 'Name');

async function openLists(lists = LISTS, digest = makeDigest()) {
  const view = await renderDigest(digest, { lists });
  press('Where and When to Look');
  await screen.findByRole('heading', { name: 'Lists of employers and job sites' });
  return view;
}

describe('where and when to look', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens instead of the jobs, says what the next look reads, and goes back', async () => {
    const { fetchDigest } = await openLists();
    expect(screen.getByRole('heading', { level: 2 })).toHaveFocus();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        /Of the 4 lists in use, 3 fit your countries and fields of work: the next look reads these, and a few of the others in turn\.$/,
      ),
    ).toBeInTheDocument();
    press('Back to Job Digest');
    expect(screen.getByRole('button', { name: 'Where and When to Look' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Found Jobs' })).toBeInTheDocument();
    // Nothing was changed, so nothing is asked for again.
    await act(async () => undefined);
    expect(fetchDigest).toHaveBeenCalledTimes(1);
  });

  it.each([
    [{ sources: [makeSource()] }, 'The next look reads the one list in use.'],
    [{ sources: [makeSource(), makeSource({ key: 'b' })] }, 'The next look reads all 2 lists in use.'],
    [{ sources: [makeSource({ is_on: false })] }, 'No list is in use, so a look cannot find anything.'],
    [
      { sources: [makeSource(), makeSource({ key: 'b', is_wanted: false })] },
      'Of the 2 lists in use, 1 fits your countries and fields of work: the next look reads it, and a few of the others in turn.',
    ],
    [
      { sources: [makeSource({ is_wanted: false }), makeSource({ key: 'b', is_wanted: false })] },
      'None of the 2 lists in use fits your countries and fields of work, so the next look only reads a few of them in turn.',
    ],
  ])('counts the lists of the next look (%#)', async (patch, sentence) => {
    await openLists(makeSources(patch));
    expect(screen.getByText(new RegExp(sentence))).toBeInTheDocument();
  });

  it('names a site that asks for it, next to its list', async () => {
    const credit = 'Jobs by Example Boards (boards.example)';
    await openLists(
      makeSources({ sources: [makeSource({ credit }), makeSource({ key: 'b', name: 'Beta' })] }),
    );
    byName();
    expect(row('Acme Robotics').getByText(credit)).toBeVisible();
    expect(screen.getAllByText(credit)).toHaveLength(1);
  });

  it('says that some lists take turns, although all of them are read', async () => {
    await openLists(
      makeSources({ sources: [makeSource(), makeSource({ key: 'b' })] }),
      makeDigest({ look: { reads_all: true, lists: 1, lists_on: 2 } }),
    );
    expect(
      screen.getByText(/The next look reads all 2 lists in use\. Some sites want long pauses/),
    ).toBeInTheDocument();
  });

  it('stores when and how much the app looks at once, one change after the other', async () => {
    const { api } = await openLists();
    const answers: (() => void)[] = [];
    const store = vi.spyOn(api, 'updateDigestRoutine').mockImplementation(
      (routine) =>
        new Promise((resolve) => {
          answers.push(() => resolve(makeDigest({ look: routine })));
        }),
    );
    const byItself = list('Look for jobs once a day by itself It starts when you open the Job Digest for the first time on a day. Without it, you start every look yourself.');
    const all = screen.getByRole<HTMLInputElement>('checkbox', { name: /^Read every list in use/ });
    expect(byItself).toBeChecked();
    fireEvent.click(byItself);
    fireEvent.click(all);
    expect(byItself).not.toBeChecked();
    expect(all).toBeChecked();
    await waitFor(() => expect(store).toHaveBeenCalledTimes(1));
    await act(async () => answers[0]());
    // The first answer does not take the second change back.
    expect(all).toBeChecked();
    await act(async () => answers[1]());
    expect(store.mock.calls).toEqual([
      [{ starts_by_itself: false, reads_all: false }],
      [{ starts_by_itself: false, reads_all: true }],
    ]);
    expect(byItself).not.toBeChecked();
    expect(screen.getByText(/The next look reads all 4 lists in use\./)).toBeInTheDocument();

    store.mockRejectedValue(new ApiError('The database cannot be reached.', 503));
    fireEvent.click(all);
    expect(await screen.findByRole('alert')).toHaveTextContent('The database cannot be reached.');
    expect(all).toBeChecked();
  });

  it('says why the lists could not be loaded, and tries again', async () => {
    const { api } = await renderDigest();
    vi.spyOn(api, 'fetchDigestSources')
      .mockRejectedValueOnce(new ApiError('The database cannot be reached.', 503))
      .mockResolvedValue(LISTS);
    press('Where and When to Look');
    expect(screen.getByText('Loading the lists...')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('The database cannot be reached.');
    press('Try Again');
    expect(
      await screen.findByRole('heading', { name: 'Lists of employers and job sites' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('the lists of jobs', () => {
  afterEach(() => vi.restoreAllMocks());

  it('are chapters by sector, each with its lists', async () => {
    await openLists();
    expect(chapters()).toEqual([
      'Added by you1 list · all in use · 1 fits',
      'Job sites1 list · none in use · 1 fits',
      'Banks and investment1 list · all in use · 1 fits',
      'Aerospace and defense2 lists · all in use · 1 fits',
    ]);
    expect(screen.queryByText('Acme Robotics')).not.toBeInTheDocument();
    press(/^Aerospace and defense/);
    expect(row('Acme Robotics').getByText('France and Germany')).toBeInTheDocument();
    expect(row('Acme Robotics').getByText('Mechanical Engineering')).toBeInTheDocument();
    expect(row('Acme Robotics').getByText('Fits what you look for')).toBeInTheDocument();
    expect(row('Gone Drones').queryByText('Fits what you look for')).not.toBeInTheDocument();
    press(/^Aerospace and defense/);
    expect(screen.queryByText('Acme Robotics')).not.toBeInTheDocument();
  });

  it('say what the last look found, or why not', async () => {
    await openLists();
    byName();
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
    expect(row('My List').getByText('Added by you')).toBeInTheDocument();
    expect(row('Example Jobs').getByText('France, Germany, and more countries')).toBeInTheDocument();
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
    [
      { is_newest: true, total: 90000, read: 1000 },
      'Read on December 24, 2026: the newest 1,000 of 90,000 jobs, 3 fit.',
    ],
  ] as const)('say how a list stands (%#)', async (patch, text) => {
    await openLists(makeSources({ sources: [makeSource({ ...patch, countries: [], is_everywhere: true })] }));
    press(/^Aerospace and defense/);
    expect(row('Acme Robotics').getByText(new RegExp(`^${text}`))).toBeInTheDocument();
    expect(row('Acme Robotics').getByText('Many countries')).toBeInTheDocument();
  });

  it('show what was left out of a list, and why', async () => {
    await openLists();
    press(/^Aerospace and defense/);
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

  it('say that more can be left out than is listed', async () => {
    const left_out = Array.from({ length: 25 }, (_, index) => ({
      title: `Intern ${index}`,
      url: `https://jobs.example/${index}`,
      why: 'country' as const,
    }));
    await openLists(makeSources({ sources: [makeSource({ left_out })] }));
    press(/^Aerospace and defense/);
    press('25 jobs left out here');
    expect(screen.getByText(/There can be more than these 25\./)).toBeInTheDocument();
    expect(screen.getAllByText('Another country')).toHaveLength(25);
  });

  it('are searched, filtered and sorted, and are no chapters then', async () => {
    await openLists();
    const search = screen.getByRole('searchbox', { name: 'Search' });
    fireEvent.change(search, { target: { value: 'trading' } });
    expect(names()).toEqual(['Beta Trading']);
    expect(screen.queryByRole('list', { name: 'Sectors' })).not.toBeInTheDocument();
    fireEvent.change(search, { target: { value: 'nothing' } });
    expect(screen.getByText('No lists match your search and filters.')).toBeInTheDocument();
    press('Clear filters');
    chooseOption(screen.getByRole('combobox', { name: 'Last look' }), 'Not read, or only in part');
    expect(names()).toEqual(['Acme Robotics', 'Gone Drones']);
    chooseOption(screen.getByRole('combobox', { name: 'Last look' }), 'Had jobs that fit');
    expect(names()).toEqual(['My List']);
    chooseOption(screen.getByRole('combobox', { name: 'Last look' }), 'Read, but nothing fit');
    expect(names()).toEqual(['Beta Trading']);
    press('Clear filters');
    chooseOption(screen.getByRole('combobox', { name: 'Sector' }), 'Job sites');
    expect(names()).toEqual(['Example Jobs']);
    press('Clear filters');
    byName();
    expect(names()).toEqual([
      'Acme Robotics',
      'Beta Trading',
      'Example Jobs',
      'Gone Drones',
      'My List',
    ]);
  });

  it('are shown in parts, by tiles that say how many each has', async () => {
    await openLists();
    tile('4 Fit what you look for');
    expect(chapters().at(-1)).toBe('Aerospace and defense1 list · all in use');
    tile('2 With a problem');
    expect(names()).toEqual(['Acme Robotics', 'Gone Drones']);
    tile('1 Added by you');
    expect(names()).toEqual(['My List']);
    tile('1 Not in use');
    expect(names()).toEqual(['Example Jobs']);
    tile('1 Not in use');
    expect(chapters()).toHaveLength(4);
  });

  it('say when a part of them is empty', async () => {
    await openLists(makeSources({ sources: [makeSource()] }));
    tile('0 Added by you');
    expect(screen.getByText('You have not added a list yet.')).toBeInTheDocument();
    tile('0 With a problem');
    expect(screen.getByText('There is no list like that at the moment.')).toBeInTheDocument();
  });

  it('have pages, in a chapter and as one list', async () => {
    const sources = Array.from({ length: 26 }, (_, index) =>
      makeSource({ key: `s-${index}`, name: `Employer ${index + 1}` }),
    );
    await openLists(makeSources({ sources }));
    press(/^Aerospace and defense/);
    const rows = () => screen.getAllByRole('link', { name: /^Open List/ }).length;
    expect(rows()).toBe(12);
    press('Page 3');
    expect(rows()).toBe(2);
    chooseOption(screen.getByRole('combobox', { name: 'Per page' }), '48');
    expect(rows()).toBe(26);
    byName();
    expect(rows()).toBe(24);
    press('Page 2');
    expect(rows()).toBe(2);
  });

  it('answer a switch at once, and store one after the other', async () => {
    const { api } = await openLists();
    byName();
    const answers: ((lists: DigestSources) => void)[] = [];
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
    const first = withSwitch(LISTS, ['acme'], false);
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

  it('are switched by sector or all at once, only where that changes something, and back', async () => {
    let now = withSwitch(LISTS, ['gone'], false);
    const { api, fetchDigest } = await openLists(now);
    const change = vi.spyOn(api, 'switchDigestSources').mockImplementation(async (keys, isOn) => {
      now = withSwitch(now, keys, isOn);
      return now;
    });
    const sector = list('Use the lists of Aerospace and defense');
    expect(sector).toBePartiallyChecked();
    fireEvent.click(sector);
    expect(await screen.findByText('1 list is in use now.')).toBeInTheDocument();
    expect(change).toHaveBeenLastCalledWith(['gone'], true);
    expect(sector).toBeChecked();
    fireEvent.click(sector);
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(['acme', 'gone'], false));
    expect(sector).not.toBeChecked();
    expect(screen.getByText('2 lists are no longer in use.')).toBeInTheDocument();
    press('Undo');
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(['acme', 'gone'], true));
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();

    press('Use None');
    await waitFor(() =>
      expect(change).toHaveBeenLastCalledWith(['own-1', 'beta', 'acme', 'gone'], false),
    );
    const none = screen.getByRole('button', { name: 'Use None' });
    expect(none).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(none);
    chooseOption(screen.getByRole('combobox', { name: 'Sector' }), 'Job sites');
    press('Use All');
    await waitFor(() => expect(change).toHaveBeenLastCalledWith(['boards'], true));
    expect(change).toHaveBeenCalledTimes(5);

    // The number of lists that a look reads has changed with them.
    press('Back to Job Digest');
    await waitFor(() => expect(fetchDigest).toHaveBeenCalledTimes(2));
  });

  it('say next to a switch why it could not be stored, and show how it is', async () => {
    const { api } = await openLists();
    const change = vi
      .spyOn(api, 'switchDigestSources')
      .mockRejectedValue(new ApiError('The database cannot be reached.', 503));
    press(/^Banks and investment/);
    fireEvent.click(list('Beta Trading'));
    expect(await row('Beta Trading').findByRole('alert')).toHaveTextContent(
      'The database cannot be reached.',
    );
    expect(list('Beta Trading')).toBeChecked();
    press(/^Banks and investment/);
    const sector = list('Use the lists of Aerospace and defense');
    fireEvent.click(sector);
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(sector).toBeChecked();
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    press('Use None');
    await waitFor(() => expect(change).toHaveBeenCalledTimes(3));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
  });

  it('can be read once more where something was wrong', async () => {
    const { api } = await openLists();
    let answer: (check: ListCheck) => void = vi.fn();
    const check = vi
      .spyOn(api, 'checkDigestSource')
      .mockRejectedValueOnce(new ApiError('This site cannot be reached.', 422))
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
    press(/^Banks and investment/);
    expect(row('Beta Trading').queryByRole('button', { name: 'Check Again' })).toBeNull();
    press(/^Banks and investment/);
    press(/^Aerospace and defense/);
    const again = () => row('Gone Drones').getByRole('button', { name: 'Check Again' });
    fireEvent.click(again());
    expect(await row('Gone Drones').findByRole('alert')).toHaveTextContent(
      'This site cannot be reached.',
    );
    fireEvent.click(again());
    expect(row('Gone Drones').getByRole('button', { name: 'Checking...' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    vi.spyOn(api, 'fetchDigestSources').mockResolvedValue(
      makeSources({
        sources: [makeSource({ key: 'gone', name: 'Gone Drones', read: 8, total: 8, fitting: 2 })],
      }),
    );
    await act(async () => answer(makeListCheck({ read: 8 })));
    expect(
      await screen.findByText('Read on December 24, 2026: 8 jobs, 2 fit.'),
    ).toBeInTheDocument();
    expect(check).toHaveBeenCalledWith('gone', expect.any(AbortSignal));
  });

  it('stop being read when somebody leaves', async () => {
    const { api, unmount } = await openLists();
    const signals: AbortSignal[] = [];
    vi.spyOn(api, 'checkDigestSource').mockImplementation(
      (_key, signal) =>
        new Promise((_resolve, reject) => {
          signals.push(signal!);
          signal!.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    press(/^Aerospace and defense/);
    fireEvent.click(row('Gone Drones').getByRole('button', { name: 'Check Again' }));
    unmount();
    await waitFor(() => expect(signals.map(({ aborted }) => aborted)).toEqual([true]));
  });

  it('are asked for again when a look ends', async () => {
    const { api } = await renderDigest();
    let end: () => void = vi.fn();
    vi.spyOn(api, 'streamJobLook').mockImplementation(
      () =>
        new Promise((resolve) => {
          end = resolve;
        }),
    );
    press('Look for Jobs');
    press('Where and When to Look');
    await screen.findByRole('heading', { name: 'Lists of employers and job sites' });
    expect(api.fetchDigestSources).toHaveBeenCalledTimes(1);
    await act(async () => end());
    await waitFor(() => expect(api.fetchDigestSources).toHaveBeenCalledTimes(2));
  });

  it('are removed only when a person added them, after a question', async () => {
    const { api } = await openLists();
    const remove = vi
      .spyOn(api, 'removeDigestSource')
      .mockRejectedValueOnce(new Error('No connection.'))
      .mockResolvedValue({ ...LISTS, sources: SOURCES.slice(0, -1) });
    byName();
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
  const submit = (name = 'Check This List') =>
    fireEvent.click(dialog().getByRole('button', { name }));

  it('refuses what is no address or is there already, and says it at the field', async () => {
    const { api } = await openLists();
    const check = vi.spyOn(api, 'checkNewList');
    press('Add a List');
    submit();
    expect(dialog().getByRole('alert')).toHaveTextContent('Enter the web address of the list.');
    expect(field(/^Web address/)).toHaveFocus();
    fill(/^Web address/, 'my jobs');
    expect(dialog().getByRole('alert')).toHaveTextContent('Enter a complete web address');
    fill(/^Web address/, 'jobs.example/acme');
    expect(dialog().getByRole('alert')).toHaveTextContent('This list is there already: “Acme Robotics”.');
    submit();
    expect(check).not.toHaveBeenCalled();
  });

  it('reads the list once, says what it found, and adds it after that', async () => {
    const { api } = await openLists();
    const check = vi
      .spyOn(api, 'checkNewList')
      .mockRejectedValueOnce(new ApiError('There is no list of jobs on this page.', 422))
      .mockResolvedValue(makeListCheck());
    let answer: (lists: DigestSources) => void = vi.fn();
    const add = vi.spyOn(api, 'addDigestSource').mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    press('Add a List');
    fill(/^Web address/, 'careers.example/jobs');
    submit();
    expect(await dialog().findByRole('alert')).toHaveTextContent(
      'There is no list of jobs on this page.',
    );
    expect(dialog().queryByRole('textbox', { name: /^Name/ })).not.toBeInTheDocument();
    submit();
    expect(dialog().getByText(/^Reading the list/)).toBeInTheDocument();
    expect(await dialog().findByText('The list has 40 jobs, and a look reads all of them.')).toBeVisible();
    expect(check).toHaveBeenLastCalledWith('https://careers.example/jobs', expect.any(AbortSignal));
    expect(
      dialog().getByText(/^3 jobs fit what you look for\. The other 37 would be left out\./),
    ).toHaveTextContent('The list has the texts of its jobs, too.');
    expect(dialog().getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Simulation Intern',
      'Accountant',
    ]);
    expect(add).not.toHaveBeenCalled();

    expect(field(/^Name/)).toHaveValue('Careers Example');
    fill(/^Name/, 'x'.repeat(101));
    submit('Add List');
    expect(dialog().getByRole('alert')).toHaveTextContent('Use at most 100 characters.');
    fill(/^Name/, ' Careers ');
    submit('Add List');
    expect(dialog().getByText(/^Adding the list/)).toBeInTheDocument();
    expect(dialog().getByRole('button', { name: 'Add List' })).toBeDisabled();
    expect(add).toHaveBeenCalledExactlyOnceWith(
      { url: 'https://careers.example/jobs', name: 'Careers' },
      expect.any(AbortSignal),
    );
    await act(async () =>
      answer({
        ...LISTS,
        sources: [...SOURCES, makeSource({ key: 'own-2', name: 'Careers', sector: 'own' })],
      }),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    press(/^Added by you/);
    expect(list('Careers')).toBeChecked();
    expect(keptDigestForms()).toEqual([]);
  });

  it.each([
    [
      { is_newest: true, is_whole: false, total: 9000, read: 500, has_texts: false, fitting: 1 },
      'The list has 9,000 jobs. A look reads the newest 500 of them.',
      /^1 job fits what you look for\. The other 499 would be left out\. The list does not have the texts/,
    ],
    [
      { is_whole: false, total: 90, read: 30, fitting: 0, message: 'The site ended the list early.' },
      'Only 30 of 90 jobs could be read.',
      /^None of these jobs fits what you look for at the moment/,
    ],
    [
      { total: 0, read: 0, fitting: 0, titles: [], message: 'Come back later.' },
      'The list has no open job at the moment.',
      'Come back later.',
    ],
  ])('says how much of the list a look can read (%#)', async (patch, part, about) => {
    const { api } = await openLists();
    vi.spyOn(api, 'checkNewList').mockResolvedValue(makeListCheck(patch));
    press('Add a List');
    fill(/^Web address/, 'careers.example/jobs');
    submit();
    expect(await dialog().findByText(part)).toBeInTheDocument();
    expect(dialog().getByText(about)).toBeInTheDocument();
  });

  it('checks again when the address changes, and keeps a name that somebody typed', async () => {
    const { api } = await openLists();
    const signals: AbortSignal[] = [];
    vi.spyOn(api, 'checkNewList')
      .mockResolvedValueOnce(makeListCheck())
      .mockImplementationOnce(
        (_url, signal) =>
          new Promise((_resolve, reject) => {
            signals.push(signal!);
            signal!.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      )
      .mockResolvedValue(makeListCheck({ name: 'Another Name' }));
    press('Add a List');
    fill(/^Web address/, 'careers.example/jobs');
    submit();
    await dialog().findByRole('button', { name: 'Add List' });
    // The same address, only written in full.
    fill(/^Web address/, 'https://careers.example/jobs');
    expect(dialog().getByRole('button', { name: 'Add List' })).toBeInTheDocument();
    fill(/^Name/, 'Mine');
    fill(/^Web address/, 'careers.example/other');
    submit();
    fill(/^Web address/, 'careers.example/third');
    expect(signals[0].aborted).toBe(true);
    expect(dialog().queryByText(/^Reading the list/)).not.toBeInTheDocument();
    submit();
    await dialog().findByRole('button', { name: 'Add List' });
    expect(field(/^Name/)).toHaveValue('Mine');
    expect(dialog().queryByRole('alert')).not.toBeInTheDocument();
  });

  it('stops reading when it is closed, and comes back after the app ended', async () => {
    const { api, unmount } = await openLists();
    const signals: AbortSignal[] = [];
    vi.spyOn(api, 'checkNewList').mockImplementation(
      (_url, signal) =>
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
    const digest = makeDigest();
    const again = await renderDigest(digest, { lists: LISTS, isInLists: true });
    expect(dialog().getByText(/^Your changes from last time are back/)).toBeInTheDocument();
    expect(field(/^Web address/)).toHaveValue('careers.example/jobs');
    vi.spyOn(again.api, 'checkNewList').mockReturnValue(new Promise(() => undefined));
    submit();
    fireEvent.click(dialog().getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(keptDigestForms()).toEqual([]);
    expect(await screen.findByRole('button', { name: 'Add a List' })).toBeInTheDocument();
  });
});
