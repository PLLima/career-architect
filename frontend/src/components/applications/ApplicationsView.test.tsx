import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Application } from '../../api/applicationTypes';
import { makeApplication, makeDocument } from '../../test/applications';
import { accessibilityProblems } from '../../test/axe';
import { createMockApi } from '../../test/mockStudioApi';
import { chooseOption, selectedValue } from '../../test/selectMenu';
import { loadStoredObject } from '../../utils/storedRecord';
import { ApplicationsView } from './ApplicationsView';
import { APPLICATION_DRAFT_KEY } from './applicationMeta';

const SECOND = makeApplication({
  id: 'a-2',
  posting: {
    ...makeApplication().posting,
    company: 'Beta',
    title: 'Data Engineer',
    country: 'Brazil',
    description: '',
    source: 'event',
    event_name: 'Forum',
    external_id: '',
    status: 'unknown',
  },
  status: { stage: 'preparation', state: 'to_do', date: '', note: '' },
  history: [{ stage: 'preparation', state: 'to_do', date: '', note: '' }],
  applied_at: '',
  channel: null,
  sent_documents: [],
  cover_letter_id: 'c-9',
  company_research: '',
  answered_questions: [],
  notes: '',
  updated_at: '2026-11-01T10:00:00+00:00',
});

async function renderView(applications: Application[] = [makeApplication(), SECOND], props = {}) {
  const api = createMockApi();
  vi.spyOn(api, 'fetchApplications').mockResolvedValue(applications);
  vi.spyOn(api, 'fetchArchivedDocuments').mockResolvedValue({
    resumes: [makeDocument(), makeDocument({ id: 'r-2', target_role: 'Other', generated_at: '' })],
    cover_letters: [makeDocument({ id: 'c-1', collection: 'coverLetters' })],
  });
  const handlers = { onWriteDocument: vi.fn(), onOpenStudio: vi.fn(), onCountChange: vi.fn() };
  const user = userEvent.setup();
  const view = render(
    <ApplicationsView api={api} isStudioBusy={false} {...handlers} {...props} />,
  );
  await waitFor(() => expect(screen.queryByText(/^Loading/)).not.toBeInTheDocument());
  return { api, user, ...handlers, ...view };
}

const card = (name = 'Simulation Engineer') => within(screen.getByRole('article', { name }));
const dialog = () => within(screen.getByRole('dialog'));
const press = (scope: ReturnType<typeof within>, name: string | RegExp) =>
  fireEvent.click(scope.getByRole('button', { name }));

