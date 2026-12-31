import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Application, EnglishDraft, SortedPart } from '../../api/applicationTypes';
import { ApiError, type StudioApiClient } from '../../api/client';
import { useEnglishTexts } from '../../hooks/useEnglishTexts';
import { useMatchChecks } from '../../hooks/useMatchChecks';
import {
  makeApplication,
  makeBrief,
  makeEnglishDraft,
  makeMatch,
} from '../../test/applications';
import { accessibilityProblems } from '../../test/axe';
import { createMockApi } from '../../test/mockStudioApi';
import { announcementRegion } from '../../utils/announce';
import { NO_BRIEF } from './applicationMeta';
import { ApplicationsView } from './ApplicationsView';

const MODEL = { provider: 'gemini', geminiTier: 'free' } as const;
const AGAIN = 'Write It Again with AI';
const HANDLERS = { onWriteDocument: vi.fn(), onOpenStudio: vi.fn(), onCountChange: vi.fn() };
const { posting: POSTING } = makeApplication();
const OUTDATED = makeApplication({
  posting: { ...POSTING, is_brief_outdated: true },
  match: makeMatch(),
});

/** The view with the requests that go on when it is left, as in the app. */
function Harness({ api }: { api: StudioApiClient }) {
  const english = useEnglishTexts(api);
  const matches = useMatchChecks(api, english.write);
  return (
    <>
      <div {...announcementRegion} />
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
    </>
  );
}

const SORTED: SortedPart[] = [
  {
    part: 'responsibilities',
    lines: [
      { text: 'Your week:', is_heading: true },
      { text: 'Build engines', is_heading: false },
    ],
  },
];

async function show(application: Application = OUTDATED) {
  const api = createMockApi();
  vi.spyOn(api, 'fetchApplications').mockResolvedValue([application]);
  render(<Harness api={api} />);
  await screen.findByRole('article');
  return api;
}

const part = (title: string) =>
  within(screen.getByRole('heading', { level: 4, name: title }).closest('section')!);
const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => fireEvent.click(button(name));
const announced = () => screen.getAllByRole('status')[0];
/** What is said with the form and with its match, and not the short sign on the card. */
const OUTDATED_FORM = /standard form .*is out of date/;

/** Changes some fields of the job posting, and gives back what is sent for its standard form. */
async function edit(api: StudioApiClient, changed: Application, fields: Record<string, string>) {
  const update = vi.spyOn(api, 'updateApplicationPosting').mockResolvedValueOnce(changed);
  button('Edit Job Posting').focus();
  press('Edit Job Posting');
  press('Standard Form');
  for (const [name, value] of Object.entries(fields)) {
    fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
  }
  press('Save Job Posting');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  return update.mock.calls.at(-1)![1].brief;
}

