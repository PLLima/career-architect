/** Sections 7, 9, 10 and 14 of docs/app-tests.md: writing documents, and what gets in the way. */
import { FRENCH_POSTING, POSTING } from './driver.mjs';
import { LONG_PDF_FILE, NOTES_FILE, PDF_FILE, SCREENSHOT } from './files.mjs';

/** What the scripted plan names, and what the resumes say. */
const SCHOOL = 'CentraleSupélec';
const PROJECT = 'UK Energy Forecasting';
const EMPLOYER = 'Acme Systems';
const SUMMARY = 'who builds simulators';
const ONLINE_RESUME = 'Generalist Online Resume';
const LANGUAGES = ['EN', 'FR', 'PT-BR'];
const JOB = { role: 'Rocket Engineer', company: 'TEST Example Robotics' };
const pages = (app) => app.page.getByRole('region', { name: 'PDF pages' });
const pdfText = async (app) => (await pages(app).innerText()).replace(/\s+/g, ' ');
const stop = (app) => app.button('Stop', true);
const code = (app) => app.page.getByTestId('latex-codemirror').locator('.cm-content');
const fieldText = (app, label) => app.page.getByLabel(label).first().inputValue();
const hasPdfWith = (app, text, expected = true) =>
  app.expect(`"${text}" in the PDF`, async () => (await pdfText(app)).includes(text), expected);

const documentTabs = (app) => app.page.getByRole('tablist', { name: 'Documents' });
const openDocument = (app, label) =>
  documentTabs(app).getByRole('tab', { name: new RegExp(`^${label},`) }).click();
const websiteUpdates = async (app) => (await app.service.ask('/api/check/github')).website_updates;

/** Puts the caret at the end of the line that holds a text: the editor draws only what is in view. */
async function goToLine(app, text) {
  const line = code(app).locator('.cm-line', { hasText: text }).first();
  const caretLine = code(app).locator('.cm-activeLine');
  const goThere = async () => {
    await code(app).click();
    await app.page.keyboard.press('ControlOrMeta+Home');
    for (let page = 0; page < 40 && !(await line.isVisible()); page += 1) {
      await app.page.keyboard.press('PageDown');
      await app.page.waitForTimeout(50);
    }
    await line.click();
    await app.page.keyboard.press('End');
    return (await caretLine.innerText()).includes(text);
  };
  // On a busy computer the editor may still move its lines during the click, which then
  // puts the caret in another one.
  await app.expectWithin(30_000, `The caret in the line with "${text}"`, goThere, true);
}

async function openLatex(app) {
  await app.button(/^2\. LaTeX & PDF/).click();
  await app.button('Split view').click();
  await code(app).waitFor();
}

/** The plan of the open document, as the text that can be edited. */
async function planText(app) {
  await app.button(/^1\. Blueprint/).click();
  await app.button('Edit Raw').click();
  return app.page.getByRole('textbox', { name: /blueprint/i }).inputValue();
}

/** Writes the resume for a position and publishes it. */
async function publishResume(app, job) {
  await app.describeJob(job);
  await app.generate();
  await app.button(/^Save & Publish/).first().click();
  await app.sees(/^Saved Resume to Saved Documents/);
}

/**
 * Publishes the resume of the website, corrects a word of an entry on it, and opens the form
 * to make that resume again.
 */
async function correctAndRecreate(app, beforePublishing = async () => {}) {
  await app.chooseBaseline(ONLINE_RESUME);
  await app.generate();
  await beforePublishing();
  await app.button('Save & Publish All (3)').click();
  await app.sees('Saved EN, FR, and PT-BR to Saved Documents.');
  await app.openSection(/^Projects/);
  await app.button(`Edit ${PROJECT}`).click();
  const form = await app.entryForm();
  await form.getByRole('textbox', { name: /^Project Name/ }).fill(`TEST ${PROJECT}`);
  await app.button(/^Save/, false, form).click();
  await app.button('Recreate Generalist Resume').click();
}