describe('ApplicationsView', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 24, 12) });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows where every application stands and what belongs to it', async () => {
    const { api, onCountChange } = await renderView();
    expect(onCountChange).toHaveBeenCalledWith(2);
    expect(
      screen.getByText(
        '2 applications • 1 waiting for you • 1 waiting for an answer • 0 closed',
      ),
    ).toBeInTheDocument();
    expect(card().getByText('Sent, awaiting an answer')).toBeInTheDocument();
    expect(card().getByText('Acme • France • Applied 2026-12-01')).toBeInTheDocument();
    expect(card().getByText('Sent')).toBeInTheDocument();
    expect(card().getByRole('link', { name: 'Open Resume: Simulation Engineer' })).toHaveAttribute(
      'href',
      api.getArchivedDocumentOpenUrl('resumes', 'r-1'),
    );
    expect(card('Data Engineer').getByText('Cover Letter deleted')).toBeInTheDocument();
    expect(card('Data Engineer').queryByText('Not sent')).not.toBeInTheDocument();

    press(card(), 'Details');
    for (const text of [
      'With an online form',
      "The company's website",
      'REQ-1234',
      'Still open',
      'Acme builds engines.',
      'Why Acme?',
      'Its engines.',
      'Met Grace at the forum.',
      'Build engines.',
    ]) {
      expect(card().getByText(text)).toBeInTheDocument();
    }
    press(card('Data Engineer'), 'Details');
    expect(card('Data Engineer').getByText(/^Its text was not kept/)).toBeInTheDocument();
    expect(card().queryByText('REQ-1234')).not.toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('finds, filters and sorts them', async () => {
    const { user } = await renderView();
    const titles = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(titles()).toEqual(['Simulation Engineer', 'Data Engineer']);
    chooseOption(screen.getByRole('combobox', { name: 'Situation' }), 'Your turn');
    expect(titles()).toEqual(['Data Engineer']);
    chooseOption(screen.getByRole('combobox', { name: 'Situation' }), 'All situations');
    for (const [filter, option, title] of [
      ['Stage reached', 'Documents', 'Simulation Engineer'],
      ['Company', 'Beta', 'Data Engineer'],
      ['Country', 'France', 'Simulation Engineer'],
      ['Found through', 'An event', 'Data Engineer'],
    ]) {
      const menu = screen.getByRole('combobox', { name: filter });
      chooseOption(menu, option);
      expect(titles(), filter).toEqual([title]);
      chooseOption(screen.getByRole('combobox', { name: filter }), /^All /);
    }
    for (const sort of ['Day you applied', 'Job title', 'Company', 'Stage reached', 'Last change']) {
      chooseOption(screen.getByRole('combobox', { name: /^Sort/ }), sort);
      expect(titles()[0], sort).toBe(
        sort === 'Job title' ? 'Data Engineer' : 'Simulation Engineer',
      );
    }
    await user.type(screen.getByRole('searchbox'), 'forum beta');
    expect(titles()).toEqual(['Data Engineer']);
    await user.type(screen.getByRole('searchbox'), ' nothing');
    expect(screen.getByText('No applications match your search and filters.')).toBeInTheDocument();
  });

  it('pages a long list', async () => {
    const many = Array.from({ length: 30 }, (_, index) =>
      makeApplication({
        id: `a-${index}`,
        posting: { ...makeApplication().posting, title: `Position ${index}` },
      }),
    );
    await renderView(many);
    const shown = screen.getAllByRole('article').length;
    expect(shown).toBeLessThan(30);
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    expect(screen.getByRole('heading', { name: `Position ${shown}` })).toBeInTheDocument();
  });

  it('takes the next step in the words of what happened', async () => {
    const { api, user } = await renderView();
    const invited = makeApplication({
      status: { stage: 'interview', state: 'to_do', date: '2026-12-20', note: '' },
    });
    const add = vi.spyOn(api, 'addApplicationStatus').mockResolvedValue(invited);
    const button = card().getByRole('button', { name: 'Update Status' });
    await user.click(button);
    expect(dialog().getByText(/Now: Sent, awaiting an answer\.$/)).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);

    // Nothing is chosen for the person.
    press(dialog(), 'Save Status');
    expect(dialog().getByRole('alert')).toHaveTextContent('Choose what happened.');
    expect(dialog().getAllByRole('radio')[0]).toHaveFocus();
    expect(add).not.toHaveBeenCalled();

    await user.click(dialog().getByRole('radio', { name: /^I was invited to an interview/ }));
    expect(dialog().queryByText('What did you send?')).not.toBeInTheDocument();
    const day = dialog().getByRole('textbox', { name: 'Day (optional)' });
    expect(day).toHaveValue('2026-12-24');
    fireEvent.change(day, { target: { value: '2026-12-25' } });
    press(dialog(), 'Save Status');
    expect(day).toHaveAccessibleDescription('Enter a day that is not in the future.');
    fireEvent.change(day, { target: { value: '2026-12-20' } });
    await user.type(dialog().getByRole('textbox', { name: 'Note (optional)' }), 'By phone');
    press(dialog(), 'Save Status');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(add).toHaveBeenCalledExactlyOnceWith('a-1', {
      stage: 'interview',
      state: 'to_do',
      date: '2026-12-20',
      note: 'By phone',
    });
    expect(card().getByText('Interview to do')).toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('asks what was sent, and how, when somebody applies', async () => {
    const { api, user } = await renderView([
      { ...SECOND, cover_letter: makeDocument({ id: 'c-9', collection: 'coverLetters' }) },
    ]);
    const add = vi
      .spyOn(api, 'addApplicationStatus')
      .mockRejectedValueOnce(new Error('The database is busy.'))
      .mockResolvedValue(makeApplication({ id: 'a-2' }));
    press(card('Data Engineer'), 'Update Status');
    await user.click(dialog().getByRole('radio', { name: /^I decided not to apply/ }));
    expect(dialog().queryByRole('checkbox')).not.toBeInTheDocument();
    await user.click(dialog().getByRole('radio', { name: /^I applied/ }));
    expect(dialog().getByRole('checkbox', { name: 'Resume' })).toBeChecked();
    await user.click(dialog().getByRole('checkbox', { name: 'Cover Letter' }));
    chooseOption(
      dialog().getByRole('combobox', { name: 'How did you apply?' }),
      'By email or message',
    );
    press(dialog(), 'Save Status');
    // What was entered stays when saving fails.
    expect(await dialog().findByRole('alert')).toHaveTextContent('The database is busy.');
    press(dialog(), 'Save Status');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(add).toHaveBeenLastCalledWith('a-2', {
      stage: 'documents',
      state: 'waiting',
      date: '2026-12-24',
      note: '',
      channel: 'email',
      sent_documents: ['resume'],
    });
  });

  it('offers every other status too, and asks before dropping a choice', async () => {
    const { api, user } = await renderView();
    const add = vi.spyOn(api, 'addApplicationStatus').mockResolvedValue(makeApplication());
    press(card(), 'Update Status');
    await user.click(dialog().getByRole('radio', { name: 'Something else' }));
    press(dialog(), 'Save Status');
    expect(dialog().getByRole('alert')).toHaveTextContent('Choose a status.');
    const menu = dialog().getByRole('combobox', { name: 'New status' });
    fireEvent.click(menu);
    expect(screen.queryByRole('option', { name: 'Sent, awaiting an answer' })).toBeNull();
    chooseOption(menu, 'Offer declined');

    fireEvent.keyDown(menu, { key: 'Escape' });
    press(within(screen.getByRole('alertdialog')), 'Cancel');
    expect(add).not.toHaveBeenCalled();
    press(dialog(), 'Save Status');
    await waitFor(() => expect(add).toHaveBeenCalledOnce());
    expect(add.mock.calls[0][1]).toMatchObject({ stage: 'offer', state: 'declined' });
  });

  it('takes the last step back, and deletes only when it is confirmed', async () => {
    const { api, onCountChange } = await renderView(undefined, { initialId: 'a-1' });
    const undone = makeApplication({ status: SECOND.status, history: SECOND.history });
    const undo = vi.spyOn(api, 'undoApplicationStatus').mockResolvedValue(undone);
    const remove = vi
      .spyOn(api, 'deleteApplication')
      .mockRejectedValueOnce(new Error('No connection.'))
      .mockResolvedValue();
    press(card(), 'Undo Last Step');
    const ask = () => within(screen.getByRole('alertdialog'));
    expect(ask().getByText(/The application is at “\s*Not applied yet” again/)).toBeInTheDocument();
    press(ask(), 'Undo Step');
    await waitFor(() => expect(undo).toHaveBeenCalledExactlyOnceWith('a-1'));
    expect(await card().findAllByText('Not applied yet')).toHaveLength(2);
    // There is no step left to undo.
    expect(card().queryByRole('button', { name: 'Undo Last Step' })).not.toBeInTheDocument();

    press(card(), 'Delete');
    press(ask(), 'Cancel');
    expect(remove).not.toHaveBeenCalled();
    press(card(), 'Delete');
    expect(ask().getByText(/documents stay in Saved Documents/)).toBeInTheDocument();
    press(ask(), 'Delete Application');
    expect(await ask().findByText('No connection.')).toBeInTheDocument();
    press(ask(), 'Delete Application');
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(1));
    expect(onCountChange).toHaveBeenLastCalledWith(1);
  });

  it('corrects the job posting, and says what is missing', async () => {
    const { api, user } = await renderView(undefined, { initialId: 'a-1' });
    const update = vi.spyOn(api, 'updateApplicationPosting').mockResolvedValue(makeApplication());
    press(card(), 'Edit Job Posting');
    const field = (name: string) => dialog().getByRole('textbox', { name });
    expect(await accessibilityProblems()).toEqual([]);
    expect(dialog().queryByRole('textbox', { name: 'Event (optional)' })).toBeNull();
    fireEvent.change(field('Job title'), { target: { value: ' ' } });
    press(dialog(), 'Save Job Posting');
    expect(field('Job title')).toHaveAccessibleDescription('Enter the job title.');
    expect(update).not.toHaveBeenCalled();

    fireEvent.change(field('Job title'), { target: { value: 'Engineer' } });
    fireEvent.change(field('Company'), { target: { value: 'Acme SA' } });
    fireEvent.change(field("Employer's reference (optional)"), { target: { value: '' } });
    fireEvent.change(field('Description (optional)'), { target: { value: 'More.' } });
    chooseOption(dialog().getByRole('button', { name: 'Country: France' }), 'Germany');
    chooseOption(dialog().getByRole('combobox', { name: 'Found through' }), 'An event');
    chooseOption(dialog().getByRole('combobox', { name: 'The posting is' }), /^Closed/);
    await user.type(field('Event (optional)'), 'Forum');
    press(dialog(), 'Save Job Posting');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(update).toHaveBeenCalledExactlyOnceWith('a-1', {
      company: 'Acme SA',
      title: 'Engineer',
      country: 'Germany',
      description: 'More.',
      source: 'event',
      event_name: 'Forum',
      external_id: '',
      status: 'closed',
    });
  });

  it('edits what was sent, asked and noted', async () => {
    const { api, user } = await renderView(undefined, { initialId: 'a-1' });
    const update = vi.spyOn(api, 'updateApplication').mockResolvedValue(makeApplication());
    press(card(), 'Edit Application');
    const group = (name: string) => within(dialog().getByRole('group', { name }));
    const letters = dialog().getByRole('button', { name: /^Cover Letter: / });
    await waitFor(() => {
      chooseOption(letters, /^Simulation Engineer/);
      expect(selectedValue(letters)).toBe('c-1');
    });
    expect(await accessibilityProblems()).toEqual([]);
    await user.click(dialog().getByRole('checkbox', { name: 'Cover Letter' }));
    chooseOption(dialog().getByRole('combobox', { name: 'How did you apply?' }), 'In person');
    fireEvent.change(dialog().getByRole('textbox', { name: 'Day you applied (optional)' }), {
      target: { value: '2026-12-02' },
    });
    press(dialog(), 'Add Question');
    press(dialog(), 'Save Application');
    expect(group('Question 2').getByRole('textbox', { name: 'Question' })).toHaveFocus();
    expect(group('Question 2').getByText('Enter the answer.')).toBeInTheDocument();
    fireEvent.change(group('Question 2').getByRole('textbox', { name: 'Question' }), {
      target: { value: 'When can you start?' },
    });
    fireEvent.change(group('Question 2').getByRole('textbox', { name: 'Answer' }), {
      target: { value: 'In March.' },
    });
    chooseOption(group('Question 2').getByRole('combobox', { name: 'Asked' }), /^In an email/);
    press(dialog(), 'Remove question 1');
    const text = (name: string, value: string) =>
      fireEvent.change(dialog().getByRole('textbox', { name }), { target: { value } });
    text('About the company (optional)', 'x'.repeat(5001));
    text('Notes (optional)', 'Call Grace.');
    press(dialog(), 'Save Application');
    expect(dialog().getByText('Use at most 5000 characters.')).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
    text('About the company (optional)', 'Engines.');
    press(dialog(), 'Save Application');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(update).toHaveBeenCalledExactlyOnceWith('a-1', {
      resume_id: 'r-1',
      cover_letter_id: 'c-1',
      sent_documents: ['resume', 'cover_letter'],
      channel: 'in_person',
      applied_at: '2026-12-02',
      company_research: 'Engines.',
      answered_questions: [
        { question: 'When can you start?', answer: 'In March.', origin: 'message' },
      ],
      notes: 'Call Grace.',
    });
  });

  it('does not count a document as sent once it is taken away', async () => {
    const { api } = await renderView(undefined, { initialId: 'a-1' });
    vi.spyOn(api, 'fetchArchivedDocuments').mockRejectedValue(new Error('No connection.'));
    const update = vi.spyOn(api, 'updateApplication').mockResolvedValue(makeApplication());
    press(card(), 'Edit Application');
    chooseOption(dialog().getByRole('button', { name: /^Resume: / }), 'None');
    expect(dialog().queryByText('What did you send?')).not.toBeInTheDocument();
    press(dialog(), 'Save Application');
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        'a-1',
        expect.objectContaining({ resume_id: null, sent_documents: [] }),
      ),
    );
  });

  it('has nothing to say about sending before somebody applied, and keeps a deleted letter', async () => {
    await renderView(undefined, { initialId: 'a-2' });
    press(card('Data Engineer'), 'Edit Application');
    expect(dialog().queryByRole('checkbox')).not.toBeInTheDocument();
    expect(dialog().queryByText('How did you apply?')).not.toBeInTheDocument();
    expect(
      dialog().getByRole('button', { name: 'Cover Letter: A deleted document' }),
    ).toBeInTheDocument();
  });

  it('brings a form back that was not saved when the app ended', async () => {
    const first = await renderView(undefined, { initialId: 'a-1' });
    press(card(), 'Edit Application');
    fireEvent.change(dialog().getByRole('textbox', { name: 'Notes (optional)' }), {
      target: { value: 'Call Grace.' },
    });
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    first.unmount();

    const { api } = await renderView();
    expect(dialog().getByRole('status')).toHaveTextContent('Your changes from last time are back.');
    expect(dialog().getByRole('textbox', { name: 'Notes (optional)' })).toHaveValue('Call Grace.');
    vi.spyOn(api, 'updateApplication').mockResolvedValue(makeApplication());
    press(dialog(), 'Save Application');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(loadStoredObject(APPLICATION_DRAFT_KEY)).toEqual({});
  });

  it.each([
    { kind: 'details', id: 'a-1', draft: { notes: 3 } },
    { kind: 'details', id: 'a-1', draft: 'x' },
    { kind: 'unknown', id: 'a-1', draft: {} },
    { kind: 'details', id: 'gone', draft: {} },
  ])('ignores a kept form that cannot be read: %j', async (kept) => {
    window.localStorage.setItem(APPLICATION_DRAFT_KEY, JSON.stringify(kept));
    await renderView();
    expect(screen.queryByText(/^Your changes from last time/)).not.toBeInTheDocument();
  });

  it('asks before Escape drops what was typed', async () => {
    const { user } = await renderView(undefined, { initialId: 'a-1' });
    press(card(), 'Edit Job Posting');
    await user.type(dialog().getByRole('textbox', { name: 'Company' }), ' SA');
    await user.keyboard('{Escape}');
    const ask = within(screen.getByRole('alertdialog', { name: 'Discard your changes?' }));
    press(ask, 'Cancel');
    expect(dialog().getByRole('textbox', { name: 'Company' })).toHaveValue('Acme SA');
    await user.keyboard('{Escape}');
    press(within(screen.getByRole('alertdialog')), 'Discard');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(loadStoredObject(APPLICATION_DRAFT_KEY)).toEqual({});
  });

  it('writes the missing document of an open application, unless the Studio is busy', async () => {
    const closed = makeApplication({
      id: 'a-3',
      posting: { ...makeApplication().posting, title: 'Analyst' },
      status: { stage: 'documents', state: 'rejected', date: '', note: '' },
    });
    const { onWriteDocument, unmount } = await renderView([makeApplication(), closed], {
      initialId: 'a-1',
    });
    press(card(), 'Write a Cover Letter');
    expect(onWriteDocument).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'a-1' }),
      'cover_letter',
    );
    press(card('Analyst'), 'Details');
    expect(card('Analyst').queryByRole('button', { name: /^Write a / })).not.toBeInTheDocument();
    unmount();
    await renderView([makeApplication()], { initialId: 'a-1', isStudioBusy: true });
    expect(card().getByRole('button', { name: 'Write a Cover Letter' })).toBeDisabled();
  });

  it('leads to the Studio while there are none, and loads again after a failure', async () => {
    const { api, onOpenStudio, unmount } = await renderView([]);
    fireEvent.click(screen.getByRole('button', { name: 'Open Document Studio' }));
    expect(onOpenStudio).toHaveBeenCalledOnce();
    unmount();
    vi.spyOn(api, 'fetchApplications')
      .mockRejectedValueOnce(new Error('The service does not answer.'))
      .mockResolvedValue([makeApplication()]);
    render(
      <ApplicationsView
        api={api}
        isStudioBusy={false}
        onWriteDocument={vi.fn()}
        onOpenStudio={vi.fn()}
        onCountChange={vi.fn()}
      />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('The service does not answer.');
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await screen.findByRole('article')).toBeInTheDocument();
  });
});
