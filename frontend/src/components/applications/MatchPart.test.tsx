import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Application, EnglishDraft, Match } from '../../api/applicationTypes';
import { ApiError, type StudioApiClient } from '../../api/client';
import { useEnglishTexts } from '../../hooks/useEnglishTexts';
import { useMatchChecks } from '../../hooks/useMatchChecks';
import {
  makeApplication,
  makeEnglishDraft,
  makeFirstFit,
  makeLine,
  makeMatch,
} from '../../test/applications';
import { accessibilityProblems } from '../../test/axe';
import { createMockApi } from '../../test/mockStudioApi';
import { chooseOption } from '../../test/selectMenu';
import { announcementRegion } from '../../utils/announce';
import { ApplicationsView } from './ApplicationsView';
import { NO_BRIEF } from './applicationMeta';
import { matchLabel, matchText, verdictLabel } from './matchMeta';

const MODEL = { provider: 'gemini', geminiTier: 'free' } as const;
const { posting: POSTING } = makeApplication();
/** A posting that nobody can compare with anything. */
const WITHOUT_TEXT = { ...POSTING, brief: NO_BRIEF, description: '' };
const CHECK = 'Check the Match with AI';
const HANDLERS = { onWriteDocument: vi.fn(), onOpenStudio: vi.fn(), onCountChange: vi.fn() };

/** The view with the requests that go on when it is left, as in the app. */
function Harness({ api, isShown = true }: { api: StudioApiClient; isShown?: boolean }) {
  const english = useEnglishTexts(api);
  const matches = useMatchChecks(api, english.write);
  return (
    <>
      <div {...announcementRegion} />
      {isShown && (
        <ApplicationsView
          api={api}
          initialId="a-1"
          isStudioBusy={false}
          {...HANDLERS}
          englishRuns={english.runs}
          englishResult={english.stored}
          onPutInEnglish={(id) => void english.write(id, MODEL)}
          onRenewForm={(application) => void english.renew(application, MODEL)}
          onStopRenewal={english.stopRenewal}
          matchRuns={matches.runs}
          matchResult={matches.stored}
          onCheckMatch={(application) => void matches.check(application, MODEL)}
          onStopMatch={matches.stop}
        />
      )}
    </>
  );
}

async function show(...applications: Application[]) {
  const api = createMockApi();
  vi.spyOn(api, 'fetchApplications').mockResolvedValue(applications);
  const view = render(<Harness api={api} />);
  await screen.findAllByRole('article');
  return { api, ...view };
}

const card = () => within(screen.getAllByRole('article')[0]);
const button = (name: string | RegExp) => card().getByRole('button', { name });
const press = (name: string | RegExp) => fireEvent.click(button(name));
/** The part of the details about the match. */
const part = () =>
  within(card().getByRole('heading', { level: 4, name: 'Match' }).closest('section')!);
/** What the card itself says about the match, without its details. */
const onTheCard = () => button(/\(see the details\)$/).textContent;
const withMatch = (match: Partial<Match> = {}, patch: Partial<Application> = {}) =>
  makeApplication({ match: makeMatch(match), ...patch });

/** A request that answers when it is told to, and fails when it is stopped. */
function pending<T>() {
  let answer: (value: T) => void = () => undefined;
  const request = (signal?: AbortSignal) =>
    new Promise<T>((resolve, reject) => {
      answer = resolve;
      signal?.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')));
    });
  return { request, answer: (value: T) => answer(value) };
}

