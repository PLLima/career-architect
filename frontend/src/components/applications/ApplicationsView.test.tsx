import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Application } from '../../api/applicationTypes';
import { makeApplication, makeBrief, makeDocument, makeStep } from '../../test/applications';
import { accessibilityProblems } from '../../test/axe';
import { ApiError } from '../../api/client';
import { createMockApi } from '../../test/mockStudioApi';
import { chooseOption, selectedValue } from '../../test/selectMenu';
import { STAGE_ORDERS } from '../../utils/stageTrack';
import { loadStoredObject } from '../../utils/storedRecord';
import { NO_BRIEF } from './applicationMeta';
import { ApplicationsView } from './ApplicationsView';
import { APPLICATION_DRAFT_KEY } from '../../utils/workKeys';

const ENGLISH = {
  englishRuns: {},
  englishResult: null,
  onPutInEnglish: vi.fn(),
  onRenewForm: vi.fn(),
  onStopRenewal: vi.fn(),
  matchRuns: {},
  matchResult: null,
  onCheckMatch: vi.fn(),
  onStopMatch: vi.fn(),
};

const SECOND = makeApplication({
  id: 'a-2',
  posting: {
    ...makeApplication().posting,
    company: 'Beta',
    title: 'Data Engineer',
    country: 'Brazil',
    description: '',
    external_id: '',
    status: 'unknown',
    brief: NO_BRIEF,
  },
  source: 'event',
  event_name: 'Forum',
  history: [makeStep('preparation/to_do')],
  channel: null,
  sent_documents: [],
  cover_letter_id: 'c-9',
  company_research: '',
  answered_questions: [],
  notes: '',
  created_at: '2026-11-01T10:00:00+00:00',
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
    <ApplicationsView api={api} isStudioBusy={false} {...handlers} {...ENGLISH} {...props} />,
  );
  await waitFor(() => expect(screen.queryByText(/^Loading/)).not.toBeInTheDocument());
  return { api, user, ...handlers, ...view };
}

const card = (name = 'Simulation Engineer') => within(screen.getByRole('article', { name }));
const dialog = () => within(screen.getByRole('dialog'));
const press = (scope: ReturnType<typeof within>, name: string | RegExp) =>
  fireEvent.click(scope.getByRole('button', { name }));

