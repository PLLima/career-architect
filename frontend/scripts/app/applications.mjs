/** "18. Applications (TRK)" of docs/app-tests.md, by number. */
import { FRENCH_POSTING, POSTING, dayFromToday } from './driver.mjs';

const ROLE = 'Software Engineering Intern';
const COMPANY = 'TEST Example Robotics';
const FRENCH_NOTE = 'Rappeler Grace au sujet de la date du stage.';
const ENGLISH_NOTE = 'Call Grace about the date of the internship.';

/** What the scripted model makes of the invented posting and person. */
const MATCH = 'Good match · 75%, but 1 condition does not fit';

/** What the app works out without a model about a posting that names three tools, one of them known. */
const FIRST_FIT = 'Weak fit · 33% (without AI)';

const seesStatus = (app, status, title) =>
  app.sees(app.application(title).getByText(status, { exact: true }));

/** Two documents are written for a posting, and the resume is published. */
async function publishResume(app, posting) {
  await app.describeJob({ role: ROLE, company: COMPANY, posting, withLetter: true });
  await app.generate();
  await app.button('Save & Publish Resume').click();
  await app.sees('Saved Resume to Saved Documents.');
}

async function openDialog(app, name) {
  // The match of a posting without a text also leads to the form of the posting.
  await app.button(name).first().click();
  const dialog = app.page.getByRole('dialog', { name });
  await dialog.waitFor();
  return dialog;
}

async function save(app, dialog, label) {
  await app.button(label, true, dialog).click();
  await dialog.waitFor({ state: 'hidden' });
}

/** The steps of the history that is shown, each with its name first. */
const historyOf = (app) =>
  app.page
    .getByRole('heading', { name: 'History' })
    .locator('xpath=..')
    .getByRole('listitem')
    .evaluateAll((steps) => steps.map((step) => step.innerText.split('\n').filter(Boolean)));

/** The row of stages, in its order: where it stands has a star, and what is still ahead no mark. */
const stagesOf = (app) =>
  app.page
    .getByRole('list', { name: 'Stages' })
    .getByRole('listitem')
    .evaluateAll((stages) =>
      stages.map((stage) => {
        const [, name, mark = ''] = /^(\w+)( \([^)]+\))?/.exec(stage.textContent);
        return `${name}${stage.ariaCurrent ? '*' : mark}`;
      }),
    );

/** The job titles of the list, from the first one to the last. */
const titlesOf = (app) =>
  app.page.getByRole('article').getByRole('heading', { level: 3 }).allInnerTexts();

/** What says that the standard form of a posting is out of date: with it, and with its match. */
const OUTDATED_FORM = [
  'This standard form is out of date, because the text of the job posting was changed',
  'The match compares the standard form of the job posting, which is out of date',
];

/** Changes one field of the job posting that is shown, one of its standard form included. */
async function editPosting(app, name, value) {
  const dialog = await openDialog(app, 'Edit Job Posting');
  if (name !== 'Original text (optional)') {
    await app.button('Standard Form').click();
  }
  await app.field(name, dialog).fill(value);
  await save(app, dialog, 'Save Job Posting');
}

/** Says what happened to one of several applications, on a day. */
async function takeStep(app, title, what, { day } = {}) {
  await app.button('Update Status', true, app.application(title)).click();
  const dialog = app.page.getByRole('dialog', { name: 'Update Status' });
  await app.tick(what, dialog);
  if (day) {
    await app.field('Day (optional)', dialog).fill(day);
  }
  await save(app, dialog, 'Save Status');
}

/** Fills in the form for a position without documents, and leaves it open. */
async function describePosition(app, { status, posting } = {}) {
  const dialog = await openDialog(app, 'Add Application');
  await app.field('Job title', dialog).fill(ROLE);
  await app.field('Company', dialog).fill(COMPANY);
  await app.choose('Country', 'France', dialog);
  if (status) {
    await app.choose('Where it stands now', status, dialog);
  }
  if (posting) {
    await app.field('Text of the job posting (optional)', dialog).fill(posting);
  }
  return dialog;
}

/** A position with its posting, added by hand and shown with its details. */
async function addPosition(app) {
  await app.openApplications();
  await save(app, await describePosition(app, { posting: POSTING }), 'Save Application');
  await app.sees(app.button('Check the Match with AI', true, app.application(ROLE)));
}

/** The same, compared with the invented person. */
async function addMatched(app) {
  await addPosition(app);
  await app.button('Check the Match with AI').click();
  await app.sees(app.button(MATCH, false, app.application(ROLE)));
}