/** The list of the resumes that one for a position can start from. */
const entries = (app) => app.button('Entries: ');

/** Deletes a brace, so that the document cannot be compiled. */
async function breakLatex(app) {
  await openLatex(app);
  await goToLine(app, 'begin{document}');
  await app.page.keyboard.press('Backspace');
  await app.button(/^Recompile/).click();
}

/** Changes the plan as text, and has the document made from it. */
async function editPlan(app, change, whileWriting = async () => {}) {
  const plan = await planText(app);
  await app.page.getByRole('textbox', { name: /blueprint/i }).fill(change(plan));
  await app.button('Generate LaTeX from Blueprint').click();
  await whileWriting();
  await stop(app).waitFor({ state: 'hidden', timeout: 40_000 });
}

export const studioTests = {
  'APP-1': async (app) => {
    await app.goTo(2);
    await app.button('Cover Letter', true).click();
    await app.page.getByLabel(/^Attach job description files/).setInputFiles(SCREENSHOT);
    await app.sees(app.button('Generate Resume + Cover Letter'));
    await app.generate();
    for (const [label, value] of [
      [/Job Title/, 'Software Engineering Intern'],
      [/^Company/, 'Example Robotics'],
    ]) {
      await app.expect(value, () => fieldText(app, label), value);
    }
    await app.sees(app.button('Country: France'));
  },
  'APP-2': async (app) => {
    await app.describeJob(JOB);
    await app.button(/^Generate /).click();
    const asked = app.page.getByTestId('clarification-dialog');
    await asked.waitFor();
    await app.sees(app.button('Skip & Generate', true, asked));
    const questions = (await asked.innerText()).toLowerCase();
    // The posting says how long, where and for how much.
    await app.expect('It asks for the start', async () => questions.includes('start'), true);
    await app.expect('It asks how long', async () => questions.includes('duration'), false);
    await asked.getByLabel('Preferred Start Date').fill('July or August 2027');
    await app.button('Apply & Generate').click();
    await stop(app).waitFor();
    await stop(app).waitFor({ state: 'hidden', timeout: 40_000 });
    await app.sees(app.button(/^Save & Publish/));
  },
  'APP-3': async (app) => {
    await app.describeJob({ ...JOB, withLetter: true });
    await app.conditions({ seconds: 2 });
    await app.button(/^Generate /).click();
    await app.button('Skip & Generate').click();
    await app.sees(/Step \d+ of \d+/);
    await app.goTo(1);
    await app.sees(/Writing|Generating|in progress|running/i, app.page.getByTestId('main-menu-home'));
    await app.goTo(2);
    await app.sees(documentTabs(app).getByRole('tab', { name: /^Resume, ready/ }));
    await openDocument(app, 'Resume');
    await app.sees('Read-only (Resume)');
    await app.button(/^Follow live/).click();
    await app.seesNo('Read-only (Resume)');
    await stop(app).waitFor({ state: 'hidden', timeout: 40_000 });
  },
  'APP-4': async (app) => {
    await app.describeJob({ ...JOB, withLetter: true });
    await app.generate();
    const banner = app.page.getByTestId('strategy-resolution-banner');
    for (const [tab, kind] of [['Resume', 'Targeted ATS Resume'], ['Cover Letter', 'Cover Letter']]) {
      await openDocument(app, tab);
      await openLatex(app);
      await app.sees(kind, banner);
      await app.sees(documentTabs(app).getByRole('tab', { name: `${tab}, ready, 1 page` }));
      await app.expect(`The pages of the ${tab}`, () => app.page.getByTestId('pdf-page-container').count(), 1);
    }
  },
  'APP-5': async (app) => {
    await app.describeJob({ ...JOB, withLetter: true });
    await app.generate();
    await app.page.getByLabel(/^Company/).fill('Another Company');
    await app.button('Save & Publish Resume').click();
    await app.sees('Saved Resume to Saved Documents.');
    await app.openSection(/^Saved Documents/);
    const saved = app.page.getByRole('article', { name: JOB.role, exact: true });
    await app.sees(JOB.company, saved);
    await app.expect('The new name', () => app.page.getByText('Another Company').count(), 0);
  },
  'APP-6': async (app) => {
    await app.goTo(2);
    const text = app.page.getByLabel(/Job Description/).first();
    await text.fill('A posting as text.');
    await app.drop([PDF_FILE, NOTES_FILE]);
    for (const { name } of [PDF_FILE, NOTES_FILE]) {
      await app.sees(app.button(`Remove ${name}`));
    }
    await app.expect('The text', () => text.inputValue(), 'A posting as text.');
  },
  'APP-21': async (app) => {
    await app.describeJob({ ...JOB, posting: 'A posting as text.' });
    await app.drop([NOTES_FILE, LONG_PDF_FILE]);
    await app.generate();
    const said =
      /^“brochure\.pdf” is long: only its first 16,000 of [\d,]+ characters are used\. Paste what is missing\.$/;
    await app.sees(said);
    await app.expect('The sentences about files', () => app.page.getByText(/ is long: only /).count(), 1);
    const asked = await app.service.ask('/api/check/asked');
    const isTold = asked.some(({ text }) => text.includes('[The document goes on]'));
    await app.expect('What the model was told', async () => isTold, true);
    await app.page.waitForTimeout(2000);
    await app.restart();
    await app.goTo(2);
    await app.sees(said);
  },
  'APP-7': async (app) => {
    await app.describeJob({ ...JOB, posting: FRENCH_POSTING });
    await app.generate();
    const banner = app.page.getByTestId('strategy-resolution-banner');
    await app.sees('French', banner);
    await app.sees(/'FR' from the job description/, banner);
  },
  'APP-9': async (app) => {
    const banner = app.page.getByTestId('strategy-resolution-banner');
    const generate = async (search) => {
      await app.generate();
      await app.sees(`It builds robots for warehouses (search ${search}).`, banner);
      await app.sees(/^Found on /, banner);
    };
    await app.describeJob({ ...JOB, company: 'TEST Searched Robotics' });
    await generate(1);
    // Another position there that is about similar work.
    await app.page.getByLabel(/Job Title/).fill('Rocket Software Engineer');
    await app.conditions({ seconds: 1 });
    await app.button(/^Generate /).click();
    await app.button('Skip & Generate').click();
    await app.sees(/^Using what was found about TEST Searched Robotics on /);
    await stop(app).waitFor({ state: 'hidden', timeout: 40_000 });
    await app.sees(/\(search 1\)/, banner);
    await app.conditions({ seconds: 0 });
    await app.button('Look Up Again', true, banner).click();
    await app.sees('The next document will look this company up again.', banner);
    await generate(2);
    await app.seesNo('The next document will look this company up again.', banner);
  },
  'APP-10': async (app) => {
    // A day that is always ahead, whenever the check runs.
    const start = `July ${new Date().getFullYear() + 1}`;
    await app.describeJob(JOB);
    await app.generate(start);
    await app.button(/^Save & Publish/).first().click();
    await app.sees(/^Saved Resume to Saved Documents/);
    await app.page.getByLabel(/^Company/).fill('Another Company');
    await app.button(/^Generate /).click();
    const asked = app.page.getByTestId('clarification-dialog');
    const field = asked.getByLabel('Preferred Start Date');
    await field.waitFor();
    await app.expect('The earlier answer', () => field.inputValue(), start);
    await app.sees(
      new RegExp(`^Suggested from your answer for ${JOB.role} at ${JOB.company} on `),
      asked,
    );
    await field.fill('May 2020');
    await app.button('Apply & Generate').click();
    await stop(app).waitFor();
    await stop(app).waitFor({ state: 'hidden', timeout: 40_000 });
    await app.button(/^Save & Publish/).first().click();
    await app.sees(/^Saved Resume to Saved Documents/);
    // The last answer has passed, so the one before it is suggested.
    await app.page.getByLabel(/^Company/).fill('A Third Company');
    await app.button(/^Generate /).click();
    await app.expect('The answer that is still ahead', () => field.inputValue(), start);
  },
  'APP-11': async (app) => {
    const { save, ask } = app.service;
    const position = { document_type: 'resume', role: 'Rocket Software Engineer' };
    const happened = (id, step) => ask(`/api/applications/${id}/status`, step);
    const interviewed = (id) => happened(id, { stage: 'interview', state: 'to_do' });
    const ids = [];
    for (const [index, entry_ids] of [['proj-2', 'exp-1'], ['proj-2'], ['proj-2']].entries()) {
      const { application } = await save({ ...position, company: `TEST ${index}`, entry_ids });
      ids.push(application.id);
      await happened(application.id, {
        stage: 'documents',
        state: 'waiting',
        sent_documents: ['resume'],
      });
    }
    /** What the model is told about the earlier resumes, next to the posting. */
    const toldAbout = async (company) => {
      await app.describeJob({ ...JOB, company });
      await app.generate();
      const { text } = (await ask('/api/check/asked')).findLast((asked) => asked.text.startsWith('Write a resume.'));
      await app.expect('The posting', async () => text.includes(`at ${company}`) && text.includes(POSTING), true);
      return /TRACK RECORD: (\d+) .* showed each entry: ([^.]*)\..*NEVER against the posting/.exec(text)?.slice(1) ?? null;
    };
    await interviewed(ids[0]);
    await interviewed(ids[1]);
    await app.expect('After two interviews', () => toldAbout('TEST Two'), null);
    await interviewed(ids[2]);
    const three = await toldAbout('TEST Three');
    await app.expect('After three interviews', async () => three, ['3', 'proj-2 (3), exp-1 (1)']);
  },
  'APP-12': async (app) => {
    await publishResume(app, JOB);
    await app.openSection(/^Projects/);
    await app.button(`Edit ${PROJECT}`).click();
    const form = await app.entryForm();
    await form.getByRole('textbox', { name: /^Project Name/ }).fill(`TEST ${PROJECT}`);
    await app.button(/^Save/, false, form).click();
    await form.waitFor({ state: 'hidden' });
    await app.describeJob({ role: 'Test Engineer', company: 'Another Company' });
    await entries(app).click();
    const list = app.page.getByRole('dialog', { name: 'Entries' });
    await list.getByRole('combobox', { name: 'Search earlier resumes' }).fill('example rob');
    await app.sees(/ • English • Not sent$/, list);
    await app.page.keyboard.press('Enter');
    await app.sees(/The new resume shows the same entries/);
    await app.conditions({ seconds: 1 });
    await app.button(/^Generate /).click();
    await app.button('Skip & Generate').click();
    await app.sees(/^The resume you chose gives the entries\./);
    await stop(app).waitFor({ state: 'hidden', timeout: 40_000 });
    await openLatex(app);
    await hasPdfWith(app, `TEST ${PROJECT}`);
    await hasPdfWith(app, EMPLOYER);
    await hasPdfWith(app, 'who tests what others build');
  },
  'APP-13': async (app) => {
    await publishResume(app, JOB);
    await app.goTo(1);
    await app.describeJob({ role: 'Test Engineer', company: 'Another Company' });
    await app.choose('Entries', new RegExp(`^${JOB.role} at `));
    await app.page.waitForTimeout(2000);
    await app.restart();
    await app.openSection(/^Saved Documents/);
    await app.button(`Delete ${JOB.role}`).click();
    await app.confirm('Delete Resume');
    await app.sees('No saved resumes yet.');
    await app.goTo(2);
    await app.sees(app.button(`Entries: ${JOB.role} at ${JOB.company}`));
    await app.button(/^Generate /).click();
    await app.button('Skip & Generate').click();
    await app.sees(/^The resume you chose to start from was deleted/);
    await app.choose('Entries', 'Let AI choose the entries');
    await app.generate();
    await openLatex(app);
    await hasPdfWith(app, SUMMARY);
  },
  'BAS-2': async (app) => {
    await app.chooseBaseline(ONLINE_RESUME);
    await app.generate();
    await app.sees(app.button('Save & Publish All (3)'));
    for (const language of LANGUAGES) {
      await openDocument(app, language);
      await openLatex(app);
      await app.expect(`The pages in ${language}`, () => app.page.getByTestId('pdf-page-container').count(), 1);
      await hasPdfWith(app, SCHOOL);
      await hasPdfWith(app, '6 12 34 56 78', false);
    }
  },
  'BAS-3': async (app) => {
    await correctAndRecreate(app);
    const keep = app.page.getByRole('radio', { name: 'Keep the same entries' });
    await keep.waitFor();
    await app.expect('Keep the same entries', () => keep.isChecked(), true);
    await app.sees(/^Those of the resume saved on /);
    await app.page.getByText(/ kept$/).click();
    await app.sees(PROJECT, app.page.locator('details'));
  },
  'BAS-4': async (app) => {
    const plans = async () => {
      const found = [];
      for (const language of LANGUAGES) {
        await openDocument(app, language);
        found.push(await planText(app));
      }
      await app.button(/^2\. LaTeX & PDF/).click();
      return found;
    };
    let before;
    await correctAndRecreate(app, async () => {
      before = await plans();
    });
    // A model would be asked in vain.
    await app.conditions({ offline: true });
    await app.generate();
    const after = await plans();
    const corrected = before.map((plan) => plan.replaceAll(PROJECT, `TEST ${PROJECT}`));
    await app.expect(
      'The plans with the new name',
      async () => corrected.filter((plan) => plan.includes(`TEST ${PROJECT}`)).length,
      LANGUAGES.length,
    );
    // The reason next to the renamed entry stays, too.
    await app.expect(
      'The plans with a reason next to the new name',
      async () => after.filter((plan) => new RegExp(`TEST ${PROJECT}.*\\[Why\\?\\]`).test(plan)).length,
      LANGUAGES.length,
    );
    await app.expect('The plans', async () => after, corrected);
  },
  'EDT-1': async (app) => {
    await app.describeJob(JOB);
    await app.generate();
    await app.button(/^1\. Blueprint/).click();
    await app.sees('TARGET MATCH', app.page.getByTestId('blueprint-markdown-preview'));
    const why = app.button(/^Model rationale:/);
    await why.first().hover();
    const reason = app.page.getByRole('tooltip');
    await app.sees('It taught the methods the posting names.', reason);
    await app.page.mouse.move(0, 0);
    await reason.waitFor({ state: 'hidden' });
    await why.first().focus();
    await app.sees('It taught the methods the posting names.', reason);
  },
  'EDT-2': async (app) => {
    await app.describeJob(JOB);
    await app.generate();
    await openLatex(app);
    await hasPdfWith(app, EMPLOYER);
    await editPlan(app, (plan) =>
      plan
        .split('\n\n')
        .filter((block) => !block.includes(EMPLOYER))
        .join('\n\n')
        .replace('Forecasting across', 'Predicting demand across'),
    );
    await openLatex(app);
    await hasPdfWith(app, EMPLOYER, false);
    await hasPdfWith(app, 'Predicting demand across 4,000+ rows.');
    await hasPdfWith(app, SUMMARY);
  },
  'EDT-3': async (app) => {
    await app.describeJob(JOB);
    await app.generate();
    await openLatex(app);
    await goToLine(app, SUMMARY);
    await app.page.keyboard.type(' Changed by hand.');
    await app.page.keyboard.press('ControlOrMeta+Enter');
    await hasPdfWith(app, 'Changed by hand.');
  },
  'EDT-4': async (app) => {
    await app.chooseBaseline('Master Reference CV');
    await app.generate();
    await openLatex(app);
    const page = app.page.getByTestId('pdf-page-container').first();
    // Null for the moment in which the page is drawn again.
    const width = async () => (await page.boundingBox())?.width ?? null;
    await page.waitFor();
    const besideTheCode = await width();
    await app.button('Preview only').click();
    await app.expect('The editor', () => code(app).count(), 0);
    await app.expect('Larger alone', async () => (await width()) > besideTheCode, true);
    const before = await width();
    await app.button('Zoom in').click();
    await app.expect('Larger', async () => (await width()) > before, true);
    await app.expect(
      'As sharp as the screen',
      () => page.locator('canvas, img').first().evaluate((node) => (node.naturalWidth ?? node.width) >= node.clientWidth),
      true,
    );
    await app.button('Zoom out').click();
    await app.expect('As before', width, before);
    await app.button('Editor only').click();
    await app.sees(code(app));
    await app.expect('The preview', () => pages(app).count(), 0);
  },
  'EDT-5': async (app) => {
    await app.describeJob(JOB);
    await app.generate();
    await openLatex(app);
    await hasPdfWith(app, SCHOOL);
    await app.copyFromPdf(pages(app).getByTestId('pdf-text-layer').first(), SCHOOL, async () => {
      const field = app.page.getByLabel(/Job Title/);
      await field.fill('');
      return field;
    });
  },
  'EDT-6': async (app) => {
    await app.openInWindow();
    await app.describeJob(JOB);
    await app.generate();
    await openLatex(app);
    const { contact } = await app.profile();
    for (const address of [`https://${contact.github}`, `mailto:${contact.email}`]) {
      // The text above the link gets the click, and hands it on.
      const link = pages(app).getByRole('link', { name: `Open ${address}`, exact: true }).first();
      await link.click({ force: true });
      await app.expect(
        'What opens in the browser',
        async () => (await app.askedOfSystem('open_external_url')).at(-1),
        { url: address },
      );
    }
    await app.sees(pages(app));
    await app.expect('The windows', async () => app.page.context().pages().length, 1);
  },
  'EDT-7': async (app) => {
    await app.describeJob(JOB);
    await app.generate();
    await breakLatex(app);
    const error = app.button(/^L\d+/).first();
    await error.click();
    await app.expectFocus('The editor', code(app));
    await app.page.keyboard.press('ControlOrMeta+z');
    await app.sees(code(app).locator('.cm-line', { hasText: 'begin{document}' }));
    await app.button(/^Recompile/).click();
    await error.waitFor({ state: 'hidden' });
    await hasPdfWith(app, SUMMARY);
  },
  'EDT-8': async (app) => {
    await app.describeJob(JOB);
    await app.generate();
    await openLatex(app);
    await breakLatex(app);
    await app.sees('Compile errors');
    await app.button(/^Fix with AI & Recompile/).click();
    await app.page.getByText('Compile errors', { exact: true }).waitFor({ state: 'hidden' });
    await goToLine(app, 'begin{document}');
    await hasPdfWith(app, SUMMARY);
  },
  'EDT-9': async (app) => {
    await app.describeJob(JOB);
    await app.generate();
    await app.conditions({ seconds: 2 });
    await editPlan(app, (plan) => `${plan}\n\n(make the summary shorter)`, async () => {
      await app.sees(/The plan has lines in a form of their own, so the AI model/);
    });
    await openLatex(app);
    await hasPdfWith(app, 'A document of the automatic check.');
  },
  'EDT-10': async (app) => {
    // A title, a year, an address, a number and an employer that nobody entered.
    await app.conditions({ invents_facts: true });
    await app.describeJob(JOB);
    await app.generate();
    const plan = await planText(app);
    for (const text of [
      '### [**CentraleSupélec**](https://centralesupelec.fr)',
      '**Role:** Master of Engineering | **Location:** France | **Date:** Expected: Jun 2027',
      '- Awarded **BRAFITEC** scholarship (100% merit).',
      '### [**UK Energy Forecasting**](https://github.com/ada/energy)',
      '**Date:** Nov 2025 -- Jan 2026',
      '- Forecasting across 4,000+ rows.',
      '### [**Acme Systems**](https://acme.test)',
      '**Role:** Software Engineer | **Location:** Paris, France | **Date:** Jan 2024 -- Present',
      '- Architected **Next.js** portal serving 120+ cases.',
    ]) {
      await app.expect(`"${text}" in the plan`, async () => plan.includes(text), true);
    }
    const invented = /made-up|1999|\b25\b|\b300\b/i.exec(plan)?.[0] ?? null;
    await app.expect('What the model made up', async () => invented, null);
  },
  'EDT-11': async (app) => {
    await app.conditions({ long_texts: true });
    await app.describeJob(JOB);
    await app.generate();
    await app.sees(/^To fit on one page, the resume says less about Acme Systems\./);
    await openLatex(app);
    await hasPdfWith(app, 'Detail 1 of many');
    await hasPdfWith(app, 'Detail 3 of many', false);
    await app.button(/^1\. Blueprint/).click();
    await app.sees(/^Detail 1 of many/);
    await app.expect('The third detail', () => app.page.getByText(/^Detail 3 of/).count(), 0);
  },
  'PUB-4': async (app) => {
    await app.chooseBaseline(ONLINE_RESUME);
    await app.generate();
    await app.conditions({ storage_set_up: true });
    const publish = app.button('Save & Publish All (3)');
    await publish.click();
    await app.sees('Saved EN, FR, and PT-BR to Saved Documents.');
    await app.sees('Website update started');
    await app.expect('The updates of the website', () => websiteUpdates(app), 1);

    await app.conditions({ storage_set_up: true, github_refuses: true });
    await app.button('Recompile', true).click();
    await app.button('Save & Publish EN').click();
    await app.sees(/^The website was not updated\. GitHub refused/);
  },
  'PUB-9': async (app) => {
    await app.goTo(3);
    const update = app.button('Deploy pllima.com');
    await update.click();
    await app.sees(/^The website update started\./);
    await app.expect('The updates of the website', () => websiteUpdates(app), 1);
    await app.conditions({ github_refuses: true });
    await update.click();
    await app.sees(/^GitHub refused/);
    await app.seesNo(/^The website update started\./);
  },
  'CLR-2': async (app) => {
    await app.describeJob(JOB);
    await app.generate();
    // The folder a person would pick, here one of the browser's own.
    await app.page.evaluate(() => {
      window.showDirectoryPicker = () => navigator.storage.getDirectory();
    });
    await app.button(/^Export.* PDF/).first().click();
    await app.sees(/^Saved .*\.pdf/);
    await app.goTo(1);
    await app.goTo(2);
    await app.expect('The job title', () => fieldText(app, /Job Title/), JOB.role);
    await app.sees(app.button(/^Save & Publish/));
  },
  'CLR-6': async (app) => {
    await app.describeJob({ ...JOB, withLetter: true });
    await app.generate();
    const leaveAndComeBack = async () => {
      await app.goTo(1);
      await app.goTo(2);
    };
    await app.button('Save & Publish Resume').click();
    await app.sees('Saved Resume to Saved Documents.');
    await leaveAndComeBack();
    await app.expect('The job title', () => fieldText(app, /Job Title/), JOB.role);
    await openDocument(app, 'Cover Letter');
    await app.button('Save & Publish Cover Letter').click();
    await app.sees('Saved Cover Letter to Saved Documents.');
    await leaveAndComeBack();
    await app.expect('After publishing both', () => fieldText(app, /Job Title/), '');
  },
  'SAF-1': async (app) => {
    await app.chooseBaseline(ONLINE_RESUME);
    await app.conditions({ seconds: 1.5 });
    await app.button(/^Generate /).click();
    await documentTabs(app).waitFor({ timeout: 20_000 });
    await app.sees(documentTabs(app).getByRole('tab', { name: /^EN, ready/ }));
    await stop(app).click();
    await app.sees(app.button('Continue (2 left)'));
    await stop(app).waitFor({ state: 'hidden' });
  },
  'SAF-2': async (app) => {
    await studioTests['SAF-1'](app);
    await app.conditions({});
    await app.button('Continue (2 left)').click();
    await app.button('Save & Publish All (3)').and(app.page.locator(':enabled')).waitFor({ timeout: 40_000 });
  },
  'SAF-3': async (app) => {
    await app.openInWindow();
    await app.describeJob(JOB);
    await app.conditions({ seconds: 1 });
    await app.button(/^Generate /).click();
    await app.button('Skip & Generate').click();
    await stop(app).waitFor();
    const question = app.page.getByRole('alertdialog');
    await app.closeWindow();
    await app.sees('Writing a document', question);
    await app.button('Keep it open', true, question).click();
    await question.waitFor({ state: 'hidden' });
    await app.sees(stop(app));
    await app.closeWindow();
    await app.button('Close when finished', true, question).click();
    await app.expect('Closed during the run', () => app.isWindowClosed(), false);
    await app.sees('Closing when finished', question);
    await app.expectWithin(40_000, 'Closed at the end', () => app.isWindowClosed(), true);
  },
  'SAF-4': async (app) => {
    await app.chooseBaseline(ONLINE_RESUME);
    await app.generate();
    await app.page.waitForTimeout(2000);
    await app.restart();
    const notice = app.page.getByTestId('restored-studio');
    await app.sees(/^3 unpublished documents/, notice);
    await app.button('Open Document Studio', true, notice).click();
    // A model would be asked in vain.
    await app.conditions({ offline: true });
    await app.button('Recompile All (3)').click();
    await app.button('Save & Publish All (3)').and(app.page.locator(':enabled')).waitFor({ timeout: 40_000 });
  },
  'SAF-7': async (app) => {
    await app.openInWindow();
    await app.describeJob(JOB);
    await app.generate();
    await app.conditions({ seconds: 2, storage_set_up: true });
    await app.button(/^Save & Publish/).click();
    await app.closeWindow();
    const question = app.page.getByRole('alertdialog');
    await app.button('Close when finished', true, question).click();
    await app.expect('Closed while it is saved', () => app.isWindowClosed(), false);
    await app.expectWithin(20_000, 'Closed at the end', () => app.isWindowClosed(), true);
    const { resumes } = await app.service.ask('/api/profile/documents');
    await app.expect('The saved resumes', async () => resumes.length, 1);
  },
  'ERR-1': async (app) => {
    await app.describeJob(JOB);
    await app.conditions({ offline: true });
    await app.button(/^Generate /).click();
    await app.button('Skip & Generate').click();
    const error = app.page.getByTestId('error-alert-banner');
    await error.waitFor();
    const said = await error.innerText();
    await app.expect('Technical words', async () => /Errno|Traceback|httpx|api_key/i.test(said), false);
    await app.sees(/internet|connect/i, error);
    await app.conditions({});
    await app.button(/^(Generate|Continue)/).first().click();
    const skip = app.button('Skip & Generate');
    const publish = app.button(/^Save & Publish/).and(app.page.locator(':enabled'));
    await skip.or(publish).first().waitFor({ timeout: 40_000 });
    if (await skip.isVisible()) {
      await skip.click();
    }
    await publish.first().waitFor({ timeout: 40_000 });
  },
};