describe('the match of an application', () => {
  beforeEach(() => {
    // jsdom has no layout.
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('runs only when asked, and shows the result in the card and the details', async () => {
    const { api } = await show(makeApplication());
    const { request, answer } = pending<Application>();
    const check = vi
      .spyOn(api, 'checkApplicationMatch')
      .mockImplementation((_id, _model, signal) => request(signal));
    expect(card().getByText(/This is not your chance of being hired/)).toBeInTheDocument();
    expect(check).not.toHaveBeenCalled();

    button(CHECK).focus();
    press(CHECK);
    expect(await card().findByText('Checking the match...')).toBeInTheDocument();
    expect(button(CHECK)).toHaveAttribute('aria-disabled', 'true');
    expect(button(CHECK)).toHaveFocus();
    press(CHECK);
    expect(check).toHaveBeenCalledExactlyOnceWith(
      'a-1',
      { provider: 'gemini', gemini_tier: 'free' },
      expect.any(AbortSignal),
    );

    answer(withMatch());
    expect(
      await card().findByRole('button', { name: /^Good match · 72%, but 1 condition does not fit/ }),
    ).toBeInTheDocument();
    expect(card().getByText(/^Checked on 2026-12-20\./)).toBeInTheDocument();
    expect(button('Check Again')).toHaveFocus();
    await waitFor(() =>
      expect(screen.getAllByRole('status')[0]).toHaveTextContent(
        'The match of Simulation Engineer was checked. Good match · 72%, but 1 condition does not fit.',
      ),
    );
  });

  it('shows on request how the number came about and why every line is met or not', async () => {
    await show(withMatch());
    press('Show Why');
    for (const text of [
      '79% · counts 70% · 5.5 of 7 points',
      '50% · counts 30% · 1.5 of 3 points',
      'Does not change the number',
      'You name no work with it.',
      'You said that you can start in July 2027.',
      'Start date: July 2027 (your answer)',
      'Paris Area, France (where you live)',
      'Simulation (Focus Areas)',
      'Does not fit',
      'Fits',
      'Not compared',
      'Names no field of work',
    ]) {
      expect(card().getByText(text)).toBeInTheDocument();
    }
    expect(card().getAllByText('Close to your focus areas')).toHaveLength(2);
    const onlyYou = card().getAllByText('Only you can tell');
    expect(onlyYou).toHaveLength(2);
    for (const label of onlyYou) {
      const item = label.closest('li');
      expect(item?.querySelector('svg')).toBeInTheDocument();
      expect(item?.innerHTML).not.toMatch(/sky-|text-info/);
    }

    // What is missing comes first, and what is met waits in a long list.
    const asked = within(
      // The posting has a part of that name, too.
      card().getAllByRole('heading', { level: 5, name: 'What they ask for' })[0].closest('section')!,
    );
    const texts = () => asked.getAllByRole('listitem').map((item) => item.textContent);
    expect(texts()).toHaveLength(4);
    expect(texts()[0]).toBe('RustMissing · RequiredYou name no work with it.');
    expect(texts()[1]).toBe('SailingPartly met · Nice to havePython (Skills)');
    fireEvent.click(asked.getByRole('button', { name: '3 more lines: What they ask for' }));
    expect(texts()).toHaveLength(7);
    expect(texts()[5]).toContain('MIT, Master of Science (Education)');
    expect(texts()[6]).toContain('MATLABMet · Tools and technologies');
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.click(asked.getByRole('button', { name: '3 more lines: What they ask for' }));
    expect(texts()).toHaveLength(4);
  });

  it('keeps the reasons hidden until they are asked for', async () => {
    const { api } = await show(withMatch({ outdated: 'changed' }));
    const reasons = () => card().queryByText(/ of 7 points$/);
    // What has to be known without asking.
    for (const text of ['Good match · 72%, but 1 condition does not fit', /^Checked on/, /changed after that/]) {
      expect(card().getByText(text)).toBeInTheDocument();
    }
    expect(reasons()).not.toBeInTheDocument();
    expect(card().queryByText('Does not fit')).not.toBeInTheDocument();
    expect(button('Show Why')).toHaveAttribute('aria-expanded', 'false');
    expect(button('Show Why')).not.toHaveAttribute('aria-controls');

    press('Show Why');
    const shown = document.getElementById(button('Hide Why').getAttribute('aria-controls')!)!;
    expect(shown).toContainElement(reasons());
    expect(shown).toHaveTextContent('The number is the average of these parts');
    expect(button('Hide Why')).toHaveAttribute('aria-expanded', 'true');

    // A new check leaves them as they are.
    vi.spyOn(api, 'checkApplicationMatch').mockResolvedValue(withMatch());
    press('Check Again');
    await waitFor(() => expect(card().queryByText(/changed after that/)).not.toBeInTheDocument());
    expect(reasons()).toBeInTheDocument();

    // Where a click does not move the focus, it would be lost with the button that had it.
    button('3 more lines: What they ask for').focus();
    press('Hide Why');
    expect(reasons()).not.toBeInTheDocument();
    expect(button('Show Why')).toHaveFocus();
    press('Check Again');
    await waitFor(() => expect(card().queryByText('Checking the match...')).toBeNull());
    expect(reasons()).not.toBeInTheDocument();
  });

  it('leads from the card to the match, and leaves the reasons hidden', async () => {
    await show(withMatch());
    press('Details');
    expect(card().queryByRole('heading', { name: 'Match' })).not.toBeInTheDocument();
    press(/^Good match/);
    expect(card().getByRole('heading', { name: 'Match' })).toHaveFocus();
    expect(button('Show Why')).toBeInTheDocument();
    button('Details').focus();
    press(/^Good match/);
    expect(card().getByRole('heading', { name: 'Match' })).toHaveFocus();
    expect(button('Details')).toHaveAttribute('aria-expanded', 'true');
  });

  it('can be stopped, and nothing changes', async () => {
    const { api } = await show(withMatch());
    vi.spyOn(api, 'checkApplicationMatch').mockImplementation((_id, _model, signal) =>
      pending<Application>().request(signal),
    );
    press('Check Again');
    await card().findByText('Checking the match...');
    button('Stop').focus();
    press('Stop');
    await waitFor(() => expect(card().queryByRole('button', { name: 'Stop' })).toBeNull());
    expect(card().queryByRole('alert')).not.toBeInTheDocument();
    await waitFor(() => expect(card().getByRole('heading', { name: 'Match' })).toHaveFocus());
    expect(button(/^Good match · 72%/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getAllByRole('status')[0]).toHaveTextContent('The check was stopped.'),
    );
  });

  it('says what went wrong and can be repeated', async () => {
    const { api } = await show(makeApplication());
    const check = vi
      .spyOn(api, 'checkApplicationMatch')
      .mockRejectedValueOnce(new ApiError('The model did not compare enough. Try again.', 502))
      .mockResolvedValueOnce(withMatch({ conditions: [] }));
    press(CHECK);
    expect(await card().findByRole('alert')).toHaveTextContent('The model did not compare enough.');
    press(CHECK);
    expect(await card().findByRole('button', { name: 'Good match · 72% (see the details)' })).toBeInTheDocument();
    expect(card().queryByRole('alert')).not.toBeInTheDocument();
    expect(check).toHaveBeenCalledTimes(2);
  });

  it('goes on when the view is left', async () => {
    const { api, rerender } = await show(makeApplication());
    const { request, answer } = pending<Application>();
    vi.spyOn(api, 'checkApplicationMatch').mockImplementation((_id, _model, signal) =>
      request(signal),
    );
    press(CHECK);
    rerender(<Harness api={api} isShown={false} />);
    rerender(<Harness api={api} />);
    expect(await screen.findByText('Checking the match...')).toBeInTheDocument();
    answer(withMatch());
    expect(await card().findByRole('button', { name: /^Good match/ })).toBeInTheDocument();
  });

  it('puts the posting in its standard form first', async () => {
    const plain = makeApplication({
      posting: { ...POSTING, brief: NO_BRIEF }, needs_english: true,
    });
    const { api } = await show(plain);
    const { request, answer } = pending<EnglishDraft>();
    const write = vi
      .spyOn(api, 'draftApplicationEnglish')
      .mockImplementation((_id, _model, signal) => request(signal));
    vi.spyOn(api, 'putApplicationInEnglish').mockResolvedValue(makeApplication());
    const check = vi.spyOn(api, 'checkApplicationMatch').mockResolvedValue(withMatch());

    // Stopped in the first step, the second one never starts.
    press(CHECK);
    expect(
      await card().findByText('Putting the job posting in its standard form first...'),
    ).toBeInTheDocument();
    press('Stop');
    await waitFor(() => expect(card().queryByRole('button', { name: 'Stop' })).toBeNull());
    expect(card().queryByRole('alert')).not.toBeInTheDocument();
    expect(check).not.toHaveBeenCalled();

    press(CHECK);
    answer(makeEnglishDraft());
    expect(await card().findByRole('button', { name: /^Good match/ })).toBeInTheDocument();
    expect(write).toHaveBeenCalledTimes(2);
    expect(check).toHaveBeenCalledOnce();
  });

  it('does not compare a posting that could not be put in its standard form', async () => {
    const plain = makeApplication({ posting: { ...POSTING, brief: NO_BRIEF } });
    const { api } = await show(plain);
    vi.spyOn(api, 'draftApplicationEnglish').mockRejectedValue(new Error('No connection.'));
    const check = vi.spyOn(api, 'checkApplicationMatch');
    press(CHECK);
    expect(await card().findByText(/^The match was not checked, because/)).toBeInTheDocument();
    expect(card().getAllByRole('alert')).toHaveLength(2);
    expect(check).not.toHaveBeenCalled();
  });

  it('waits while the texts are being put in English', async () => {
    const plain = makeApplication({
      posting: { ...POSTING, brief: NO_BRIEF }, needs_english: true,
    });
    const { api } = await show(plain);
    const write = vi
      .spyOn(api, 'draftApplicationEnglish')
      .mockReturnValue(pending<EnglishDraft>().request());
    press('Put in English with AI');
    expect(button(CHECK)).toHaveAttribute('aria-disabled', 'true');
    press(CHECK);
    await act(async () => undefined);
    expect(write).toHaveBeenCalledOnce();
    expect(card().queryByRole('button', { name: 'Stop' })).toBeNull();
  });

  it('asks for the text of a posting that has none', async () => {
    const { api } = await show(makeApplication({ posting: WITHOUT_TEXT }));
    expect(onTheCard()).toBe('No match score: no job description (see the details)');
    press(/\(see the details\)$/);
    expect(card().getByRole('heading', { name: 'Match' })).toHaveFocus();
    expect(part().getByText('No match score: no job description')).toBeInTheDocument();
    expect(card().getByText(/because the job posting has no text/)).toBeInTheDocument();
    expect(card().queryByRole('button', { name: CHECK })).toBeNull();
    expect(card().queryByRole('button', { name: 'Show Why' })).toBeNull();
    expect(await accessibilityProblems()).toEqual([]);

    const edit = card().getAllByRole('button', { name: 'Edit Job Posting' })[0];
    edit.focus();
    fireEvent.click(edit);
    const dialog = within(screen.getByRole('dialog', { name: 'Edit Job Posting' }));
    const text = dialog.getByLabelText('Original text (optional)');
    expect(text).not.toHaveAccessibleDescription();
    fireEvent.change(text, { target: { value: 'Build engines.' } });
    vi.spyOn(api, 'updateApplicationPosting').mockResolvedValue(
      makeApplication({ posting: { ...WITHOUT_TEXT, description: 'Build engines.' } }),
    );
    fireEvent.click(dialog.getByRole('button', { name: 'Save Job Posting' }));
    await waitFor(() => expect(button(CHECK)).toHaveFocus());
    expect(onTheCard()).toBe('Match not checked (see the details)');
  });

  it('says for an event that there was no posting, and what to do if there is one', async () => {
    const event = { ...WITHOUT_TEXT, status: 'none', description: 'Hall 7, booth 12' } as const;
    await show(makeApplication({ posting: event }));
    expect(onTheCard()).toBe('No match score: no job posting (see the details)');
    expect(part().getByText('No match score: no job posting')).toBeInTheDocument();
    expect(card().getByText(/^There was no job posting, so there is nothing/)).toBeInTheDocument();
    expect(card().queryByRole('button', { name: CHECK })).toBeNull();
    expect(await accessibilityProblems()).toEqual([]);

    // A text alone stays what is known about the event, and the form says so.
    fireEvent.click(card().getAllByRole('button', { name: 'Edit Job Posting' })[0]);
    const dialog = within(screen.getByRole('dialog', { name: 'Edit Job Posting' }));
    const text = dialog.getByLabelText('Original text (optional)');
    expect(text).toHaveAccessibleDescription(/this text is only kept as context/);
    chooseOption(dialog.getByLabelText('Job posting'), 'Still open');
    expect(text).not.toHaveAccessibleDescription();
  });

  it('waits with the form of a posting while the texts are being put in English', async () => {
    const { api } = await show(
      makeApplication({ posting: WITHOUT_TEXT, needs_english: true }),
    );
    vi.spyOn(api, 'draftApplicationEnglish').mockReturnValue(pending<EnglishDraft>().request());
    press('Put in English with AI');
    for (const edit of card().getAllByRole('button', { name: 'Edit Job Posting' })) {
      expect(edit).toBeDisabled();
      expect(edit).toHaveAttribute('title', 'Available when its texts are in English');
    }
  });

  it('says when a match is out of date', async () => {
    const { unmount } = await show(withMatch({ outdated: 'changed' }));
    expect(card().getByText(/changed after that\. Check the match again/)).toBeInTheDocument();
    expect(onTheCard()).toBe(
      'Good match · 72%, but 1 condition does not fit (out of date) (see the details)',
    );
    unmount();

    // Its text was taken away after the check.
    const gone = await show(withMatch({ outdated: 'changed' }, { posting: WITHOUT_TEXT }));
    expect(card().getByText(/changed after that\. Add the text/)).toBeInTheDocument();
    expect(onTheCard()).toMatch(/^Good match · 72%/);
    expect(card().queryByRole('button', { name: 'Check Again' })).toBeNull();
    gone.unmount();

    await show(
      makeApplication({
        match: {
          score: null, level: null, parts: [], conditions: [],
          checked_at: '2026-12-20T10:00:00+00:00', outdated: 'method',
        },
      }),
    );
    expect(card().getByText(/^The match was checked on 2026-12-20, but/)).toBeInTheDocument();
    expect(card().queryByText(/%/)).not.toBeInTheDocument();
    expect(onTheCard()).toBe('Match needs a new check (see the details)');
    expect(button('Check Again')).toBeInTheDocument();
    expect(card().queryByRole('button', { name: 'Show Why' })).toBeNull();
  });

  it('gives no number when the posting asks for too little, and says why a part does not count', async () => {
    const [asked, work] = makeMatch().parts;
    const none = { percent: null, share: 0 };
    const { unmount } = await show(
      withMatch({
        score: null, level: null, conditions: [],
        parts: [
          { ...asked, ...none, reason: 'too_few', lines: asked.lines.slice(0, 2) },
          { ...work, ...none, reason: 'no_focus_areas', lines: [] },
        ],
      }),
    );
    expect(part().getByText('Match without a number')).toBeInTheDocument();
    press('Show Why');
    expect(card().getByText(/asks for too little to give a number/)).toBeInTheDocument();
    expect(card().getByText(/has no active focus area/)).toBeInTheDocument();
    expect(card().getAllByText('Not counted')).toHaveLength(2);
    expect(card().queryByText(/%/)).not.toBeInTheDocument();
    unmount();

    await show(withMatch({ score: null, level: null }));
    expect(button(/^Match without a number, and 1 condition does not fit/)).toBeInTheDocument();
  });

  it('shows what the app worked out without AI until there is a match', async () => {
    const { api } = await show(makeApplication({ first_fit: makeFirstFit() }));
    expect(onTheCard()).toBe('Good fit · 67% (without AI) (see the details)');
    expect(part().getByText('Good fit · 67% (without AI)')).toBeInTheDocument();
    expect(part().getByText(/It is a first idea, and not your chance of being hired/)).toBeInTheDocument();
    expect(part().getByText('Asks for a PhD, or for studies that lead to one.')).toBeInTheDocument();

    press('Show Why');
    const skills = within(part().getByRole('heading', { level: 5, name: 'Tools and skills' }).closest('section')!);
    expect(skills.getByText('33% · counts 50%')).toBeInTheDocument();
    expect(skills.getByText('Python')).toBeInTheDocument();
    expect(skills.getByText('Rust, Docker')).toBeInTheDocument();
    expect(part().getByText(/It is worked out as in the Job Digest/)).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);

    vi.spyOn(api, 'checkApplicationMatch').mockResolvedValue(withMatch({ conditions: [] }));
    press(CHECK);
    await waitFor(() => expect(onTheCard()).toBe('Good match · 72% (see the details)'));
    expect(part().queryByText(/without AI/)).toBeNull();
  });

  it('shows it for a match that has to be checked again, too', async () => {
    await show(withMatch({ score: null, outdated: 'method' }, { first_fit: makeFirstFit({ notes: [] }) }));
    expect(onTheCard()).toBe('Good fit · 67% (without AI) (see the details)');
    expect(part().getByText(/worked out in another way now.*It is a first idea/)).toBeInTheDocument();
    expect(button('Check Again')).toBeInTheDocument();
  });

  it('sorts and filters by the match', async () => {
    const titled = (id: string, title: string, patch: Partial<Application>) =>
      makeApplication({ id, posting: { ...POSTING, title }, ...patch });
    await show(
      titled('a-1', 'Unchecked', {}),
      titled('a-2', 'Weak', { match: makeMatch({ score: 12, level: 'weak' }) }),
      titled('a-3', 'Strong', { match: makeMatch({ score: 91, level: 'strong' }) }),
      titled('a-4', 'Without a number', { match: makeMatch({ score: null, level: null }) }),
      titled('a-5', 'Older method', { match: makeMatch({ score: null, outdated: 'method' }) }),
      titled('a-6', 'Event', { posting: { ...POSTING, title: 'Event', status: 'none' } }),
      titled('a-7', 'Without a text', { posting: { ...WITHOUT_TEXT, title: 'Without a text' } }),
      titled('a-8', 'Strong fit', { first_fit: makeFirstFit({ score: 95, level: 'strong' }) }),
    );
    // Every one of them says how it stands with its match.
    expect(screen.getAllByRole('button', { name: /\(see the details\)$/ })).toHaveLength(8);
    const titles = () =>
      screen.getAllByRole('article').map((item) => within(item).getByRole('heading', { level: 3 }).textContent);
    chooseOption(screen.getByLabelText('Sort by'), 'Match');
    // What AI has compared comes first, because the other numbers are only a first idea.
    expect(titles().slice(0, 3)).toEqual(['Strong', 'Weak', 'Strong fit']);
    const withoutNumber = titles().slice(3).sort();
    fireEvent.click(screen.getByRole('button', { name: /^Sort (ascending|descending|direction)/ }));
    expect(titles().slice(0, 3)).toEqual(['Strong fit', 'Weak', 'Strong']);
    expect(titles().slice(3).sort()).toEqual(withoutNumber);

    for (const [option, expected] of [
      ['Strong match or fit', ['Strong', 'Strong fit']],
      ['Weak match or fit', ['Weak']],
      ['Match without a number', ['Without a number']],
      ['Not checked with AI', ['Older method', 'Strong fit', 'Unchecked']],
      ['No job description or posting', ['Event', 'Without a text']],
    ] as const) {
      chooseOption(screen.getByLabelText('Match'), option);
      expect(titles().sort()).toEqual(expected);
    }
  });
});

describe('the words of a match', () => {
  it('counts the conditions that do not fit', () => {
    const unfit = makeLine({ kind: 'condition', verdict: 'missing' });
    expect(matchLabel(makeMatch({ conditions: [unfit, unfit] }))).toBe(
      'Good match · 72%, but 2 conditions do not fit',
    );
    expect(matchLabel(makeMatch({ conditions: [], score: 0, level: 'weak' }))).toBe('Weak match · 0%');
    expect(matchLabel(makeMatch({ conditions: [], score: null, level: null }))).toBe(
      'Match without a number',
    );
  });

  it('says when the standard form behind the number is out of date', () => {
    const match = makeMatch({ conditions: [] });
    const posting = { ...POSTING, is_brief_outdated: true };
    expect(matchText(makeApplication({ match }))).toBe('Good match · 72%');
    expect(matchText(makeApplication({ match, posting }))).toBe('Good match · 72% (out of date)');
  });

  it('names a verdict in the words of its part', () => {
    expect(verdictLabel({ kind: 'team', verdict: 'missing' })).toBe('Outside your focus areas');
    expect(verdictLabel({ kind: 'condition', verdict: 'only_you' })).toBe('Only you can tell');
    expect(verdictLabel({ kind: 'tool', verdict: 'missing' })).toBe('Missing');
  });
});
