/** "13. Stop, close and crash (SAF)" of docs/app-tests.md, by number. */
import { NOTES_FILE } from './files.mjs';

const NOTES = 'TEST: I built a rocket simulator.';
/** Longer than anything takes to be kept. */
const KEPT_MS = 2000;

const notice = (app, place) => app.page.getByTestId(`unsaved-${place}`);
const comesBack = 'Your changes from last time are back.';

/** An unfinished job application and an unfinished Career Intake, each with a file. */
async function leaveWorkBehind(app) {
  await app.describeJob({ role: 'Rocket Engineer', company: 'TEST Example Robotics' });
  await app.page.getByLabel(/^Attach job description files/).setInputFiles(NOTES_FILE);
  await app.goTo(4);
  await app.page.getByPlaceholder(/^Example:/).fill(NOTES);
  await app.page.getByLabel('Attach images, PDFs or notes').setInputFiles(NOTES_FILE);
  await app.sees(app.button(/^Remove .*notes\.md/));
  await app.page.waitForTimeout(KEPT_MS);
  await app.restart();
}

export const restartTests = {
  'SAF-5': async (app) => {
    await leaveWorkBehind(app);
    const { page } = app;
    await app.sees(/^The job details and 1 attachment/, page.getByTestId('restored-studio'));
    await app.sees(/^Your notes and 1 attachment/, page.getByTestId('restored-intake'));
    await app.button('Open Document Studio').click();
    await app.expect('The job title', () => page.getByLabel(/Job Title/).inputValue(), 'Rocket Engineer');
    await app.sees(app.button(/^Remove .*notes\.md/));
    await app.goTo(4);
    await app.expect('The notes', () => page.getByPlaceholder(/^Example:/).inputValue(), NOTES);
    await app.sees(app.button(/^Remove .*notes\.md/));
  },
  'SAF-9': async (app) => {
    await app.addApplication();
    await leaveWorkBehind(app);
    const intake = app.page.getByTestId('restored-intake');
    await app.button(/^Discard what is back/, false, intake).click();
    await app.sees(/Discard your notes and 1 attachment\?/, app.page.getByRole('alertdialog'));
    await app.confirm('Cancel');
    await app.sees(intake);
    await app.button(/^Discard what is back/, false, intake).click();
    await app.confirm('Discard');
    await intake.waitFor({ state: 'hidden' });
    await app.sees(app.page.getByTestId('restored-studio'));
    await app.goTo(4);
    await app.expect('The notes', () => app.page.getByPlaceholder(/^Example:/).inputValue(), '');
    await app.openApplications();
    await app.sees(app.application());
  },
  'SAF-10': async (app) => {
    const { page } = app;
    const form = page.getByTestId('section-item-modal');
    const title = form.getByRole('textbox', { name: /^Interest Title/ });
    const typeAndCrash = async (open, text) => {
      await app.openSection(/^Interests/);
      await app.button(open).click();
      await title.fill(text);
      await app.restart();
    };
    await typeAndCrash('Edit Chess', 'TEST Chess and Go');
    await app.sees('Your changes to an interest are kept, but not saved yet.', notice(app, 'database'));
    await app.button('Open Career Database').click();
    await app.sees(comesBack, form);
    await app.expect('The title', () => title.inputValue(), 'TEST Chess and Go');
    await app.button('Save Changes').click();
    await form.waitFor({ state: 'hidden' });
    await app.sees(app.button('Edit TEST Chess and Go'));
    await app.goTo(1);
    await app.expect('The notices', () => notice(app, 'database').count(), 0);

    await typeAndCrash('Add Interest', 'TEST Origami');
    await app.sees('Your changes to a new interest are kept', notice(app, 'database'));
    await app.button('Open Career Database').click();
    await app.expect('The title', () => title.inputValue(), 'TEST Origami');
    await app.button('Cancel', true, form).click();
    await app.restart();
    await app.expect('The notices', () => notice(app, 'database').count(), 0);
    await app.openSection(/^Interests/);
    await app.sees(app.button('Edit TEST Chess and Go'));
    await app.expect('The dropped entry', () => app.button('Edit TEST Origami').count(), 0);
  },
  'SAF-11': async (app) => {
    const name = app.field('Full Name *');
    await app.openSection('Profile Core');
    await app.button('Edit Profile Core').click();
    await name.fill('TEST Ada King');
    const answered = app.page.waitForResponse((response) => response.url().endsWith('/api/profile'));
    await app.button('Refresh', true).click();
    await answered;
    await app.expect('The name after loading again', () => name.inputValue(), 'TEST Ada King');
    await app.openSection(/^Interests/);
    await app.openSection('Profile Core');
    await app.expect('The name after another section', () => name.inputValue(), 'TEST Ada King');
    await app.goTo(1);
    await app.sees('Your changes to Profile Core are kept, but not saved yet.', notice(app, 'database'));
    await app.button(/^Discard what is back/, false, notice(app, 'database')).click();
    await app.confirm('Discard');
    await notice(app, 'database').waitFor({ state: 'hidden' });
    await app.openSection('Profile Core');
    await app.sees('Ada Lovelace', app.page.getByTestId('profile-core-readonly'));
  },
  'SAF-12': async (app) => {
    const { page } = app;
    const studio = page.getByTestId('restored-studio');
    /** As if nobody had touched the work for this many days. */
    const letPass = (days) =>
      page.evaluate((count) => {
        const key = 'career-architect:last-changes:v1';
        const kept = Object.keys(JSON.parse(localStorage.getItem(key) ?? '{}'));
        const day = new Date(Date.now() - count * 86_400_000).toISOString().slice(0, 19);
        localStorage.setItem(
          key,
          JSON.stringify(Object.fromEntries(kept.map((name) => [name, day]))),
        );
      }, days);
    await leaveWorkBehind(app);
    await app.sees(/They will be deleted on .+, unless you change or publish them first\./, studio);
    await letPass(58);
    await app.restart();
    await app.sees(/^The job details and 1 attachment/, studio);
    await letPass(61);
    await app.restart();
    // The notes of the Career Intake stay, with their file.
    await app.sees(/^Your notes and 1 attachment/, page.getByTestId('restored-intake'));
    await app.expect('The notices of the Studio', () => studio.count(), 0);
    await app.goTo(2);
    await app.expect('The job title', () => page.getByLabel(/Job Title/).inputValue(), '');
    await app.expect('The attachments', () => app.button(/^Remove .*notes\.md/).count(), 0);
  },
};