describe('a posting that no model has read', () => {
  it('shows its text sorted, and offers to write the form with AI', async () => {
    const posting = { ...POSTING, brief: NO_BRIEF, form: SORTED };
    await show(makeApplication({ posting, needs_english: true }));
    const shown = part('Job posting');
    expect(shown.getByRole('heading', { name: 'What you would do' })).toBeVisible();
    expect(shown.getByText('Your week:')).toBeVisible();
    expect(shown.getByRole('listitem')).toHaveTextContent('Build engines');
    expect(shown.getByText(/^Sorted without AI/)).toBeVisible();
    expect(screen.getByText(/^The job posting is sorted without AI\. AI can also/)).toBeVisible();
    expect(button('Put in English with AI')).toBeEnabled();
    expect(shown.getByRole('button', { name: 'Original text: Job posting' })).toBeVisible();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('says what is missing when its text shows no parts', async () => {
    await show(
      makeApplication({ posting: { ...POSTING, brief: NO_BRIEF }, needs_english: true }),
    );
    expect(screen.getByText(/not in its standard English form yet/)).toBeVisible();
    expect(part('Job posting').queryByText(/^Sorted without AI/)).not.toBeInTheDocument();
  });
});

describe('a standard form that is out of date', () => {
  it('stays, and says so with the posting and with its match', async () => {
    const api = await show(makeApplication({ match: makeMatch() }));
    expect(screen.queryByText(/out of date/)).not.toBeInTheDocument();

    // A new text says nothing about the form, which is not sent.
    const sent = await edit(api, OUTDATED, { 'Original text (optional)': 'Sell engines.' });
    expect(sent).toBeNull();
    expect(part('Job posting').getByText(/^This standard form is out of date/)).toBeInTheDocument();
    expect(part('Job posting').getByText('A job on engines.')).toBeInTheDocument();
    expect(part('Match').getByText(/which is out of date, because/)).toBeInTheDocument();
    await waitFor(() =>
      expect(announced()).toHaveTextContent('The standard form of the job posting is out of date.'),
    );
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('is up to date once somebody says that it still fits', async () => {
    const posting = { ...OUTDATED.posting, text_basis: 'the text', form_hash: 'the form' };
    const api = await show({ ...OUTDATED, posting });
    const put = vi.spyOn(api, 'putApplicationInEnglish');
    button('It Still Fits').focus();
    press('It Still Fits');
    press('Cancel');
    expect(put).not.toHaveBeenCalled();

    // Somebody else was faster: the reason is said, and the list is read again.
    const reason = 'The job posting was changed meanwhile, so its standard form stays as it is.';
    put.mockRejectedValueOnce(new ApiError(reason, 409));
    press('It Still Fits');
    const dialog = within(screen.getByRole('alertdialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'It Still Fits' }));
    expect(await dialog.findByText(new RegExp(reason))).toBeInTheDocument();
    expect(api.fetchApplications).toHaveBeenCalledTimes(2);

    put.mockResolvedValueOnce(makeApplication({ match: makeMatch() }));
    fireEvent.click(dialog.getByRole('button', { name: 'It Still Fits' }));
    await waitFor(() => expect(screen.queryByText(/out of date/)).not.toBeInTheDocument());
    expect(put).toHaveBeenLastCalledWith('a-1', {
      brief: posting.brief,
      brief_basis: 'the text',
      replaces: 'the form',
      texts: [],
    });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    const heading = screen.getByRole('heading', { level: 4, name: 'Job posting' });
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it('is up to date once it is corrected by hand', async () => {
    const api = await show();
    const corrected = makeApplication({ match: makeMatch({ outdated: 'changed' }) });
    const sent = await edit(api, corrected, { 'What you would do': 'Sell engines' });
    expect(sent).toEqual(makeBrief({ responsibilities: ['Sell engines'] }));
    expect(screen.queryByText(OUTDATED_FORM)).not.toBeInTheDocument();
    // The match says in the usual way that something it was worked out from has changed.
    expect(part('Match').getByText(/changed after that/)).toBeInTheDocument();
    // A dialog gives the focus back right after it is gone.
    await waitFor(() => expect(button('Edit Job Posting')).toHaveFocus());
    await waitFor(() => expect(announced()).toHaveTextContent('Saved. Sent, awaiting an answer.'));
    expect(announced()).not.toHaveTextContent('out of date');
  });

  it('says so before a match was checked, too', async () => {
    await show({ ...OUTDATED, match: null });
    expect(part('Match').getByText(/which is out of date, because/)).toBeInTheDocument();
  });
});

const RENEWED = makeApplication({
  posting: { ...POSTING, brief: makeBrief({ responsibilities: ['Sell engines'] }) },
  match: makeMatch({ outdated: 'changed' }),
});

/** Presses the button and says yes. */
function renew() {
  button(AGAIN).focus();
  press(AGAIN);
  press('Write It Again');
}

/** A model that answers when it is told to, and an answer that fails when it is stopped. */
function holdDraft(api: StudioApiClient) {
  let answer: (draft: EnglishDraft) => void = () => undefined;
  const ask = vi.spyOn(api, 'draftApplicationEnglish').mockImplementation(
    (_id, _request, signal) =>
      new Promise((resolve, reject) => {
        answer = resolve;
        signal?.addEventListener('abort', () => reject(new DOMException('Stop', 'AbortError')));
      }),
  );
  return { ask, answer: (draft: EnglishDraft) => answer(draft) };
}

describe('writing a standard form again', () => {
  it('asks first, and says that corrections made by hand are replaced', async () => {
    const api = await show();
    const { ask, answer } = holdDraft(api);
    const store = vi.spyOn(api, 'putApplicationInEnglish').mockResolvedValue(RENEWED);
    press(AGAIN);
    expect(screen.getByRole('alertdialog')).toHaveAccessibleDescription(
      /replaces the old one, together with every correction you made to it by hand/,
    );
    expect(await accessibilityProblems()).toEqual([]);
    press('Cancel');
    expect(ask).not.toHaveBeenCalled();

    renew();
    expect(await screen.findByText('Writing the standard form again...')).toBeInTheDocument();
    expect(ask).toHaveBeenCalledExactlyOnceWith(
      'a-1',
      { provider: 'gemini', gemini_tier: 'free', renews_form: true },
      expect.any(AbortSignal),
    );
    // The button keeps the focus and does nothing, and what would get in the way waits.
    expect(button(AGAIN)).toHaveFocus();
    press(AGAIN);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(button('Check Again')).toHaveAttribute('aria-disabled', 'true');
    expect(button('Check Again')).toHaveAttribute(
      'title',
      'Available when the standard form is written',
    );
    expect(button('Edit Job Posting')).toBeDisabled();
    expect(await accessibilityProblems()).toEqual([]);

    const draft = makeEnglishDraft({
      replaces: 'b'.repeat(64),
      left_out: ['The posting does not say “9 days”, so it was left out.'],
    });
    answer(draft);
    await waitFor(() => expect(screen.queryByText(OUTDATED_FORM)).not.toBeInTheDocument());
    const { brief, brief_basis, replaces, texts } = draft;
    expect(store).toHaveBeenCalledExactlyOnceWith('a-1', { brief, brief_basis, replaces, texts });
    expect(part('Job posting').getByText('Sell engines')).toBeInTheDocument();
    expect(part('Job posting').getByText(/9 days/)).toBeInTheDocument();
    expect(part('Match').getByText(/changed after that/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 4, name: 'Job posting' })).toHaveFocus(),
    );
    await waitFor(() =>
      expect(announced()).toHaveTextContent(
        'The standard form of Simulation Engineer was written again.',
      ),
    );
  });

  it('can be stopped, and the old one stays', async () => {
    const api = await show();
    holdDraft(api);
    const store = vi.spyOn(api, 'putApplicationInEnglish');
    renew();
    button('Stop').focus();
    press('Stop');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stop' })).toBeNull());
    expect(store).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(part('Job posting').getByText('A job on engines.')).toBeInTheDocument();
    expect(part('Job posting').getByText(/^This standard form is out of date/)).toBeInTheDocument();
    const heading = screen.getByRole('heading', { level: 4, name: 'Job posting' });
    await waitFor(() => expect(heading).toHaveFocus());
    await waitFor(() => expect(announced()).toHaveTextContent('The standard form is as it was.'));
  });

  it('stays as it was without a connection, and can be repeated', async () => {
    const api = await show();
    const ask = vi
      .spyOn(api, 'draftApplicationEnglish')
      .mockRejectedValueOnce(new Error('No connection.'))
      .mockResolvedValueOnce(makeEnglishDraft());
    vi.spyOn(api, 'putApplicationInEnglish').mockResolvedValue(RENEWED);
    renew();
    expect(await part('Job posting').findByRole('alert')).toHaveTextContent('No connection.');
    expect(part('Job posting').getByText('A job on engines.')).toBeInTheDocument();
    renew();
    expect(await part('Job posting').findByText('Sell engines')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('shows what was changed meanwhile instead of replacing it', async () => {
    const api = await show();
    vi.spyOn(api, 'draftApplicationEnglish').mockResolvedValue(makeEnglishDraft());
    const reason = 'The job posting was changed meanwhile, so its form was not replaced.';
    vi.spyOn(api, 'putApplicationInEnglish').mockRejectedValue(new ApiError(reason, 409));
    vi.mocked(api.fetchApplications)
      .mockRejectedValueOnce(new Error('No connection.'))
      .mockResolvedValueOnce([RENEWED]);
    renew();
    expect(await part('Job posting').findByRole('alert')).toHaveTextContent(reason);
    expect(part('Job posting').getByText('A job on engines.')).toBeInTheDocument();
    renew();
    expect(await part('Job posting').findByText('Sell engines')).toBeInTheDocument();
    expect(part('Job posting').getByRole('alert')).toHaveTextContent(reason);
  });

  it('waits for the match and for the other texts, which wait for it, too', async () => {
    const api = await show({ ...OUTDATED, needs_english: true });
    vi.spyOn(api, 'checkApplicationMatch').mockReturnValue(new Promise(() => undefined));
    const { ask, answer } = holdDraft(api);
    vi.spyOn(api, 'putApplicationInEnglish').mockResolvedValue(OUTDATED);
    press('Put in English with AI');
    expect(button(AGAIN)).toHaveAttribute('title', 'Available when its texts are in English');
    press(AGAIN);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    answer(makeEnglishDraft());
    await waitFor(() => expect(button(AGAIN)).toHaveAttribute('aria-disabled', 'false'));
    expect(ask).toHaveBeenCalledOnce();

    press('Check Again');
    expect(button(AGAIN)).toHaveAttribute('title', 'Available when the match is checked');
    press(AGAIN);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('is not started twice', async () => {
    const api = await show({ ...OUTDATED, needs_english: true });
    const { ask } = holdDraft(api);
    renew();
    expect(button('Put in English with AI')).toBeDisabled();
    expect(button('Put in English with AI')).toHaveAttribute(
      'title',
      'Available when the standard form is written',
    );
    expect(screen.queryByText('Putting the texts in English...')).not.toBeInTheDocument();
    expect(ask).toHaveBeenCalledOnce();
  });
});