export const applicationTests = {
  'TRK-1': async (app) => {
    await publishResume(app);
    await app.button('Open Application').click();
    const card = app.application(ROLE);
    await seesStatus(app, 'Not applied yet', ROLE);
    await app.expect('The history', () => historyOf(app), [['Not applied yet', dayFromToday(0)]]);
    await app.sees('Preferred Start Date', card);
    await app.sees('July 2027', card);
    await app.sees(`${COMPANY} builds mobile robots for warehouses.`, card);
    await app.sees('Write simulators in Python.', card);
  },
  'TRK-2': async (app) => {
    await publishResume(app);
    await app.page.getByRole('tab', { name: /^Cover Letter/ }).click();
    await app.button('Save & Publish Cover Letter').click();
    await app.sees('Saved Cover Letter to Saved Documents.');
    await app.button('Open Application').click();
    await app.sees(app.application(ROLE));
    await app.expect('The number of applications', () => app.page.getByRole('article').count(), 1);
    for (const name of ['Open Resume', 'Open Cover Letter']) {
      const address = await app.application(ROLE).getByRole('link', { name }).getAttribute('href');
      const response = await app.page.request.get(address);
      await app.expect(name, () => response.headers()['content-type'], 'application/pdf');
    }
  },
  'TRK-3': async (app) => {
    await app.addApplication();
    await app.openApplications();
    const dialog = await openDialog(app, 'Update Status');
    await app.tick('I applied', dialog);
    await dialog.getByRole('checkbox', { name: 'Cover Letter' }).uncheck();
    await app.choose('How did you apply?', 'With an online form', dialog);
    await save(app, dialog, 'Save Status');
    const card = app.application();
    await seesStatus(app, 'Sent, awaiting an answer');
    await app.sees(`Applied ${dayFromToday(0)}`, card);
    await app.expect(
      'What was sent',
      () => card.getByText(/^(Sent|Not sent)$/).allInnerTexts(),
      ['Sent', 'Not sent'],
    );
    await app.openDetails();
    await app.sees('With an online form', card);
  },
  'TRK-4': async (app) => {
    await app.addApplication();
    await app.openApplications();
    await app.updateStatus('I applied');
    await app.updateStatus('I was invited to an interview', { note: 'Call with Grace.' });
    await app.updateStatus('I had the interview');
    await app.updateStatus('I received an offer');
    await app.expect('The closed applications', () => app.countOf('Closed'), 0);
    await app.updateStatus('I declined the offer');
    await app.expect('The closed applications', () => app.countOf('Closed'), 1);
    await app.openDetails();
    const day = dayFromToday(0);
    await app.expect('The history', () => historyOf(app), [
      ['Not applied yet', day],
      ['Sent, awaiting an answer', day],
      ['Interview to attend', day, 'Call with Grace.'],
      ['Awaiting the interview result', day],
      ['Offer to answer', day],
      ['Offer declined', day],
    ]);
    await app.expect(
      'The stage it reached',
      () => app.page.locator('[aria-current="step"]').innerText(),
      'Offer',
    );
  },
  'TRK-5': async (app) => {
    await app.addApplication();
    await app.openApplications();
    await app.updateStatus('I applied');
    await app.updateStatus('I received an offer');
    await app.updateStatus('I declined the offer');
    await app.openDetails();
    await app.button('Undo Last Step').click();
    await app.confirm('Undo Step');
    await app.expect('The last step', async () => (await historyOf(app)).at(-1)[0], 'Offer to answer');
    await app.updateStatus('Something else', { other: 'Test to take' });
    await app.expect('The last step', async () => (await historyOf(app)).at(-1)[0], 'Test to take');
  },
  'TRK-6': async (app) => {
    await app.addApplication();
    await app.openApplications();
    const dialog = await openDialog(app, 'Update Status');
    const saveStatus = app.button('Save Status', true, dialog);
    const day = app.field('Day (optional)', dialog);
    await saveStatus.click();
    await app.sees('Choose what happened.', dialog);
    await app.tick('I applied', dialog);
    await day.fill('08/09/2026');
    await saveStatus.click();
    await app.sees('Enter a day, such as 2026-09-30.', dialog);
    await day.fill(dayFromToday(1));
    await saveStatus.click();
    await app.sees('Enter a day that is not in the future.', dialog);
    await day.fill(dayFromToday(0));
    await app.button('Choose the day', true, dialog).click();
    const calendar = app.page.getByRole('dialog', { name: 'Choose the day' });
    await calendar.waitFor();
    // The day after today is on the calendar only when it is in the same month.
    await app.expect(
      'The days after today that can be chosen',
      () =>
        calendar.getByRole('button', { disabled: false }).evaluateAll(
          (days, today) => days.filter((node) => Number(node.textContent) > today).length,
          new Date().getDate(),
        ),
      0,
    );
    await app.page.keyboard.press('ArrowLeft');
    await app.page.keyboard.press('Enter');
    await app.expect('The day', () => day.inputValue(), dayFromToday(-1));
    await save(app, dialog, 'Save Status');
    await app.sees(`Applied ${dayFromToday(-1)}`);
  },
  'TRK-7': async (app) => {
    await app.addApplication({
      application: { answers: [{ question: 'Which team?', answer: 'Simulation.' }] },
    });
    await app.openApplications();
    await app.openDetails();
    await app.sees('Which team?');
    const dialog = await openDialog(app, 'Edit Application');
    await app.button('Resume: ', false, dialog).click();
    await app.sees(
      app.page.getByRole('option', { name: `English, TEST Robotics, ${dayFromToday(0)}` }),
    );
    await app.page.keyboard.press('Escape');
    await app.button('Remove question 1', true, dialog).click();
    await app.button('Add Question').click();
    await app.button('Save Application').click();
    await app.expect('The errors', () => dialog.getByRole('alert').count(), 2);
    await app.expectFocus('The first wrong field', app.field('Question', dialog));
    await app.field('Question', dialog).fill('When can you start?');
    await app.field('Answer', dialog).fill('In July 2027.');
    await app.field('Notes (optional)', dialog).fill('Ask for Grace.');
    await app.field('About the company (optional)', dialog).fill('They build robots.');
    await save(app, dialog, 'Save Application');
    for (const text of ['When can you start?', 'In July 2027.', 'Ask for Grace.', 'They build robots.']) {
      await app.sees(text, app.application());
    }
    await app.seesNo('Which team?');
  },
  'TRK-8': async (app) => {
    await app.addApplication();
    await app.addApplication({ role: 'Test Engineer', company: 'TEST Other' });
    await app.openApplications();
    await app.openDetails();
    const posting = await openDialog(app, 'Edit Job Posting');
    await posting.getByRole('textbox', { name: 'Job title' }).fill('');
    await app.button('Save Job Posting').click();
    await app.sees(posting.getByRole('alert'));
    await posting.getByRole('textbox', { name: 'Job title' }).fill('Robot Engineer');
    await save(app, posting, 'Save Job Posting');
    const dialog = await openDialog(app, 'Edit Application');
    await app.choose('Found through', 'An event', dialog);
    await app.field('Event (optional)', dialog).fill('Forum TEST 2026');
    await save(app, dialog, 'Save Application');
    await app.sees('Forum TEST 2026', app.application('Robot Engineer'));
    await app.field('Search').fill('forum test');
    await app.sees('Showing 1 of 2 applications');
    await app.sees(app.application('Robot Engineer'));
    const again = await openDialog(app, 'Edit Application');
    await app.choose('Found through', 'Something else', again);
    await app.field('What it was (optional)', again).fill('A poster TEST');
    await save(app, again, 'Save Application');
    await app.field('Search').fill('poster test');
    await app.sees('A poster TEST', app.application('Robot Engineer'));
    await app.seesNo('Forum TEST 2026');
  },
  'TRK-9': async (app) => {
    await app.addApplication();
    await app.openApplications();
    await app.openDetails();
    const dialog = await openDialog(app, 'Edit Application');
    await app.field('Notes (optional)', dialog).fill('Typed before the crash.');
    await app.page.waitForTimeout(2000);
    await app.restart();
    const notice = app.page.getByTestId('unsaved-applications');
    await app.sees('Your changes to an application are kept, but not saved yet.', notice);
    await app.button('Open Applications', true, notice).click();
    await app.sees('Your changes from last time are back.', dialog);
    await app.expect(
      'The note',
      () => app.field('Notes (optional)', dialog).inputValue(),
      'Typed before the crash.',
    );
    await app.button('Cancel', true, dialog).click();
    await dialog.waitFor({ state: 'hidden' });
    await app.restart();
    await app.expect('The notices', () => notice.count(), 0);
    await app.openApplications();
    await app.sees(app.application());
    await app.expect('The dialogs', () => app.page.getByRole('dialog').count(), 0);
  },
  'TRK-10': async (app) => {
    await app.addApplication({
      documents: ['resume'],
      application: {
        description: POSTING,
        answers: [{ question: 'Preferred Start Date', answer: 'July 2027' }],
      },
    });
    const title = app.page.getByLabel(/Job Title/);
    const write = async () => {
      await app.openApplications();
      await app.openDetails();
      await app.button('Write a Cover Letter').click();
    };
    await write();
    await app.expect('The job title', () => title.inputValue(), 'Simulation Engineer');
    await app.expect('The company', () => app.page.getByLabel(/^Company/).inputValue(), 'TEST Robotics');
    const posting = await app.page.getByLabel(/Job Description/).first().inputValue();
    await app.expect('The posting', () => posting.includes(POSTING), true);
    await app.expect('The earlier answer', () => posting.includes('July 2027'), true);
    await app.sees(app.button('Generate Cover Letter'));
    await title.fill('Another job');
    await write();
    await app.sees('Replace the job details in Document Studio?');
    await app.button('Cancel', true, app.page.getByRole('alertdialog')).click();
    await app.goTo(2);
    await app.expect('The job title', () => title.inputValue(), 'Another job');
    await write();
    await app.confirm('Replace');
    await app.expect('The job title', () => title.inputValue(), 'Simulation Engineer');
  },
  'TRK-11': async (app) => {
    await publishResume(app);
    await app.openApplications();
    await app.updateStatus('I applied');
    const publishAgain = async () => {
      await app.goTo(2);
      await app.generate();
      await app.button('Save & Publish Resume').click();
      await app.sees('Saved Resume to Saved Documents.');
    };
    await publishAgain();
    await app.sees('Its application keeps the one you sent: Resume.');
    await app.openApplications();
    await app.expect('The applications', () => app.countOf('All applications'), 1);
    await app.updateStatus('They said no');
    await seesStatus(app, 'Rejected after document review', ROLE);
    await publishAgain();
    await app.seesNo('Its application keeps the one you sent: Resume.');
    await app.openApplications();
    await app.expect('The applications', () => app.countOf('All applications'), 2);
  },
  'TRK-12': async (app) => {
    await app.addApplication({ role: 'Sent One', company: 'TEST Beta', country: 'Germany' });
    await app.addApplication({ role: 'Open One', company: 'TEST Alpha' });
    await app.addApplication({ role: 'Old One', company: 'TEST Gamma' });
    await app.openApplications();
    const titles = () => titlesOf(app);
    await takeStep(app, 'Old One', 'I applied', { day: dayFromToday(-20) });
    await takeStep(app, 'Sent One', 'I applied', { day: dayFromToday(-2) });
    // What waits for the person comes first.
    await app.expect('The first one', async () => (await titles())[0], 'Open One');
    const everything = await titles();
    const mine = app.button(/Your turn$/);
    await mine.click();
    await app.expect('Your turn', titles, ['Open One']);
    await mine.click();
    await app.expect('Everything', titles, everything);
    for (const [filter, value, expected] of [
      ['Status', 'Not applied yet', 'Open One'],
      ['Company', 'TEST Alpha', 'Open One'],
      ['Country', 'Germany', 'Sent One'],
    ]) {
      await app.choose(filter, value);
      await app.expect(filter, titles, [expected]);
      await app.button('Clear filters').click();
    }
    await app.field('Search').fill('beta');
    await app.expect('The search', titles, ['Sent One']);
    await app.button('Clear filters').click();
    await app.button('More filters').click();
    await app.field('Applied from').fill(dayFromToday(-3));
    await app.expect('Applied from', titles, ['Sent One']);
    await app.button('Clear filters').click();
    // None has an event, so nothing could be chosen there.
    await app.expect('A filter for events', () => app.field('Event').count(), 0);
    await app.choose('Sort by', 'Company');
    await app.expect('Sorted by company', titles, ['Open One', 'Sent One', 'Old One']);
    await app.button('Sort ascending').click();
    await app.expect('Sorted the other way', titles, ['Old One', 'Sent One', 'Open One']);
  },
  'TRK-13': async (app) => {
    await app.goTo(2);
    await app.button(/^Networking Handout/).click();
    await app.page.getByLabel(/^Event \/ Occasion/).fill('Forum TEST 2026');
    await app.page.getByLabel(/^Company/).fill(COMPANY);
    await app.button('Event Country: ').click();
    await app.page.getByRole('option', { name: 'France', exact: true }).click();
    await app.generate();
    await app.button(/^Save & Publish/).click();
    await app.button('Open Application').click();
    await app.sees('Forum TEST 2026');
    await app.expect('The applications', () => app.countOf('All applications'), 1);
    await app.goTo(2);
    await app.button('Baseline CVs').click();
    await app.generate();
    await app.button(/^Save & Publish/).first().click();
    await app.sees(/^Saved .* to Saved Documents\.$/);
    await app.expect('The way to an application', () => app.button('Open Application').count(), 0);
    await app.openApplications();
    await app.expect('The applications', () => app.countOf('All applications'), 1);
  },
  'TRK-14': async (app) => {
    await app.addApplication();
    await app.openApplications();
    await app.openDetails();
    await app.button('Delete', true).click();
    await app.sees('are deleted for good. Its documents stay in Saved Documents.');
    await app.confirm('Delete Application');
    await app.sees('No applications yet.');
    await app.openSection(/^Saved Documents/);
    await app.sees('Simulation Engineer');
  },
  'TRK-15': async (app) => {
    await publishResume(app, FRENCH_POSTING);
    await app.button('Open Application').click();
    await app.sees('Write simulators in Python.');
    await app.sees('A bonus of 9999 euros.');
    await app.button('Original text: Job posting').click();
    await app.sees(FRENCH_POSTING);
    await app.sees(app.application(ROLE));
  },
  'TRK-16': async (app) => {
    await app.addApplication();
    await app.openApplications();
    await app.openDetails();
    const dialog = await openDialog(app, 'Edit Application');
    await app.field('Notes (optional)', dialog).fill(FRENCH_NOTE);
    await save(app, dialog, 'Save Application');
    // The app is killed while the model still writes.
    await app.page.route('**/suggestions', () => undefined, { times: 1 });
    await app.button('Put in English with AI').click();
    await app.sees('Putting the texts in English...');
    await app.restart();
    await app.openApplications();
    await app.openDetails();
    await app.sees(FRENCH_NOTE);
    await app.button('Put in English with AI').click();
    await app.sees(ENGLISH_NOTE);
    await app.button('Original text: Notes').click();
    await app.sees(FRENCH_NOTE);
  },
  'TRK-17': async (app) => {
    await app.addApplication();
    await app.openApplications();
    await app.updateStatus('I applied', { day: dayFromToday(-5) });
    await app.openDetails();
    const dialog = await openDialog(app, 'Edit Application');
    await app.button('Status History').click();
    await app.button('Add Step').click();
    const saveApplication = app.button('Save Application');
    await saveApplication.click();
    await app.sees('Choose a status.', dialog);
    const third = dialog.getByRole('group', { name: 'Step 3' });
    await app.choose('Status', 'Interview to attend', third);
    await app.field('Day (optional)', third).fill(dayFromToday(-9));
    await saveApplication.click();
    await app.sees(`The step before is dated ${dayFromToday(-5)}. Enter that day or a later one.`);
    await app.field('Day (optional)', third).fill(dayFromToday(-5));
    await app.button('Move step 3 up').click();
    await app.button('Remove step 1').click();
    await save(app, dialog, 'Save Application');
    await app.expect('The history', () => historyOf(app), [
      ['Interview to attend', dayFromToday(-5)],
      ['Sent, awaiting an answer', dayFromToday(-5)],
    ]);
    await seesStatus(app, 'Sent, awaiting an answer');
  },
  'TRK-18': async (app) => {
    await app.addApplication({ application: { description: FRENCH_POSTING } });
    await app.openApplications();
    await app.openDetails();
    await app.button('Put in English with AI').click();
    await app.sees('Write simulators in Python.');
    let dialog = await openDialog(app, 'Edit Job Posting');
    await app.button('Standard Form').click();
    await app.field('What you would do', dialog).fill('Write simulators in C++.');
    await save(app, dialog, 'Save Job Posting');
    await app.sees('Write simulators in C++.');
    dialog = await openDialog(app, 'Edit Job Posting');
    await app.choose('Job posting', 'There was no posting', dialog);
    await save(app, dialog, 'Save Job Posting');
    await app.sees(app.page.getByRole('heading', { name: 'Context' }));
    await app.sees('Stage de 6 mois chez Example Robotics');
    await app.seesNo(app.button('Put in English with AI'));
  },
  'TRK-19': async (app) => {
    await app.addApplication({ role: 'Early One', company: 'TEST Alpha' });
    await app.addApplication({ role: 'Late One', company: 'TEST Beta' });
    await app.openApplications();
    await takeStep(app, 'Early One', 'I applied', { day: dayFromToday(-9) });
    await takeStep(app, 'Late One', 'I applied', { day: dayFromToday(-4) });
    await app.choose('Sort by', 'Day of the last step');
    await app.expect('The newest step first', () => titlesOf(app), ['Late One', 'Early One']);
    await takeStep(app, 'Early One', 'I was invited to an interview', { day: dayFromToday(-1) });
    await app.expect('After another step', () => titlesOf(app), ['Early One', 'Late One']);
    await app.button('Sort descending').click();
    await app.expect('The oldest step first', () => titlesOf(app), ['Late One', 'Early One']);
  },
  'TRK-20': async (app) => {
    await publishResume(app);
    await app.openApplications();
    await app.openDetails(ROLE);
    const dialog = await openDialog(app, 'Edit Job Posting');
    await dialog.getByRole('textbox', { name: 'Job title' }).fill('Robotics Intern');
    await save(app, dialog, 'Save Job Posting');
    await app.goTo(2);
    await app.page.getByRole('tab', { name: /^Cover Letter/ }).click();
    await app.button('Save & Publish Cover Letter').click();
    await app.sees('Saved Cover Letter to Saved Documents.');
    await app.button('Open Application').click();
    await app.sees('Open Cover Letter', app.application('Robotics Intern'));
    await app.sees('Open Resume', app.application('Robotics Intern'));
    await app.expect('The number of applications', () => app.page.getByRole('article').count(), 1);
  },
  'TRK-21': async (app) => {
    await app.addApplication();
    await app.openApplications();
    await app.updateStatus('I applied');
    await app.updateStatus('I was invited to an interview');
    await app.updateStatus('I had the interview');
    await app.updateStatus('I received an offer');
    await app.updateStatus('I accepted the offer');
    await app.openDetails();
    await app.expect('The stages', () => stagesOf(app), [
      'Preparation (passed)',
      'Documents (passed)',
      'Test',
      'Interview (passed)',
      'Offer*',
    ]);
    await app.updateStatus('They have checks to do first');
    await app.expect('The stages', () => stagesOf(app), [
      'Preparation (passed)',
      'Documents (passed)',
      'Test',
      'Interview (passed)',
      'Checks*',
      'Offer (received, not final)',
    ]);
    await seesStatus(app, 'Checks to complete');
    await app.updateStatus('I did my part');
    await app.updateStatus('The offer is final');
    await seesStatus(app, 'Offer accepted');
    await app.expect('The stages', () => stagesOf(app), [
      'Preparation (passed)',
      'Documents (passed)',
      'Test',
      'Interview (passed)',
      'Checks (passed)',
      'Offer*',
    ]);
  },
  'TRK-22': async (app) => {
    await app.addApplication();
    await app.openApplications();
    await app.updateStatus('I applied');
    await app.updateStatus('I was invited to a test');
    await app.updateStatus('I took the test');
    await app.updateStatus('They put me on a waiting list');
    await seesStatus(app, 'On a waiting list after the test');
    await app.expect('Waiting for an answer', () => app.countOf('Waiting for an answer'), 1);
    await app.expect('Closed', () => app.countOf('Closed'), 0);
    const dialog = await openDialog(app, 'Update Status');
    await app.sees(dialog.getByRole('radio', { name: /^I received an offer/ }));
    await app.button('Cancel', true, dialog).click();
    await app.updateStatus('The list ended');
    await seesStatus(app, 'No answer after the test');
    await app.expect('Closed', () => app.countOf('Closed'), 1);
  },
  'TRK-23': async (app) => {
    await app.addApplication();
    await app.openApplications();
    await app.updateStatus('I have a test first');
    await app.openDetails();
    await app.expect('The stages', () => stagesOf(app), [
      'Preparation (passed)',
      'Test*',
      'Documents',
      'Interview',
      'Offer',
    ]);
    await app.updateStatus('I took the test');
    await app.updateStatus('They asked for my documents');
    await seesStatus(app, 'Documents to prepare');
    const dialog = await openDialog(app, 'Update Status');
    await app.seesNo('What did you send?', dialog);
    await app.tick('I sent my documents', dialog);
    await app.sees('What did you send?', dialog);
    await app.choose('How did you apply?', 'In person', dialog);
    await save(app, dialog, 'Save Status');
    await app.sees('In person', app.application());
    await app.sees(`Applied ${dayFromToday(0)}`, app.application());
    await app.expect('The stages', () => stagesOf(app), [
      'Test (passed)',
      'Preparation (passed)',
      'Documents*',
      'Interview',
      'Offer',
    ]);
  },
  'TRK-24': async (app) => {
    await app.addApplication();
    await app.openApplications();
    await app.updateStatus('I applied');
    await app.openDetails();
    const dialog = await openDialog(app, 'Change the order');
    await app.expect('The choices', () => dialog.getByRole('radio').count(), 7);
    await app.tick('Interview before the test', dialog);
    await save(app, dialog, 'Save Order');
    await app.expect('The stages', () => stagesOf(app), [
      'Preparation (passed)',
      'Documents*',
      'Interview',
      'Test',
      'Offer',
    ]);
    await openDialog(app, 'Change the order');
    await app.sees(dialog.getByRole('radio', { name: 'Interview before the test', checked: true }));
    await app.tick('Usual order', dialog);
    await save(app, dialog, 'Save Order');
    await app.expect('The stages', () => stagesOf(app), [
      'Preparation (passed)',
      'Documents*',
      'Test',
      'Interview',
      'Offer',
    ]);
  },
  'TRK-25': async (app) => {
    await app.addApplication();
    await app.openApplications();
    await app.openDetails();
    const dialog = await openDialog(app, 'Change the order');
    await app.tick('Your own order', dialog);
    for (const name of ['Preparation', 'Documents', 'Offer']) {
      const remove = app.button(`Remove ${name}`, true, dialog);
      await app.expect(`Remove ${name} can be pressed`, () => remove.isEnabled(), false);
    }
    const focused = () => app.page.evaluate(() => document.activeElement?.ariaLabel);
    await app.button('Remove Test', true, dialog).click();
    await app.button('Add Checks', true, dialog).click();
    await app.expect('What has the keyboard', focused, 'Move Checks up');
    for (let press = 0; press < 3; press += 1) {
      await app.page.keyboard.press('Enter');
    }
    await app.expect('What has the keyboard', focused, 'Move Checks down');
    await app.page.waitForTimeout(2000);
    await app.restart();
    await app.openApplications();
    await app.sees('Your changes from last time are back.', dialog);
    await save(app, dialog, 'Save Order');
    await app.openDetails();
    await app.expect('The stages', () => stagesOf(app), [
      'Checks',
      'Preparation*',
      'Documents',
      'Interview',
      'Offer',
    ]);
  },
  'TRK-26': async (app) => {
    await app.openApplications();
    const dialog = await openDialog(app, 'Add Application');
    await app.button('Save Application', true, dialog).click();
    await app.expect('The errors', () => dialog.getByRole('alert').allInnerTexts(), [
      'Enter the job title.',
      'Enter the company.',
      'Choose a country from the list.',
    ]);
    await app.button('Cancel', true, dialog).click();
    await describePosition(app, { status: 'Test to take', posting: POSTING });
    await save(app, dialog, 'Save Application');
    await seesStatus(app, 'Test to take', ROLE);
    await app.expect('The stages', () => stagesOf(app), [
      'Test*',
      'Preparation',
      'Documents',
      'Interview',
      'Offer',
    ]);
    await app.updateStatus('I took the test');
    await app.updateStatus('They asked for my documents');
    await app.button('Write a Resume').click();
    const title = app.page.getByLabel(/Job Title/);
    await app.expect('The job title', () => title.inputValue(), ROLE);
    await app.generate();
    await app.button('Save & Publish').click();
    await app.sees('Saved Resume to Saved Documents.');
    await app.button('Open Application').click();
    await app.sees(app.application(ROLE).getByRole('link', { name: 'Open Resume' }));
    await app.expect('The applications', () => app.countOf('All applications'), 1);
    await app.updateStatus('I sent my documents');
    await app.expect('The stages', () => stagesOf(app), [
      'Test (passed)',
      'Preparation (passed)',
      'Documents*',
      'Interview',
      'Offer',
    ]);
    await app.expect('The history', async () => (await historyOf(app)).map(([name]) => name), [
      'Test to take',
      'Awaiting the test result',
      'Documents to prepare',
      'Sent, awaiting an answer',
    ]);
  },
  'TRK-27': async (app) => {
    await app.openApplications();
    await save(app, await describePosition(app), 'Save Application');
    const dialog = await describePosition(app);
    await app.button('Save Application', true, dialog).click();
    await app.sees('You already have an open application for this position.', dialog);
    await app.expect('The company', () => app.field('Company', dialog).inputValue(), COMPANY);
    await app.field('Job title', dialog).fill('Another job');
    await save(app, dialog, 'Save Application');
    await app.expect('The applications', () => app.countOf('All applications'), 2);
  },
  'TRK-28': async (app) => {
    await app.openApplications();
    const dialog = await describePosition(app);
    await app.page.waitForTimeout(2000);
    await app.restart();
    const notice = app.page.getByTestId('unsaved-applications');
    await app.sees('Your changes to a new application are kept, but not saved yet.', notice);
    await app.button('Open Applications', true, notice).click();
    await app.sees('Your changes from last time are back.', dialog);
    await app.expect('The company', () => app.field('Company', dialog).inputValue(), COMPANY);
    await save(app, dialog, 'Save Application');
    await seesStatus(app, 'Not applied yet', ROLE);
  },
  'TRK-29': async (app) => {
    await addPosition(app);
    const card = app.application(ROLE);
    await app.sees(app.button('Match not checked', false, card));
    await app.sees('This is not your chance of being hired.', card);
    await app.sees('The job posting is sorted without AI. AI can also sum it up in English.', card);
    await app.button('Check the Match with AI').click();
    await app.sees(app.button(MATCH, false, card));
    await app.sees('In short', card);
    await app.button('Details', true, card).click();
    await app.button(MATCH, false, card).click();
    await app.expectFocus(
      'The title of the match',
      card.getByRole('heading', { name: 'Match', exact: true }),
    );
    await app.sees(`Checked on ${dayFromToday(0)}.`, card);
    const reason = () => card.getByText('You live near Paris.').count();
    await app.expect('The reasons, before they are asked for', reason, 0);
    await app.button('Show Why', true, card).click();
    for (const text of [
      '75% · counts 100% · 3 of 4 points',
      'You are studying for one at CentraleSupélec.',
      'Your Career Database does not name it.',
      'Python (Skills)',
      'has no active focus area to compare it with',
      'You live near Paris.',
      'Paris Area, France (where you live)',
    ]) {
      await app.sees(text, card);
    }
    await app.expect('What does not fit', () => card.getByText('Does not fit', { exact: true }).count(), 1);
    await app.button('Hide Why', true, card).click();
    await app.expect('The reasons, hidden again', reason, 0);
    await app.expectFocus('Show Why', app.button('Show Why', true, card));
  },
  'TRK-30': async (app) => {
    await addMatched(app);
    const area = await app.openForm('Focus Areas', 'Focus Area');
    await area.getByRole('textbox', { name: /^Title/ }).first().fill('TEST Simulation');
    await app.button('Create Entry').click();
    await area.waitFor({ state: 'hidden' });
    await app.openApplications();
    const card = app.application(ROLE);
    await app.button(`${MATCH} (out of date)`, false, card).click();
    await app.sees('your Career Database changed after that', card);
    await app.button('Show Why', true, card).click();
    await app.button('Check Again', true, card).click();
    await app.sees(app.button('Strong match · 83%, but 1 condition does not fit', false, card));
    await app.sees('75% · counts 70% · 3 of 4 points', card);
    await app.sees('100% · counts 30% · 2 of 2 points', card);
    await app.sees('In your focus areas', card);
    await app.sees('TEST Simulation (Focus Areas)', card);
    await app.expect(
      'Out of date',
      () => card.getByText(/changed after that|out of date/).count(),
      0,
    );
  },
  'TRK-31': async (app) => {
    await addPosition(app);
    const card = app.application(ROLE);
    const check = app.button('Check the Match with AI', true, card);
    // The standard form is there, so only the match is asked for.
    await app.button('Put in English with AI', true, card).click();
    await app.sees('In short', card);
    await app.conditions({ seconds: 2 });
    await check.click();
    await app.sees('Checking the match...', card);
    await app.button('Stop', true, card).click();
    await app.seesNo('Checking the match...', card);
    await app.page.waitForTimeout(3000);
    await app.restart();
    await app.openApplications();
    await app.openDetails(ROLE);
    await app.sees('This is not your chance of being hired.', card);
    await app.expect('A result', () => app.button(/match · \d+%/).count(), 0);
    // It goes on in another view.
    await check.click();
    await app.sees('Checking the match...', card);
    await app.goTo(1);
    await app.page.waitForTimeout(3000);
    await app.openApplications();
    await app.sees(app.button(MATCH, false, card));
  },
  'TRK-32': async (app) => {
    // Written for an event, which has no posting to compare.
    await app.addApplication({
      documents: ['resume'],
      strategy: 'networking_resume',
      role: 'Forum',
      company: 'TEST Beta',
    });
    await app.openApplications();
    await save(app, await describePosition(app), 'Save Application');
    const card = app.application(ROLE);
    await app.sees(app.button('No match score: no job description', false, card));
    await app.sees('because the job posting has no text', card);
    await app.expect('The check', () => app.button('Check the Match with AI').count(), 0);
    await app.button('Edit Job Posting', true, card).first().click();
    let dialog = app.page.getByRole('dialog', { name: 'Edit Job Posting' });
    await app.field('Original text (optional)', dialog).fill(POSTING);
    await save(app, dialog, 'Save Job Posting');
    await app.sees(app.button('Check the Match with AI', true, card));
    await app.conditions({ offline: true });
    await app.button('Check the Match with AI', true, card).click();
    await app.sees('The match was not checked, because the job posting could not be put in', card);
    await app.conditions({});
    await app.button('Check the Match with AI', true, card).click();
    await app.sees(app.button(MATCH, false, card));
    const event = app.application('Forum');
    const eventMatch = app.button('No match score: no job posting', false, event);
    await eventMatch.click();
    await app.sees('There was no job posting, so there is nothing to compare', event);
    // A text alone stays what is known about the event, until somebody says that it is a posting.
    const eventCheck = app.button('Check the Match with AI', true, event);
    dialog = await openDialog(app, 'Edit Job Posting');
    await app.sees('so this text is only kept as context', dialog);
    await app.field('Original text (optional)', dialog).fill(POSTING);
    await save(app, dialog, 'Save Job Posting');
    await app.sees(event.getByRole('heading', { name: 'Context' }));
    await app.sees(eventMatch);
    await app.expect('The check of an event', () => eventCheck.count(), 0);
    dialog = await openDialog(app, 'Edit Job Posting');
    await app.choose('Job posting', 'Still open', dialog);
    await save(app, dialog, 'Save Job Posting');
    await eventCheck.click();
    await app.sees(app.button(MATCH, false, event));
  },
  'TRK-33': async (app) => {
    await app.addApplication({
      role: 'Unchecked One',
      company: 'TEST Alpha',
      application: { description: POSTING },
    });
    await app.addApplication({ role: 'Without a Text', company: 'TEST Beta' });
    await app.addApplication({
      documents: ['resume'],
      strategy: 'networking_resume',
      role: 'Forum',
      company: 'TEST Gamma',
    });
    await addMatched(app);
    const titles = () => titlesOf(app);
    await app.choose('Sort by', 'Match');
    const inOrder = async () => {
      const [first, ...others] = await titles();
      return [first, ...others.sort()];
    };
    const best = [ROLE, 'Forum', 'Unchecked One', 'Without a Text'];
    await app.expect('The best first', inOrder, best);
    await app.button('Sort descending').click();
    await app.expect('The other way', inOrder, best);
    if ((await app.field('Match').count()) === 0) {
      await app.button('More filters').click();
    }
    for (const [value, expected] of [
      ['Not checked with AI', ['Unchecked One']],
      ['Good match or fit', [ROLE]],
      ['No job description or posting', ['Forum', 'Without a Text']],
    ]) {
      await app.choose('Match', value);
      await app.expect(value, async () => (await titles()).sort(), expected);
    }
  },
  'TRK-35': async (app) => {
    await addMatched(app);
    const card = app.application(ROLE);
    const saysSo = () =>
      Promise.all(OUTDATED_FORM.map((sentence) => card.getByText(sentence).count()));
    // What nobody sees makes no difference.
    await editPosting(app, 'Original text (optional)', `${POSTING}\n\n`);
    await app.expect('With the same text', saysSo, [0, 0]);
    await editPosting(app, 'Original text (optional)', `${POSTING} You will work in a lab.`);
    await app.expect('With a new text', saysSo, [1, 1]);
    await app.sees('Write simulators in Python.', card);
    await app.sees(app.button(`${MATCH} (out of date)`, false, card));
    await app.restart();
    await app.openApplications();
    await app.openDetails(ROLE);
    await app.expect('After a restart', saysSo, [1, 1]);
    await app.button('It Still Fits', true, card).click();
    await app.confirm('It Still Fits');
    await app.expect('With a form that still fits', saysSo, [0, 0]);
    await app.sees(app.button(`${MATCH} (see the details)`, true, card));
    await app.sees('Write simulators in Python.', card);
    await editPosting(app, 'Original text (optional)', `${POSTING} You will work in two labs.`);
    await app.expect('With another new text', saysSo, [1, 1]);
    await editPosting(app, 'What you would do', 'Write simulators in a lab.');
    await app.expect('With a corrected form', saysSo, [0, 0]);
    await app.sees('Write simulators in a lab.', card);
  },
  'TRK-38': async (app) => {
    await app.openApplications();
    const lines = ['Tester des robots en laboratoire', 'Rigueur et patience'];
    const posting = `Vos missions\n- ${lines[0]}\nVotre profil\n- ${lines[1]}`;
    await save(app, await describePosition(app, { posting }), 'Save Application');
    const card = app.application(ROLE);
    const partOf = (name) =>
      card.locator('section').filter({ has: app.page.getByRole('heading', { name, level: 5 }) });
    await app.sees('Sorted without AI, in the words of the job posting.', card);
    await app.sees(lines[0], partOf('What you would do').last());
    await app.sees(lines[1], partOf('What they ask for').last());
    await app.button('Original text: Job posting', true, card).click();
    await app.sees(/^Vos missions/, card.getByRole('region', { name: 'Original text: Job posting' }));
    await editPosting(app, 'Original text (optional)', '');
    await app.seesNo('What you would do', card);
  },
  'TRK-39': async (app) => {
    await app.openApplications();
    const posting = 'You will write simulators in Python, C++ and Rust. You are pursuing a PhD.';
    await save(app, await describePosition(app, { posting }), 'Save Application');
    const card = app.application(ROLE);
    await app.button(FIRST_FIT, false, card).click();
    const match = card.locator('section').filter({
      has: app.page.getByRole('heading', { name: 'Match', exact: true, level: 4 }),
    });
    await app.sees(FIRST_FIT, match);
    await app.sees('It is a first idea, and not your chance of being hired.', match);
    await app.sees('Asks for a PhD, or for studies that lead to one.', match);
    await app.button('Show Why', true, match).click();
    await app.sees('33% · counts 100%', match);
    // The invented person has said nowhere what they look for.
    await app.sees('The field of work does not count', match);
    const missing = match.getByRole('listitem').filter({ hasText: 'Not in your Career Database' });
    await app.sees('C++, Rust', missing);
    await app.sees(app.button('Check the Match with AI', true, match));
    await editPosting(app, 'Original text (optional)', '');
    await app.sees('No match score: no job description', match);
  },
  'TRK-36': async (app) => {
    await addMatched(app);
    const card = app.application(ROLE);
    const again = app.button('Write It Again with AI', true, card);
    const isWriting = 'Writing the standard form again...';
    const formIs = async (line, sentences) => {
      await app.sees(line, card);
      await app.expect('Out of date', () => card.getByText(OUTDATED_FORM[0]).count(), sentences);
    };
    // A correction by hand, and then another text.
    await editPosting(app, 'What you would do', 'Write simulators in a lab.');
    await editPosting(app, 'Original text (optional)', `${POSTING} You will work in a lab.`);
    await again.click();
    await app.sees('together with every correction you made to it by hand');
    await app.confirm('Cancel');
    await formIs('Write simulators in a lab.', 1);

    await app.conditions({ seconds: 2 });
    await again.click();
    await app.confirm('Write It Again');
    await app.sees(isWriting, card);
    await app.button('Stop', true, card).click();
    await app.seesNo(isWriting, card);
    await app.page.waitForTimeout(3000);
    await app.restart();
    await app.openApplications();
    await app.openDetails(ROLE);
    await formIs('Write simulators in a lab.', 1);

    await app.conditions({ offline: true });
    await again.click();
    await app.confirm('Write It Again');
    await app.sees(card.getByRole('alert'));
    await formIs('Write simulators in a lab.', 1);

    await app.conditions({});
    await again.click();
    await app.confirm('Write It Again');
    await formIs('Write simulators in Python.', 0);
    await app.expect(
      'The correction',
      () => card.getByText('Write simulators in a lab.').count(),
      0,
    );
  },
};
