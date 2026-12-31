import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Application } from '../../api/applicationTypes';
import { ApiError, type StudioApiClient } from '../../api/client';
import type { FoundJob, FoundJobDetails } from '../../api/digestTypes';
import { makeApplication } from '../../test/applications';
import { makeDigest, makeFoundJob, makeFoundJobDetails } from '../../test/digest';
import { renderDigest } from '../../test/renderDigest';
import { chooseOption } from '../../test/selectMenu';

const JOBS = [
  makeFoundJob({ is_new: true }),
  makeFoundJob({
    id: 'j-2',
    title: 'Quant Research Intern',
    company: 'Beta Trading',
    places: ['London, UK'],
    countries: ['United Kingdom'],
    workplace: 'Hybrid',
    works: 'hybrid',
    level: 'unclear',
    fields: ['Quantitative Finance'],
    posted_at: null,
    decision: 'saved',
    sources: ['Beta Trading', 'Example Network'],
    fit: { score: 91, level: 'strong' },
    notes: ['It asks for a PhD.'],
  }),
  makeFoundJob({ id: 'j-3', title: 'Marketing Intern', decision: 'dismissed' }),
  makeFoundJob({ id: 'j-4', title: 'Old Internship', is_closed: true }),
  makeFoundJob({ id: 'j-5', title: 'Robot Intern', application_id: 'a-1', has_text: false }),
];
const DIGEST = makeDigest({ jobs: JOBS });

const card = (title: string) => screen.getByRole('article', { name: title });
const titles = () =>
  screen.getAllByRole('article').map((job) => within(job).getByRole('heading').textContent);
const press = (within_: HTMLElement, name: string) =>
  fireEvent.click(within(within_).getByRole('button', { name }));
const tile = (name: string) =>
  within(screen.getByRole('group', { name: 'Show jobs by where they stand' })).getByRole('button', {
    name,
  });

/** Opens the details of a job, which hold what is seldom needed. */
const openDetails = (title: string) => {
  press(card(title), 'Details');
  return card(title);
};

/** How far something that is done with a job is. */
const progressOf = (job: HTMLElement) =>
  within(job)
    .getAllByRole('status')
    .map(({ textContent }) => textContent)
    .join('');