const MANY = Array.from({ length: 30 }, (_, index) =>
  makeApplication({
    id: `m-${index}`,
    posting: { ...makeApplication().posting, title: `Position ${index}` },
  }),
);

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
    const situations = within(
      screen.getByRole('group', { name: 'Show applications by situation' }),
    ).getAllByRole('button');
    expect(situations.map((tile) => tile.textContent)).toEqual([
      '2All applications',
      '1Your turn',
      '1Waiting for an answer',
      '0Closed',
    ]);
    expect(card().getByText('Sent, awaiting an answer')).toBeInTheDocument();
    for (const fact of ['Acme', 'France', 'Applied 2026-12-01']) {
      expect(card().getByText(fact)).toBeInTheDocument();
    }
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
      'What you would do',
      'A master’s degree',
      'MATLAB',
    ]) {
      expect(card().getByText(text)).toBeInTheDocument();
    }
    const stages = within(card().getByRole('list', { name: 'Stages' })).getAllByRole('listitem');
    expect(stages.map((stage) => stage.textContent)).toEqual([
      'Preparation (passed)',
      'Documents',
      'Test',
      'Interview',
      'Offer',
    ]);
    expect(stages[1]).toHaveAttribute('aria-current', 'step');
    expect(card().queryByText('Build engines.')).not.toBeInTheDocument();
    press(card(), 'Original text: Job posting');
    expect(card().getByRole('region', { name: 'Original text: Job posting' })).toHaveTextContent(
      'Build engines.',
    );
    expect(await accessibilityProblems()).toEqual([]);
    press(card('Data Engineer'), 'Details');
    expect(card('Data Engineer').getByText(/^Its text was not kept/)).toBeInTheDocument();
    expect(card().queryByText('REQ-1234')).not.toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('shows the stages in the order they happened, and an offer that is not final', async () => {
    const checked = makeApplication({
      history: [
        makeStep('interview/waiting', '2026-11-20'),
        makeStep('offer/accepted', '2026-11-25'),
        makeStep('preparation/to_do', '2026-11-26'),
      ],
    });
    await renderView([checked], { initialId: 'a-1' });
    // The documents were not the first step, and are named for that everywhere.
    expect(card().getAllByText('Documents to prepare')).toHaveLength(2);
    const stages = within(card().getByRole('list', { name: 'Stages' })).getAllByRole('listitem');
    expect(stages.map((stage) => stage.textContent)).toEqual([
      'Interview (passed)',
      'Preparation',
      'Documents',
      'Offer (received, not final)not final',
    ]);
    expect(stages[1]).toHaveAttribute('aria-current', 'step');
    expect(within(stages[3]).getByText('not final')).toHaveAttribute('aria-hidden', 'true');
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('shows what was known about an event instead of a job posting', async () => {
    const { posting } = SECOND;
    const handout = (description: string) =>
      makeApplication({ posting: { ...posting, status: 'none', description }, needs_english: true });
    const { unmount } = await renderView([handout('Hall 7, booth 12')], { initialId: 'a-1' });
    const details = card('Data Engineer');
    expect(details.getByText('Hall 7, booth 12')).toBeInTheDocument();
    expect(details.getByText('There was no posting')).toBeInTheDocument();
    expect(details.getByText('Some of its texts are not in English yet.')).toBeInTheDocument();
    expect(details.queryByText(/^Its text was not kept/)).not.toBeInTheDocument();
    unmount();
    await renderView([handout('')], { initialId: 'a-1' });
    expect(card('Data Engineer').queryByRole('heading', { name: 'Context' })).toBeNull();
  });

  it('finds, filters and sorts them', async () => {
    const { user } = await renderView();
    const titles = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    // What waits for the person comes first.
    expect(titles()).toEqual(['Data Engineer', 'Simulation Engineer']);
    const tile = screen.getByRole('button', { name: /Waiting for an answer$/ });
    await user.click(tile);
    expect(tile).toHaveAttribute('aria-pressed', 'true');
    expect(titles()).toEqual(['Simulation Engineer']);
    await user.click(tile);
    expect(titles()).toHaveLength(2);
    expect(screen.queryByRole('combobox', { name: 'Situation' })).not.toBeInTheDocument();
    for (const [filter, option, title] of [
      ['Status', 'Not applied yet', 'Data Engineer'],
      ['Stage reached', 'Documents', 'Simulation Engineer'],
      ['Job posting', 'Unknown', 'Data Engineer'],
      ['Company', 'Beta', 'Data Engineer'],
      ['Country', 'France', 'Simulation Engineer'],
      ['Found through', 'An event', 'Data Engineer'],
    ]) {
      const menu = screen.getByRole('combobox', { name: filter });
      chooseOption(menu, option);
      expect(titles(), filter).toEqual([title]);
      chooseOption(screen.getByRole('combobox', { name: filter }), /^All /);
    }
    for (const sort of [
      'Day you applied',
      'Job title',
      'Company',
      'Stage reached',
      'Last change',
      'Day of the last step',
      'Day added',
    ]) {
      chooseOption(screen.getByRole('combobox', { name: /^Sort/ }), sort);
      expect(titles()[0], sort).toBe(
        sort === 'Job title' ? 'Data Engineer' : 'Simulation Engineer',
      );
    }
    chooseOption(screen.getByRole('combobox', { name: /^Sort/ }), 'Country');
    expect(titles()).toEqual(['Data Engineer', 'Simulation Engineer']);
    await user.type(screen.getByRole('searchbox'), 'forum beta');
    expect(titles()).toEqual(['Data Engineer']);
    await user.type(screen.getByRole('searchbox'), ' nothing');
    expect(screen.getByText('No applications match your search and filters.')).toBeInTheDocument();
  });

  it('pages a long list', async () => {
    await renderView(MANY);
    const shown = screen.getAllByRole('article').length;
    expect(shown).toBeLessThan(30);
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    expect(screen.getByRole('heading', { name: `Position ${shown}` })).toBeInTheDocument();
  });

  it('takes the next step in the words of what happened', async () => {
    const { api, user } = await renderView();
    const invited = makeApplication({
      history: [...makeApplication().history, makeStep('interview/to_do', '2026-12-20')],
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
    expect(card().getByText('Interview to attend')).toBeInTheDocument();
    await waitFor(() => expect(button).toHaveFocus());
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

  it('asks for the documents after an exam, and only then what was sent', async () => {
    const examined = makeApplication({ history: [makeStep('assessment/waiting', '2026-12-10')] });
    const prepared = makeApplication({
      history: [...examined.history, makeStep('preparation/to_do', '2026-12-24')],
    });
    const { api, user } = await renderView([examined]);
    vi.spyOn(api, 'addApplicationStatus').mockResolvedValue(prepared);
    press(card(), 'Update Status');
    const forward = within(dialog().getByRole('group', { name: 'It goes on' }));
    expect(forward.getByText('Test to take, such as an exam, a task or a trial day')).toBeVisible();
    const ends = within(dialog().getByRole('group', { name: 'It ends here' }));
    expect(ends.getByRole('radio', { name: /^I decided not to go on/ })).toBeInTheDocument();
    await user.click(forward.getByRole('radio', { name: 'They asked for my documents Documents to prepare' }));
    expect(dialog().queryByText('What did you send?')).not.toBeInTheDocument();
    press(dialog(), 'Save Status');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(card().getByText('Documents to prepare')).toBeInTheDocument();

    press(card(), 'Update Status');
    expect(dialog().getByText(/Now: Documents to prepare\.$/)).toBeInTheDocument();
    await user.click(dialog().getByRole('radio', { name: /^I sent my documents/ }));
    expect(dialog().getByText('What did you send?')).toBeInTheDocument();
  });

  it('changes the order of the stages', async () => {
    const { api } = await renderView(undefined, { initialId: 'a-1' });
    const names = () =>
      within(card().getByRole('list', { name: 'Stages' }))
        .getAllByRole('listitem')
        .map((stage) => stage.textContent);
    const order = [...STAGE_ORDERS.interview_test.stages];
    const update = vi
      .spyOn(api, 'updateStageOrder')
      .mockResolvedValue(makeApplication({ stage_order: order }));
    const button = card().getByRole('button', { name: 'Change the order' });
    button.focus();
    fireEvent.click(button);
    fireEvent.click(dialog().getByRole('radio', { name: 'Interview before the test' }));
    press(dialog(), 'Save Order');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(update).toHaveBeenCalledExactlyOnceWith('a-1', order);
    expect(names()).toEqual(['Preparation (passed)', 'Documents', 'Interview', 'Test', 'Offer']);
    await waitFor(() => expect(button).toHaveFocus());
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
    const undone = makeApplication({ history: SECOND.history });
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
    const { api } = await renderView(undefined, { initialId: 'a-1' });
    const update = vi.spyOn(api, 'updateApplicationPosting').mockResolvedValue(makeApplication());
    press(card(), 'Edit Job Posting');
    const field = (name: string) => dialog().getByRole('textbox', { name });
    expect(await accessibilityProblems()).toEqual([]);
    fireEvent.change(field('Job title'), { target: { value: ' ' } });
    press(dialog(), 'Save Job Posting');
    expect(field('Job title')).toHaveAccessibleDescription('Enter the job title.');
    expect(update).not.toHaveBeenCalled();

    fireEvent.change(field('Job title'), { target: { value: 'Engineer' } });
    fireEvent.change(field('Company'), { target: { value: 'Acme SA' } });
    fireEvent.change(field("Employer's reference (optional)"), { target: { value: '' } });
    fireEvent.change(field('Original text (optional)'), { target: { value: 'More.' } });
    chooseOption(dialog().getByRole('button', { name: 'Country: France' }), 'Germany');
    chooseOption(dialog().getByRole('combobox', { name: 'Job posting' }), /^Closed/);
    press(dialog(), 'Standard Form');
    expect(field('Tools and technologies')).toHaveValue('Python\nMATLAB');
    fireEvent.change(field('Nice to have'), { target: { value: `Rust\n${'x'.repeat(501)}` } });
    press(dialog(), 'Save Job Posting');
    expect(field('Nice to have')).toHaveAccessibleDescription(
      'Line 2: Use at most 500 characters.',
    );
    fireEvent.change(field('Nice to have'), { target: { value: 'x\n'.repeat(41) } });
    expect(field('Nice to have')).toHaveAccessibleDescription('Use at most 40 lines.');
    fireEvent.change(field('Nice to have'), { target: { value: ' Rust \n\nGo' } });
    press(dialog(), 'Save Job Posting');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(update).toHaveBeenCalledExactlyOnceWith('a-1', {
      company: 'Acme SA',
      title: 'Engineer',
      country: 'Germany',
      description: 'More.',
      external_id: '',
      status: 'closed',
      brief: makeBrief({ preferred: ['Rust', 'Go'] }),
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
    expect(dialog().queryByRole('textbox', { name: 'Event (optional)' })).toBeNull();
    chooseOption(dialog().getByRole('combobox', { name: 'Found through' }), 'An event');
    await user.type(dialog().getByRole('textbox', { name: 'Event (optional)' }), 'Forum');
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
      source: 'event',
      event_name: 'Forum',
      source_detail: '',
      history: [
        { stage: 'preparation', state: 'to_do', date: '2026-11-30', note: '' },
        { stage: 'documents', state: 'waiting', date: '2026-12-02', note: '' },
      ],
      company_research: 'Engines.',
      answered_questions: [
        {
          question: 'When can you start?',
          answer: 'In March.',
          origin: 'message',
          original_question: '',
          original_answer: '',
        },
      ],
      notes: 'Call Grace.',
    });
  });

  it('tells the documents of a list apart by their language', async () => {
    const { api } = await renderView(undefined, { initialId: 'a-1' });
    vi.spyOn(api, 'fetchArchivedDocuments').mockResolvedValue({
      resumes: ['en', 'fr', 'pt-br'].map((language) =>
        makeDocument({
          id: `m-${language}`,
          target_role: 'Master CV',
          target_company: 'none',
          target_language: language,
        }),
      ),
      cover_letters: [],
    });
    press(card(), 'Edit Application');
    const resumes = dialog().getByRole('button', { name: /^Resume: / });
    expect(resumes).toHaveTextContent('Simulation Engineer (English, Acme, 2026-12-01)');
    await waitFor(() => {
      chooseOption(resumes, /^Master CV.*French/);
      expect(selectedValue(resumes)).toBe('m-fr');
    });
    expect(resumes).toHaveTextContent('Master CV (French, 2026-12-01)');
  });

  it('says that the list of documents is not complete yet', async () => {
    const { api } = await renderView(undefined, { initialId: 'a-1' });
    let fail = () => {};
    const load = vi.spyOn(api, 'fetchArchivedDocuments').mockImplementation(
      () => new Promise((_resolve, reject) => (fail = () => reject(new Error('Offline')))),
    );
    const openList = () => press(dialog(), /^Resume: /);
    press(card(), 'Edit Application');
    openList();
    expect(screen.getByRole('option', { name: 'Loading the other documents...' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    fail();
    expect(
      await screen.findByRole('option', { name: 'The other documents could not be loaded' }),
    ).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Search documents' }), { key: 'Escape' });

    // The next form asks again.
    load.mockResolvedValue({
      resumes: [makeDocument({ id: 'm-1', target_role: 'Master CV' })],
      cover_letters: [],
    });
    press(dialog(), 'Cancel');
    press(card(), 'Edit Application');
    openList();
    expect(await screen.findByRole('option', { name: /^Master CV/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /other documents/ })).not.toBeInTheDocument();
  });

  it('corrects the history behind its own title', async () => {
    const { api, user } = await renderView(undefined, { initialId: 'a-1' });
    const update = vi.spyOn(api, 'updateApplication').mockResolvedValue(makeApplication());
    press(card(), 'Edit Application');
    const step = (number: number) => within(dialog().getByRole('group', { name: `Step ${number}` }));
    expect(dialog().queryByRole('group', { name: 'Step 1' })).not.toBeInTheDocument();
    press(dialog(), 'Status History');
    expect(step(2).getByText('(where it stands)')).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);

    // A new step has no status until one is chosen.
    press(dialog(), 'Add Step');
    press(dialog(), 'Save Application');
    expect(step(3).getByRole('alert')).toHaveTextContent('Choose a status.');
    expect(update).not.toHaveBeenCalled();
    chooseOption(step(3).getByRole('combobox', { name: 'Status' }), 'Rejected after the test');
    const day = step(3).getByRole('textbox', { name: 'Day (optional)' });
    fireEvent.change(day, { target: { value: '2026-11-29' } });
    press(dialog(), 'Save Application');
    expect(day).toHaveAccessibleDescription(
      'The step before is dated 2026-12-01. Enter that day or a later one.',
    );
    // It stays open while something in it is wrong.
    press(dialog(), 'Status History');
    expect(day).toBeInTheDocument();
    fireEvent.change(day, { target: { value: '2026-12-10' } });

    press(dialog(), 'Add Step');
    chooseOption(step(4).getByRole('combobox', { name: 'Status' }), 'Awaiting the test result');
    await user.type(step(4).getByRole('textbox', { name: 'Note (optional)' }), 'Online');
    press(dialog(), 'Move step 4 up');
    expect(step(3).getByRole('textbox', { name: 'Note (optional)' })).toHaveValue('Online');
    press(dialog(), 'Move step 1 down');
    press(dialog(), 'Remove step 2');
    expect(dialog().getByRole('button', { name: 'Add Step' })).toHaveFocus();
    expect(dialog().getByRole('button', { name: 'Move step 1 up' })).toBeDisabled();
    press(dialog(), 'Save Application');
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    expect(update.mock.calls[0][1].history).toEqual([
      { stage: 'documents', state: 'waiting', date: '2026-12-01', note: '' },
      { stage: 'assessment', state: 'waiting', date: '', note: 'Online' },
      { stage: 'assessment', state: 'rejected', date: '2026-12-10', note: '' },
    ]);
  });

  it('says that nothing was sent once the history ends before applying', async () => {
    const { api } = await renderView(undefined, { initialId: 'a-1' });
    const update = vi.spyOn(api, 'updateApplication').mockResolvedValue(makeApplication());
    press(card(), 'Edit Application');
    press(dialog(), 'Status History');
    press(dialog(), 'Remove step 2');
    expect(dialog().queryByText('What did you send?')).not.toBeInTheDocument();
    press(dialog(), 'Save Application');
    await waitFor(() =>
      expect(update).toHaveBeenCalledWith(
        'a-1',
        expect.objectContaining({ sent_documents: [], channel: null }),
      ),
    );
  });

  it('puts the texts in English on request, and says what was left out', async () => {
    const french = makeApplication({
      needs_english: true,
      posting: { ...makeApplication().posting, brief: NO_BRIEF },
    });
    const onPutInEnglish = vi.fn();
    const props = { initialId: 'a-1', onPutInEnglish };
    const { rerender, api } = await renderView([french], props);
    expect(card().getByText(/^The job posting is not in its standard/)).toBeInTheDocument();
    press(card(), 'Put in English with AI');
    expect(onPutInEnglish).toHaveBeenCalledExactlyOnceWith('a-1');

    const show = (more: object) =>
      rerender(
        <ApplicationsView
          api={api}
          isStudioBusy={false}
          onWriteDocument={vi.fn()}
          onOpenStudio={vi.fn()}
          onCountChange={vi.fn()}
          {...ENGLISH}
          {...props}
          {...more}
        />,
      );
    const run = { isRunning: false, isRenewal: false, leftOut: [], error: '' };
    show({ englishRuns: { 'a-1': { ...run, isRunning: true } } });
    expect(card().getByText('Putting the texts in English...')).toBeInTheDocument();
    expect(card().getByRole('button', { name: 'Edit Application' })).toBeDisabled();
    expect(card().getByRole('button', { name: 'Edit Job Posting' })).toBeDisabled();
    show({ englishRuns: { 'a-1': { ...run, error: 'Busy: Try again.' } } });
    expect(card().getByRole('alert')).toHaveTextContent('Busy: Try again.');

    const done = makeApplication({
      notes: 'Ask about the team.',
      notes_original: 'Demander pour l’équipe.',
      posting: { ...makeApplication().posting, description: 'Concevoir des moteurs.' },
    });
    show({
      englishRuns: { 'a-1': { ...run, leftOut: ['A line with another number.'] } },
      englishResult: done,
    });
    expect(card().getByText('A line with another number.')).toBeInTheDocument();
    expect(card().queryByRole('button', { name: 'Put in English with AI' })).toBeNull();
    expect(card().getByText('Ask about the team.')).toBeInTheDocument();
    press(card(), 'Original text: Notes');
    expect(card().getByText('Demander pour l’équipe.')).toBeInTheDocument();
    expect(await accessibilityProblems()).toEqual([]);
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

  it('brings back what happened, too, without an answer that no longer fits', async () => {
    const first = await renderView(undefined, { initialId: 'a-1' });
    press(card(), 'Update Status');
    fireEvent.click(dialog().getAllByRole('radio')[0]);
    fireEvent.change(dialog().getByRole('textbox', { name: 'Note (optional)' }), {
      target: { value: 'They called.' },
    });
    first.unmount();
    const second = await renderView();
    expect(dialog().getByRole('textbox', { name: 'Note (optional)' })).toHaveValue('They called.');
    expect(dialog().getAllByRole('radio')[0]).toBeChecked();
    second.unmount();

    const stored = loadStoredObject(APPLICATION_DRAFT_KEY);
    window.localStorage.setItem(
      APPLICATION_DRAFT_KEY,
      JSON.stringify({ ...stored, draft: { choice: 'offer:lost', note: 'They called.' } }),
    );
    await renderView();
    for (const radio of dialog().getAllByRole('radio')) {
      expect(radio).not.toBeChecked();
    }
    press(dialog(), 'Cancel');
    expect(loadStoredObject(APPLICATION_DRAFT_KEY)).toEqual({});
  });

  it('brings back a form of an earlier version without the fields it no longer has', async () => {
    window.localStorage.setItem(
      APPLICATION_DRAFT_KEY,
      JSON.stringify({
        kind: 'posting',
        id: 'a-1',
        draft: { company: 'Acme SA', source: 'event', event_name: 'Forum' },
      }),
    );
    await renderView();
    expect(dialog().getByRole('textbox', { name: 'Company' })).toHaveValue('Acme SA');
    expect(dialog().getByRole('status')).toHaveTextContent('Your changes from last time are back.');
    expect(loadStoredObject(APPLICATION_DRAFT_KEY).draft).toEqual({ company: 'Acme SA' });
  });

  it('says in your words how you found a position when nothing on the list fits', async () => {
    const user = userEvent.setup();
    const other = makeApplication({ source: 'other', source_detail: 'A poster in the library' });
    const { api } = await renderView([other, SECOND]);
    const update = vi.spyOn(api, 'updateApplication').mockResolvedValue(other);
    press(card(), 'Details');
    expect(card().getByText('A poster in the library')).toBeInTheDocument();
    press(card(), 'Edit Application');
    const field = () => dialog().queryByRole('textbox', { name: 'What it was (optional)' });
    expect(field()).toHaveValue('A poster in the library');
    chooseOption(dialog().getByRole('combobox', { name: 'Found through' }), 'A recruiter');
    expect(field()).toBeNull();
    chooseOption(dialog().getByRole('combobox', { name: 'Found through' }), 'Something else');
    await user.clear(field()!);
    await user.type(field()!, 'x'.repeat(201));
    press(dialog(), 'Save Application');
    expect(dialog().getByText('Use at most 200 characters.')).toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
    fireEvent.change(field()!, { target: { value: 'A radio ad' } });
    press(dialog(), 'Save Application');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(update.mock.calls[0][1]).toMatchObject({ source: 'other', source_detail: 'A radio ad' });
  });

  it('says so when the application of a kept form is gone', async () => {
    window.localStorage.setItem(
      APPLICATION_DRAFT_KEY,
      JSON.stringify({ kind: 'details', id: 'gone', draft: { notes: 'Call Grace.' } }),
    );
    await renderView();
    expect(screen.getByText(/^The application you were changing no longer exists/)).toHaveRole(
      'status',
    );
    expect(loadStoredObject(APPLICATION_DRAFT_KEY)).toEqual({});
  });

  it.each([
    { kind: 'details', id: 'a-1', draft: { notes: 3 } },
    { kind: 'details', id: 'a-1', draft: 'x' },
    { kind: 'posting', id: 'a-1', draft: { source: 'event' } },
    { kind: 'unknown', id: 'a-1', draft: {} },
    { kind: 'details', id: 'gone', draft: {} },
    { kind: 'new', id: 'gone', draft: { title: 'x' } },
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
      history: [makeStep('documents/rejected')],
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

  describe('adding a position by hand', () => {
    const EXAM = makeApplication({
      id: 'a-9',
      posting: { ...makeApplication().posting, title: 'Tax Officer', company: 'Tax Office' },
      history: [makeStep('assessment/to_do', '2026-12-24', 'In the town hall.')],
    });
    const openForm = () =>
      fireEvent.click(screen.getByRole('button', { name: 'Add Application' }));
    const type = (name: string, value: string) =>
      fireEvent.change(dialog().getByRole('textbox', { name }), { target: { value } });
    const fillIn = () => {
      openForm();
      type('Job title', 'Tax Officer');
      type('Company', 'Tax Office');
      chooseOption(dialog().getByRole('button', { name: /^Country: / }), 'France');
    };

    it('asks for what is missing before anything is saved', async () => {
      const { api } = await renderView([]);
      const add = vi.spyOn(api, 'addApplication');
      openForm();
      expect(await accessibilityProblems()).toEqual([]);
      press(dialog(), 'Save Application');
      expect(dialog().getAllByRole('alert').map((alert) => alert.textContent)).toEqual([
        'Enter the job title.',
        'Enter the company.',
        'Choose a country from the list.',
      ]);
      expect(dialog().getByRole('textbox', { name: 'Job title' })).toHaveFocus();
      expect(await accessibilityProblems()).toEqual([]);
      expect(add).not.toHaveBeenCalled();
    });

    it('shows the new one with its details, wherever the list was', async () => {
      const { api, onCountChange } = await renderView(MANY);
      const add = vi.spyOn(api, 'addApplication').mockResolvedValue(EXAM);
      chooseOption(screen.getByRole('combobox', { name: /^Sort/ }), 'Job title');
      fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'nothing' } });
      expect(screen.queryByRole('article')).not.toBeInTheDocument();

      fillIn();
      chooseOption(dialog().getByRole('combobox', { name: 'Found through' }), 'An event');
      type('Event (optional)', 'Career Day');
      chooseOption(dialog().getByRole('combobox', { name: 'Where it stands now' }), 'Test to take');
      type('Note (optional)', 'In the town hall.');
      type('Text of the job posting (optional)', 'Check taxes.');
      press(dialog(), 'Save Application');
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(add).toHaveBeenCalledExactlyOnceWith({
        posting: {
          title: 'Tax Officer',
          company: 'Tax Office',
          country: 'France',
          description: 'Check taxes.',
          external_id: '',
          status: 'unknown',
          brief: NO_BRIEF,
        },
        source: 'event',
        event_name: 'Career Day',
        source_detail: '',
        step: { stage: 'assessment', state: 'to_do', date: '2026-12-24', note: 'In the town hall.' },
      });
      // The last one by its title, so it is on the last page.
      expect(card('Tax Officer').getByRole('list', { name: 'Stages' })).toBeInTheDocument();
      expect(screen.queryByRole('article', { name: 'Position 0' })).not.toBeInTheDocument();
      expect(onCountChange).toHaveBeenLastCalledWith(31);
      expect(loadStoredObject(APPLICATION_DRAFT_KEY)).toEqual({});
    });

    it('says that a position is there already, and loads it', async () => {
      const { api } = await renderView([]);
      const message = 'You already have an open application for this position.';
      vi.spyOn(api, 'addApplication').mockRejectedValue(new ApiError(message, 409));
      vi.spyOn(api, 'fetchApplications').mockResolvedValue([EXAM]);
      fillIn();
      press(dialog(), 'Save Application');
      expect(await dialog().findByRole('alert')).toHaveTextContent(message);
      expect(dialog().getByRole('textbox', { name: 'Company' })).toHaveValue('Tax Office');
      press(dialog(), 'Cancel');
      expect(await screen.findByRole('article', { name: 'Tax Officer' })).toBeInTheDocument();
    });

    it('keeps the form while nothing can be saved, and after a restart', async () => {
      const first = await renderView([]);
      vi.spyOn(first.api, 'addApplication').mockRejectedValue(new Error('No connection.'));
      fillIn();
      press(dialog(), 'Save Application');
      expect(await dialog().findByRole('alert')).toHaveTextContent('No connection.');
      expect(first.api.fetchApplications).toHaveBeenCalledOnce();
      first.unmount();
      await renderView([]);
      expect(dialog().getByText(/^Your changes from last time are back/)).toBeInTheDocument();
      expect(dialog().getByRole('textbox', { name: 'Job title' })).toHaveValue('Tax Officer');
      expect(screen.queryByText(/no longer exists/)).not.toBeInTheDocument();
      press(dialog(), 'Cancel');
      expect(loadStoredObject(APPLICATION_DRAFT_KEY)).toEqual({});
    });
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
        {...ENGLISH}
      />,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('The service does not answer.');
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
    expect(await screen.findByRole('article')).toBeInTheDocument();
  });
});