describe('the list of found jobs', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the open jobs, the newest first, with what matters about each', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-24T12:00:00'), toFake: ['Date'] });
    try {
      await renderDigest(DIGEST);
    } finally {
      vi.useRealTimers();
    }
    expect(titles()).toEqual(['Quant Research Intern', 'Simulation Intern', 'Robot Intern']);
    expect(screen.getByText('Showing 3 of 3 jobs')).toBeInTheDocument();
    const best = card('Quant Research Intern');
    for (const text of [
      'Beta Trading',
      'London, UK',
      'Hybrid',
      'For students or beginners',
      'Saved',
      'Found today',
      'Strong fit · 91%',
      'It asks for a PhD.',
    ]) {
      expect(best).toHaveTextContent(text);
    }
    expect(card('Simulation Intern')).toHaveTextContent('Posted 4 days ago');
    expect(within(card('Simulation Intern')).getByText('New')).toBeInTheDocument();
    expect(within(card('Robot Intern')).getByText('In Applications')).toBeInTheDocument();
    // The rest is there on request.
    expect(within(best).queryByRole('link')).not.toBeInTheDocument();
    openDetails('Quant Research Intern');
    expect(within(best).getByRole('link', { name: 'Open Page: Quant Research Intern' })).toHaveAttribute(
      'href',
      'https://jobs.example/acme/1',
    );
    expect(best).toHaveTextContent('Found atBeta Trading and Example Network');
    press(best, 'Details');
    expect(within(best).queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText(/^The fit is only a first idea, worked out without AI/)).toBeVisible();
  });

  it.each([
    ['1 New', ['Simulation Intern']],
    ['1 Saved', ['Quant Research Intern']],
    ['1 In Applications', ['Robot Intern']],
    ['1 Not for me', ['Marketing Intern']],
    ['1 Closed', ['Old Internship']],
    ['3 Open jobs', ['Quant Research Intern', 'Simulation Intern', 'Robot Intern']],
  ])('shows one part of the list: %s', async (name, expected) => {
    await renderDigest(DIGEST);
    fireEvent.click(tile(name));
    expect(titles()).toEqual(expected);
    expect(screen.getByText(`Showing ${expected.length} of ${expected.length} jobs`)).toBeVisible();
  });

  it('is searched, filtered and sorted', async () => {
    const user = userEvent.setup();
    await renderDigest(DIGEST);
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'united kingdom phd');
    expect(titles()).toEqual(['Quant Research Intern']);
    expect(screen.getByText('Showing 1 of 3 jobs')).toBeInTheDocument();
    await user.clear(screen.getByRole('searchbox', { name: 'Search' }));
    chooseOption(screen.getByRole('combobox', { name: 'Found at' }), 'Acme Robotics');
    expect(titles()).toEqual(['Simulation Intern', 'Robot Intern']);
    chooseOption(screen.getByRole('combobox', { name: 'Kind of job' }), 'Internship');
    await user.type(screen.getByRole('searchbox', { name: 'Search' }), 'nothing like it');
    expect(screen.getByText('No jobs match your search and filters.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    chooseOption(screen.getByRole('combobox', { name: 'Sort by' }), 'Company');
    expect(titles()).toEqual(['Simulation Intern', 'Robot Intern', 'Quant Research Intern']);
    chooseOption(screen.getByRole('combobox', { name: 'Sort by' }), 'Fit');
    expect(titles()[0]).toBe('Quant Research Intern');
  });

  it('puts a job aside, takes that back where it was, and has the focus follow', async () => {
    const { api } = await renderDigest(DIGEST);
    const decide = vi
      .spyOn(api, 'decideOnJob')
      .mockImplementation(async (id, decision) => ({
        ...JOBS.find((job) => job.id === id)!,
        decision,
      }));
    const notForMe = within(card('Quant Research Intern')).getByRole('button', {
      name: 'Not for Me',
    });
    notForMe.focus();
    fireEvent.click(notForMe);
    const undo = await screen.findByRole('button', { name: 'Undo' });
    expect(decide).toHaveBeenLastCalledWith('j-2', 'dismissed');
    await waitFor(() => expect(undo).toHaveFocus());
    expect(card('Quant Research Intern')).toHaveTextContent(
      'Quant Research Intern, Beta Trading: marked as not for you.',
    );
    expect(screen.getByText('Showing 2 of 2 jobs')).toBeInTheDocument();
    expect(tile('2 Not for me')).toBeInTheDocument();

    fireEvent.click(undo);
    // It was saved before.
    await waitFor(() => expect(decide).toHaveBeenLastCalledWith('j-2', 'saved'));
    const again = await within(card('Quant Research Intern')).findByRole('button', {
      name: 'Not for Me',
    });
    await waitFor(() => expect(again).toHaveFocus());

    fireEvent.click(again);
    await screen.findByRole('button', { name: 'Undo' });
    chooseOption(screen.getByRole('combobox', { name: 'Sort by' }), 'Job title');
    expect(titles()).toEqual(['Robot Intern', 'Simulation Intern']);
  });

  it('shows a job that was put aside earlier again, and saves and forgets one', async () => {
    const { api } = await renderDigest(DIGEST);
    const decide = vi
      .spyOn(api, 'decideOnJob')
      .mockImplementation(async (id, decision) => ({
        ...JOBS.find((job) => job.id === id)!,
        decision,
      }));
    press(card('Quant Research Intern'), 'Remove from Saved');
    await waitFor(() => expect(tile('0 Saved')).toBeInTheDocument());
    press(card('Quant Research Intern'), 'Save');
    await waitFor(() => expect(tile('1 Saved')).toBeInTheDocument());
    fireEvent.click(tile('1 Not for me'));
    press(card('Marketing Intern'), 'Show Again');
    await waitFor(() => expect(decide).toHaveBeenLastCalledWith('j-3', 'none'));
    // Still there, in case it was a slip.
    expect(await within(card('Marketing Intern')).findByRole('button', { name: 'Not for Me' })).toBeVisible();
    expect(tile('4 Open jobs')).toBeInTheDocument();
  });

  it('says why a decision could not be saved, next to it', async () => {
    const { api } = await renderDigest(DIGEST);
    let fail: (err: Error) => void = vi.fn();
    vi.spyOn(api, 'decideOnJob').mockReturnValue(
      new Promise((_resolve, reject) => {
        fail = reject;
      }),
    );
    const job = card('Simulation Intern');
    press(job, 'Save');
    expect(within(job).getByRole('status')).toHaveTextContent('Saving...');
    expect(within(job).getByRole('button', { name: 'Save' })).toHaveAttribute('aria-disabled', 'true');
    press(job, 'Save');
    await act(async () => fail(new ApiError('The database cannot be reached.', 503)));
    expect(within(job).getByRole('alert')).toHaveTextContent('The database cannot be reached.');
    expect(api.decideOnJob).toHaveBeenCalledTimes(1);
  });

  it('shows why a job fits as it does, also after a failure', async () => {
    const { api } = await renderDigest(DIGEST);
    vi.spyOn(api, 'fetchFoundJob')
      .mockRejectedValueOnce(new Error('No connection.'))
      .mockResolvedValue(
        makeFoundJobDetails({
          fit_parts: [
            ...makeFoundJobDetails().fit_parts,
            {
              name: 'skills',
              percent: null,
              share: 0,
              met: [],
              missing: [],
              reason: 'The text names fewer than three tools.',
            },
          ].slice(1) as FoundJobDetails['fit_parts'],
        }),
      );
    const job = openDetails('Simulation Intern');
    expect(await within(job).findByRole('alert')).toHaveTextContent('No connection.');
    press(job, 'Try Again');
    expect(within(job).getByText('Loading the reasons...')).toBeInTheDocument();
    expect(await within(job).findAllByRole('heading', { name: 'Tools and skills' })).toHaveLength(2);
    expect(job).toHaveTextContent('44% · counts 50%');
    expect(job).toHaveTextContent('Python, C++In your Career Database');
    expect(job).toHaveTextContent('RustNot in your Career Database');
    expect(job).toHaveTextContent('Not countedThe text names fewer than three tools.');
    press(job, 'Details');
    expect(within(job).queryByRole('heading', { name: 'Tools and skills' })).not.toBeInTheDocument();
  });

  it('shows tidy names, and in the details what the list says', async () => {
    const { api } = await renderDigest(
      makeDigest({
        jobs: [
          makeFoundJob({
            title: 'Internship - Data Engineer - Nantes H/F - SOM',
            shown_title: 'Data Engineer',
            company: 'SOM - ORTEX GROUP',
            shown_company: 'SOM',
            company_group: 'Ortex',
          }),
        ],
      }),
    );
    vi.spyOn(api, 'fetchFoundJob').mockResolvedValue(
      makeFoundJobDetails({ credits: ['Jobs by Example Boards (boards.example)'] }),
    );
    const job = card('Data Engineer');
    expect(within(job).getByText('SOM')).toBeVisible();
    expect(job).not.toHaveTextContent('Nantes H/F');
    openDetails('Data Engineer');
    expect(job).toHaveTextContent('As publishedInternship - Data Engineer - Nantes H/F - SOM');
    expect(job).toHaveTextContent('Company as publishedSOM - ORTEX GROUP');
    expect(job).toHaveTextContent('GroupOrtex');
    // Some sites ask to be named.
    expect(await within(job).findByText('Jobs by Example Boards (boards.example)')).toBeVisible();
    press(job, 'Read the Posting');
    expect(await screen.findByRole('dialog', { name: 'Data Engineer' })).toHaveTextContent('SOM ·');
  });

  it('finds a company by the name of one of its branches', async () => {
    const user = userEvent.setup();
    const others = Array.from({ length: 13 }, (_, index) =>
      makeFoundJob({ id: `o-${index}`, title: `Job ${index}`, company: `Employer ${index}` }),
    );
    const branch = (id: string, name: string) =>
      makeFoundJob({ id, title: id, company: name, company_group: 'Ortex' });
    await renderDigest(
      makeDigest({ jobs: [...others, branch('North', 'SOM'), branch('South', 'Sonotec')] }),
    );
    await user.click(screen.getByRole('button', { name: 'Company: All companies' }));
    await user.type(screen.getByRole('combobox', { name: 'Search companies' }), 'sonotec');
    await user.click(screen.getByRole('option', { name: 'Ortex 2 jobs' }));
    expect(titles().sort()).toEqual(['North', 'South']);
    expect(screen.getByRole('button', { name: 'Company: Ortex (2 jobs)' })).toBeVisible();
  });

  it('shows a long list of places on request', async () => {
    const places = Array.from({ length: 30 }, (_, index) => `Town ${index + 1}`);
    await renderDigest(makeDigest({ jobs: [makeFoundJob({ places })] }));
    const job = card('Simulation Intern');
    expect(job).not.toHaveTextContent('Town 4');
    press(job, '27 more places');
    expect(job).toHaveTextContent('Town 30');
    press(job, 'Fewer places');
    expect(job).not.toHaveTextContent('Town 4');
  });

  it('goes from page to page', async () => {
    const jobs = Array.from({ length: 30 }, (_, index) =>
      makeFoundJob({ id: `n-${index}`, title: `Job ${index + 1}`, places: [], company: '', url: '' }),
    );
    await renderDigest(makeDigest({ jobs }));
    expect(screen.getAllByRole('article')).toHaveLength(24);
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    expect(screen.getAllByRole('article')).toHaveLength(6);
    expect(screen.getByText('25–30 of 30 jobs')).toBeInTheDocument();
  });

  it('says that jobs without a use are deleted, where they are', async () => {
    await renderDigest(DIGEST);
    const note = /are deleted 60 days after the app last saw them/;
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    for (const part of ['1 Not for me', '1 Closed']) {
      fireEvent.click(tile(part));
      expect(screen.getByText(note)).toBeVisible();
    }
  });

  it('shows the terms of a job, and what it leaves open', async () => {
    const job = makeFoundJob({
      works: 'remote',
      contracts: ['fixed_term'],
      hours: ['full_time', 'part_time'],
      pay: { least: 1200, most: 1500, currency: 'EUR', per: 'month' },
      starts: '2027-03',
      lasts: { least: 4, most: 6 },
      experience: 0,
      open: ['region', 'age', 'currency', 'remote_from'],
    });
    await renderDigest(makeDigest({ jobs: [job] }));
    const shown = card('Simulation Intern');
    expect(shown).toHaveTextContent('€1,200–€1,500 a month');
    expect(within(shown).getByText('Remote')).toBeVisible();
    for (const note of [
      'Not stated: the region and the day it was posted.',
      'Its pay is in another currency than yours.',
      'It is remote, but does not say from which countries.',
    ]) {
      expect(within(shown).getByText(note)).toBeVisible();
    }
    openDetails('Simulation Intern');
    const terms = within(shown)
      .getAllByRole('term')
      .map((term) => `${term.textContent}: ${term.nextSibling?.textContent}`);
    expect(terms).toEqual([
      'Kind of job: Internship',
      'Field: Machine Learning',
      'Workplace: Remote',
      'Contract: Fixed-term',
      'Working hours: Full-time, Part-time',
      'Pay: €1,200–€1,500 a month',
      'Start: March 2027',
      'Length: 4 to 6 months',
      'Experience: None needed',
      'Posted: December 20, 2026',
      'Found at: Acme Robotics',
    ]);
    expect(await within(shown).findByRole('heading', { name: 'Tools and skills' })).toBeVisible();
  });

  it('says how many jobs a detail hides, and leads to where that can be changed', async () => {
    await renderDigest(
      makeDigest({
        jobs: JOBS,
        hidden: [
          { why: 'pay', count: 1200 },
          { why: 'region', count: 1 },
        ],
        not_kept: 3,
      }),
    );
    expect(screen.getByText(/^1,201 found jobs are hidden by a detail/)).toBeVisible();
    expect(screen.getByText(/^3 more jobs were found, but not kept/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Region 1 job, change it' }));
    expect(screen.getByRole('button', { name: 'Countries: Add a country' })).toHaveFocus();
    fireEvent.click(screen.getByRole('tab', { name: 'Found Jobs' }));
    fireEvent.click(screen.getByRole('button', { name: 'Pay 1,200 jobs, change it' }));
    // It is behind More, which opens for it.
    expect(screen.getByRole('textbox', { name: 'Amount' })).toHaveFocus();
    // Whoever comes back later begins at the top.
    fireEvent.click(screen.getByRole('tab', { name: 'Found Jobs' }));
    fireEvent.click(screen.getByRole('tab', { name: 'What You Look For' }));
    expect(screen.queryByRole('textbox', { name: 'Amount' })).not.toBeInTheDocument();
  });

  it('says so when nothing fits yet', async () => {
    const { unmount } = await renderDigest(makeDigest({ jobs: [] }));
    expect(screen.getByText(/^No job fits what you look for yet/)).toBeInTheDocument();
    unmount();
    // Then it matters most why.
    await renderDigest(makeDigest({ jobs: [], hidden: [{ why: 'age', count: 1 }] }));
    expect(screen.getByText(/^1 found job is hidden by a detail/)).toBeVisible();
  });
});

describe('what comes after a found job', () => {
  afterEach(() => vi.restoreAllMocks());

  it('adds it to the applications, and opens the application', async () => {
    const { api, onApplicationAdded, onOpenApplication, onWriteResume } = await renderDigest(DIGEST);
    const add = vi
      .spyOn(api, 'addFoundJobToApplications')
      .mockRejectedValueOnce(new Error('No connection.'))
      .mockResolvedValue(makeApplication({ id: 'a-7' }));
    const job = openDetails('Simulation Intern');
    press(job, 'Add to Applications');
    expect(await within(job).findByRole('alert')).toHaveTextContent('No connection.');
    press(job, 'Add to Applications');
    fireEvent.click(await within(job).findByRole('button', { name: 'Open Application' }));
    expect(add).toHaveBeenCalledWith('j-1', {});
    expect(onOpenApplication).toHaveBeenCalledWith('a-7');
    expect(onApplicationAdded).toHaveBeenCalledTimes(1);
    expect(onWriteResume).not.toHaveBeenCalled();
    expect(tile('2 In Applications')).toBeInTheDocument();
  });

  it('writes a resume for it', async () => {
    const { api, onWriteResume } = await renderDigest(DIGEST);
    const application = makeApplication();
    vi.spyOn(api, 'addFoundJobToApplications').mockResolvedValue(application);
    press(openDetails('Simulation Intern'), 'Write a Resume');
    await waitFor(() => expect(onWriteResume).toHaveBeenCalledExactlyOnceWith(application));
  });

  it('writes none while the Studio is busy', async () => {
    const { api, onWriteResume } = await renderDigest(DIGEST, { isStudioBusy: true });
    const add = vi.spyOn(api, 'addFoundJobToApplications');
    const write = within(openDetails('Simulation Intern')).getByRole('button', { name: 'Write a Resume' });
    expect(write).toHaveAttribute('title', 'Available when the current documents are done');
    fireEvent.click(write);
    expect(add).not.toHaveBeenCalled();
    expect(onWriteResume).not.toHaveBeenCalled();
  });

  const BARE = makeFoundJob({ has_text: false });

  it('reads the page of a job without a text first, and can go on without it', async () => {
    const { api, onWriteResume } = await renderDigest(makeDigest({ jobs: [BARE] }));
    const read = vi
      .spyOn(api, 'readFoundJob')
      .mockRejectedValueOnce(new ApiError('This page asks for a login.', 422))
      .mockResolvedValueOnce(makeFoundJobDetails({ has_text: false }));
    const add = vi.spyOn(api, 'addFoundJobToApplications').mockResolvedValue(makeApplication());
    const job = openDetails('Simulation Intern');
    press(job, 'Write a Resume');
    expect(progressOf(job)).toMatch(/^Reading the page of the job first\.\.\./);
    expect(await within(job).findByRole('alert')).toHaveTextContent('This page asks for a login.');
    press(job, 'Write a Resume');
    await waitFor(() =>
      expect(within(job).getByRole('alert')).toHaveTextContent('has no text that the app can read'),
    );
    expect(read).toHaveBeenCalledTimes(2);
    expect(add).not.toHaveBeenCalled();
    press(job, 'Go On Without the Text');
    await waitFor(() => expect(onWriteResume).toHaveBeenCalledTimes(1));
    expect(read).toHaveBeenCalledTimes(2);
  });

  describe('whose list lacks what an application needs', () => {
    const dialog = () => screen.getByRole('dialog', { name: 'Add to Applications' });
    const save = () => press(dialog(), 'Add Application');

    it('asks for the company and the country, and adds it with them', async () => {
      const job = makeFoundJob({ company: '', countries: [], places: [] });
      const { api, onWriteResume } = await renderDigest(makeDigest({ jobs: [job] }));
      const application = makeApplication({ id: 'a-7' });
      const add = vi
        .spyOn(api, 'addFoundJobToApplications')
        .mockRejectedValueOnce(new ApiError('The database cannot be reached.', 503))
        .mockResolvedValue(application);
      press(openDetails('Simulation Intern'), 'Write a Resume');
      expect(await within(dialog()).findByText(/^Simulation Intern: the page/)).toBeVisible();
      save();
      const company = within(dialog()).getByRole('textbox', { name: 'Company' });
      expect(company).toHaveFocus();
      expect(within(dialog()).getAllByRole('alert')).toHaveLength(2);
      expect(add).not.toHaveBeenCalled();
      fireEvent.change(company, { target: { value: ' Acme Robotics ' } });
      chooseOption(within(dialog()).getByRole('button', { name: /^Country: / }), 'France');
      save();
      expect(await within(dialog()).findByText('The database cannot be reached.')).toBeVisible();
      expect(company).toHaveValue('Acme Robotics');
      save();
      await waitFor(() => expect(onWriteResume).toHaveBeenCalledExactlyOnceWith(application));
      expect(add).toHaveBeenLastCalledWith('j-1', {
        company: 'Acme Robotics',
        country: 'France',
      });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('asks only for what its page does not say either, and can be left', async () => {
      const job = makeFoundJob({ company: '', countries: [], has_text: false });
      const { api } = await renderDigest(makeDigest({ jobs: [job] }));
      vi.spyOn(api, 'readFoundJob').mockResolvedValue(makeFoundJobDetails({ countries: [] }));
      const add = vi.spyOn(api, 'addFoundJobToApplications');
      const opener = within(openDetails('Simulation Intern')).getByRole('button', {
        name: 'Add to Applications',
      });
      opener.focus();
      fireEvent.click(opener);
      expect(await screen.findByRole('button', { name: /^Country: / })).toBeInTheDocument();
      expect(within(dialog()).queryByRole('textbox', { name: 'Company' })).not.toBeInTheDocument();
      press(dialog(), 'Cancel');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(opener).toHaveFocus();
      expect(add).not.toHaveBeenCalled();
    });
  });

  const holdReading = (api: StudioApiClient) => {
    const signals: AbortSignal[] = [];
    vi.spyOn(api, 'readFoundJob').mockImplementation(
      (_id, signal) =>
        new Promise((_resolve, reject) => {
          signals.push(signal!);
          signal!.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    return signals;
  };

  it('stops reading a page on request, and when the view is left', async () => {
    const { api, unmount } = await renderDigest(makeDigest({ jobs: [BARE] }));
    const signals = holdReading(api);
    const add = vi.spyOn(api, 'addFoundJobToApplications');
    const job = openDetails('Simulation Intern');
    press(job, 'Add to Applications');
    press(job, 'Stop');
    await waitFor(() => expect(progressOf(job)).toBe(''));
    expect(within(job).queryByRole('alert')).not.toBeInTheDocument();
    press(job, 'Add to Applications');
    unmount();
    await waitFor(() => expect(signals.map(({ aborted }) => aborted)).toEqual([true, true]));
    expect(add).not.toHaveBeenCalled();
  });

  it('takes nobody who went on elsewhere back to the Studio', async () => {
    const { api, onWriteResume, onApplicationAdded, unmount } = await renderDigest(DIGEST);
    let answer: (application: Application) => void = vi.fn();
    vi.spyOn(api, 'addFoundJobToApplications').mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    press(openDetails('Simulation Intern'), 'Write a Resume');
    unmount();
    await act(async () => answer(makeApplication()));
    expect(onApplicationAdded).toHaveBeenCalledTimes(1);
    expect(onWriteResume).not.toHaveBeenCalled();
  });

  it('goes on from the posting itself, and says on the card how that goes', async () => {
    const { api, onOpenApplication, onWriteResume } = await renderDigest(DIGEST);
    const application = makeApplication({ id: 'a-7' });
    vi.spyOn(api, 'addFoundJobToApplications').mockResolvedValue(application);
    const read = () => {
      press(card('Simulation Intern'), 'Read the Posting');
      return screen.getByRole('dialog', { name: 'Simulation Intern' });
    };
    press(read(), 'Add to Applications');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(progressOf(card('Simulation Intern'))).toBe('Adding it to Applications...');
    expect(await within(card('Simulation Intern')).findByText('In Applications')).toBeVisible();
    press(read(), 'Open Application');
    expect(onOpenApplication).toHaveBeenCalledWith('a-7');
    press(screen.getByRole('dialog', { name: 'Simulation Intern' }), 'Write a Resume');
    await waitFor(() => expect(onWriteResume).toHaveBeenCalledExactlyOnceWith(application));
  });

  it('shows the text of a posting in a dialog that gives the focus back', async () => {
    const { api } = await renderDigest(DIGEST);
    vi.spyOn(api, 'fetchFoundJob')
      .mockRejectedValueOnce(new Error('No connection.'))
      .mockResolvedValue(
        makeFoundJobDetails({ text: 'First line.\n<b>Second</b> line.\n- A point', form: [] }),
      );
    const read = within(card('Simulation Intern')).getByRole('button', { name: 'Read the Posting' });
    read.focus();
    fireEvent.click(read);
    const dialog = screen.getByRole('dialog', { name: 'Simulation Intern' });
    expect(dialog).toHaveTextContent('Loading the text...');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('No connection.');
    press(dialog, 'Try Again');
    // The text is shown as it is, never as a page.
    expect(await within(dialog).findByText('<b>Second</b> line.')).toBeVisible();
    expect(within(dialog).getByRole('listitem')).toHaveTextContent('A point');
    expect(within(dialog).queryByRole('tablist')).not.toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(read).toHaveFocus();
  });

  it('sorts a posting into the parts of the standard form, and keeps its own text', async () => {
    const { api } = await renderDigest(DIGEST);
    vi.spyOn(api, 'fetchFoundJob').mockResolvedValue(makeFoundJobDetails());
    press(card('Simulation Intern'), 'Read the Posting');
    const dialog = within(screen.getByRole('dialog', { name: 'Simulation Intern' }));
    const part = async (name: string) =>
      within((await dialog.findByRole('heading', { name })).closest('section')!);
    const tasks = await part('What you would do');
    expect(tasks.getByText('Simulators')).toBeVisible();
    expect(tasks.getByRole('listitem')).toHaveTextContent('You will build simulators in Python.');
    expect((await part('Tools and technologies')).getByRole('listitem')).toHaveTextContent('Python');
    fireEvent.click(dialog.getByRole('tab', { name: 'Original Text' }));
    expect(dialog.getByRole('tabpanel')).toHaveTextContent(/^Your missionsYou will build/);
    expect(dialog.queryByText('What you would do')).not.toBeInTheDocument();
  });

  it('reads the page of a job whose text is not known yet, once', async () => {
    const { api } = await renderDigest(makeDigest({ jobs: [BARE] }));
    const fetchJob = vi.spyOn(api, 'fetchFoundJob');
    const found: FoundJob & FoundJobDetails = makeFoundJobDetails({
      text: '',
      fit: { score: 30, level: 'weak' },
    });
    const read = vi.spyOn(api, 'readFoundJob').mockResolvedValue(found);
    press(card('Simulation Intern'), 'Read the Posting');
    const dialog = screen.getByRole('dialog', { name: 'Simulation Intern' });
    expect(dialog).toHaveTextContent('Reading the page of the job...');
    expect(
      await within(dialog).findByText('The page of this job has no text that the app can read.'),
    ).toBeVisible();
    press(dialog, 'Close');
    expect(card('Simulation Intern')).toHaveTextContent('Weak fit · 30%');
    expect(read).toHaveBeenCalledTimes(1);
    expect(fetchJob).not.toHaveBeenCalled();
  });
});
