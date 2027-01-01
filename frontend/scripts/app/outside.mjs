/** What docs/app-tests.md does outside the app: files in a folder, and links in the browser. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { NOTES_FILE } from './files.mjs';

const JOB = { role: 'Software Engineering Intern', company: 'TEST Example Robotics' };
const LETTER_POSITION = { role: 'Letter One', company: 'TEST Alpha' };

const lightbox = (app, name) => app.page.getByRole('dialog', { name, exact: true });
/** The names of the files in a folder, in order. */
const filesIn = (folder) => readdirSync(folder).sort();

/** Fails unless each file is a whole PDF. */
const expectPdfs = (app, folder) =>
  app.expect(
    'Files that are no PDF',
    async () =>
      filesIn(folder).filter((name) => {
        const content = readFileSync(join(folder, name));
        return !name.endsWith('.pdf') || !content.subarray(0, 5).equals(Buffer.from('%PDF-'));
      }),
    [],
  );

/** Shows a picture large, and closes it again. */
async function enlarge(app, name) {
  await app.button(`Enlarge ${name}`).click();
  const picture = lightbox(app, name).getByRole('img');
  await app.expect('A picture', () => picture.evaluate((node) => node.naturalWidth > 0), true);
  // The picture fades in, and is then as large as the window allows.
  const height = async () => Math.round((await picture.boundingBox())?.height ?? 0);
  await app.expect('Large', async () => (await height()) > 300, true);
  await app.page.keyboard.press('Escape');
  await lightbox(app, name).waitFor({ state: 'hidden' });
}

/** Selects "Open Folder", which shows this folder and no other. */
async function openFolder(app, folder) {
  await app.button('Open Folder').click();
  await app.expect(
    'The folder that opens',
    async () => (await app.askedOfSystem('open_local_folder')).map(({ path }) => path),
    [folder],
  );
}

const opened = (app) => app.askedOfSystem('open_external_url');

/** Selects a link, which opens in the browser of the system and leaves the app where it is. */
async function follow(app, link) {
  const address = await link.getAttribute('href');
  const [title, before] = [await app.page.title(), (await opened(app)).length];
  await link.click();
  await app.expect('What opens in the browser', async () => (await opened(app)).slice(before), [
    { url: address },
  ]);
  await app.expect('The view', () => app.page.title(), title);
  await app.expect('The windows', async () => app.page.context().pages().length, 1);
  return address;
}

const openMedia = async (app) => {
  await app.openSection(/^Visual Media/);
  await app.sees(/^Files \(\d\)$/);
};
const online = (app) => app.service.ask('/api/check/online');
/** The invented photo and signature, as base64. */
const pictures = (app) => app.service.ask('/api/check/pictures');
const upload = (app, what, content, syncs = true) =>
  app.service.ask(`/api/media/${what}`, {
    filename: 'picture',
    content_base64: content,
    sync_to_cloudinary: syncs,
  });
const stored = (app, name) => app.service.file(`/api/media/local/${name}`);
/** Chooses a file in the window that a button opens. */
async function chooseFile(app, button, file) {
  const asked = app.page.waitForEvent('filechooser');
  await app.button(button).click();
  await (await asked).setFiles(file);
}

export const outsideTests = {
  'NAV-8': async (app) => {
    await app.openInWindow();
    await app.openSection('LinkedIn');
    await app.expect(
      'The profile',
      () => follow(app, app.page.getByRole('link', { name: 'Open my LinkedIn profile' })),
      'https://linkedin.com/in/ada-lovelace',
    );
  },
  'MED-1': async (app) => {
    const { photo, signature } = await pictures(app);
    await upload(app, 'profile-photo', photo);
    await upload(app, 'signature', signature);
    await app.openInWindow();
    await openMedia(app);
    await enlarge(app, 'Profile Photo (High-Res)');
    await enlarge(app, 'Handwritten Signature');
    const folder = app.service.newFolder();
    await app.chooseFolder(folder);
    await app.button('Download Handwritten Signature').click();
    await app.sees(`Saved Signature.pdf to ${folder}.`);
    await app.expect('The files', async () => filesIn(folder), ['Signature.pdf']);
    await app.button('Download all shown (3)').click();
    await app.sees(`Saved 3 files to ${folder}.`);
    // The one that was there already is not replaced.
    await app.expect('The files', async () => filesIn(folder), [
      'ProfilePhoto.jpg',
      'ProfilePhoto_light.jpg',
      'Signature (2).pdf',
      'Signature.pdf',
    ]);
    await app.expect(
      'The photo',
      async () => readFileSync(join(folder, 'ProfilePhoto.jpg')).equals(await stored(app, 'ProfilePhoto.jpg')),
      true,
    );
    await openFolder(app, folder);
  },
  'MED-2': async (app) => {
    const photo = Buffer.from((await pictures(app)).photo, 'base64');
    await app.expect('The camera in the photo', async () => photo.includes('TEST Camera'), true);
    await app.conditions({ storage_set_up: true });
    await openMedia(app);
    await chooseFile(app, 'Upload Profile Photo', NOTES_FILE);
    await app.sees(app.page.getByRole('alert'));
    await app.expect('What is online', () => online(app), []);
    const file = { name: 'portrait.jpg', mimeType: 'image/jpeg', buffer: photo };
    await chooseFile(app, 'Upload Profile Photo', file);
    await app.sees(/^Saved the photo without its camera and location data .* synced it to the cloud\.$/);
    // It lay on its side, and stands now.
    await app.expect(
      'The versions online',
      async () => (await online(app)).map(({ public_id, width, height }) => [public_id, width, height]),
      [
        ['profile-photo-default', 750, 1000],
        ['profile-photo-default-light', 450, 600],
      ],
    );
    await app.sees(/750 × 1000 px/);
    for (const name of ['ProfilePhoto.jpg', 'ProfilePhoto_light.jpg']) {
      const content = await stored(app, name);
      for (const trace of ['Exif', 'TEST Camera', 'TEST Place']) {
        await app.expect(`${trace} in ${name}`, async () => content.includes(trace), false);
      }
      const copy = (await online(app)).find(({ bytes }) => bytes === content.length);
      await app.expect('The same online', async () => copy !== undefined, true);
    }
  },
  'MED-3': async (app) => {
    await app.conditions({ storage_set_up: true });
    await openMedia(app);
    await chooseFile(app, 'Upload Signature', NOTES_FILE);
    await app.sees(app.page.getByRole('alert'));
    await app.expect('What is online', () => online(app), []);
    const buffer = Buffer.from((await pictures(app)).signature, 'base64');
    await chooseFile(app, 'Upload Signature', { name: 'mine.png', mimeType: 'image/png', buffer });
    await app.sees(/^Saved the signature \(.*\) and synced it to the cloud\.$/);
    const pdf = await stored(app, 'Signature.pdf');
    await app.expect('A PDF', async () => pdf.subarray(0, 5).toString(), '%PDF-');
    await app.expect(
      'What is online',
      async () => (await online(app)).map(({ public_id, bytes }) => [public_id, bytes]),
      [['signature', pdf.length]],
    );
    await enlarge(app, 'Handwritten Signature');
  },
  'MED-4': async (app) => {
    const { photo, signature } = await pictures(app);
    await app.conditions({ storage_set_up: true });
    await upload(app, 'profile-photo', photo);
    await upload(app, 'signature', signature);
    const uploaded = await stored(app, 'ProfilePhoto.jpg');
    // Since then, this computer has another picture than the one that is online.
    await upload(app, 'profile-photo', signature, false);
    await app.expect('Another photo here', async () => uploaded.equals(await stored(app, 'ProfilePhoto.jpg')), false);
    await openMedia(app);
    await app.conditions({ storage_set_up: true, offline: true });
    await app.button('Sync from Cloud').click();
    await app.sees('Cloudinary could not be reached. Check your internet connection.');
    await app.conditions({ storage_set_up: true });
    await app.button('Sync from Cloud').click();
    await app.sees('Downloaded 3 media files from the cloud.');
    await app.expect('The photo online is here', async () => uploaded.equals(await stored(app, 'ProfilePhoto.jpg')), true);
  },
  'MED-5': async (app) => {
    const { signature } = await pictures(app);
    await app.conditions({ storage_set_up: true });
    await upload(app, 'signature', signature);
    await openMedia(app);
    const remove = app.button('Delete Handwritten Signature');
    await remove.click();
    const dialog = app.page.getByRole('alertdialog', { name: 'Delete Handwritten Signature?' });
    await app.sees(dialog);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await dialog.waitFor({ state: 'hidden' });
    await app.expect('Focus back on Delete', () => remove.evaluate((el) => el === document.activeElement), true);
    await app.expect('Still online after cancel', async () => (await online(app)).length, 1);
    await remove.click();
    await app.page.getByRole('alertdialog').getByRole('button', { name: 'Delete Signature' }).click();
    await app.sees('Deleted Handwritten Signature from this computer and the cloud.');
    await app.expect('Gone online', () => online(app), []);
    await app.expect('Delete button gone', () => remove.count(), 0);
    const card = app.page.getByRole('article', { name: 'Handwritten Signature' });
    await app.sees(card.getByText('Not in the cloud'));
    await app.sees(card.getByText('Not on this computer'));
    await app.sees(card.getByText('No preview yet'));
  },
  'PUB-1': async (app) => {
    await app.openInWindow();
    await app.describeJob(JOB);
    await app.generate();
    const folder = app.service.newFolder();
    await app.chooseFolder(folder);
    const exportPdf = app.button('Export PDF');
    await exportPdf.click();
    await app.sees(new RegExp(`^Saved .+\\.pdf to ${folder}\\.$`));
    const [first] = filesIn(folder);
    const content = readFileSync(join(folder, first));
    await exportPdf.click();
    await app.expect('The files', async () => filesIn(folder), [
      first.replace('.pdf', ' (2).pdf'),
      first,
    ]);
    await app.sees(/ \(2\)\.pdf to /);
    await app.expect('The first one', async () => readFileSync(join(folder, first)).equals(content), true);
    await expectPdfs(app, folder);
    await app.chooseFolder();
    await exportPdf.click();
    await app.expect('The folder windows', async () => (await app.askedOfSystem('pick_local_folder')).length, 3);
    await exportPdf.and(app.page.locator(':enabled')).waitFor();
    await app.expect('The files after canceling', async () => filesIn(folder).length, 2);
    await app.expect('The errors', () => app.page.getByRole('alert').count(), 0);
  },
  'PUB-2': async (app) => {
    await app.openInWindow();
    await app.chooseBaseline('Master Reference CV');
    await app.generate();
    const folder = app.service.newFolder();
    await app.chooseFolder(folder);
    await app.button('Export All PDFs (3)').click();
    await app.sees(`Saved 3 PDFs to ${folder}.`);
    const names = filesIn(folder);
    const languages = ['en', 'fr', 'pt-br'];
    const isThere = (language) => names.some((name) => name.includes(`_${language}`));
    await app.expect('The languages', async () => languages.filter(isThere), languages);
    await app.expect('What it is', async () => names.filter((name) => !name.includes('master-cv')), []);
    await expectPdfs(app, folder);
    await openFolder(app, folder);
  },
  'PUB-6': async (app) => {
    await app.openInWindow();
    // A Master CV of more than one page.
    await app.conditions({ storage_set_up: true, long_texts: true });
    await app.chooseBaseline('Master Reference CV');
    await app.generate();
    await app.button('Save & Publish All (3)').click();
    await app.sees('Saved EN, FR, and PT-BR to Saved Documents.');
    await app.openSection(/^Saved Documents/);
    await app.button('Cards', true).click();
    await app.button(/^Enlarge /).first().click();
    const book = app.page.getByRole('dialog');
    const page = book.getByRole('navigation').getByText(/^Page \d of \d$/);
    const last = Number((await page.innerText()).at(-1));
    await app.expect('Pages to turn', async () => last > 1, true);
    // Keys are heard once the page is there, which takes a moment on a busy computer.
    await app.sees(book.getByTestId('pdf-text-overlay'));
    for (const [key, number] of [['ArrowRight', 2], ['ArrowLeft', 1], ['End', last], ['Home', 1]]) {
      await app.page.keyboard.press(key);
      await app.expect(`The page after ${key}`, () => page.innerText(), `Page ${number} of ${last}`);
      await app.sees(book.getByRole('img', { name: new RegExp(`page ${number} of ${last}$`) }));
    }
    const { contact } = await app.profile();
    const link = book.getByRole('link', { name: `Open https://${contact.github}`, exact: true });
    // The text above the link gets the click, and hands it on.
    await link.click({ force: true });
    await app.expect(
      'What opens in the browser',
      async () => (await app.askedOfSystem('open_external_url')).at(-1),
      { url: `https://${contact.github}` },
    );
    await app.sees(book);
    await app.copyFromPdf(book.getByTestId('pdf-text-overlay'), 'Ada Lovelace', async () => {
      await app.page.keyboard.press('Escape');
      await book.waitFor({ state: 'hidden' });
      return app.field('Search');
    });
    await app.button('Clear filters').click();
    const address = await follow(app, app.page.getByRole('link', { name: /^Open PDF/ }).first());
    // The service leads the browser on to where the PDF is online.
    const { status, headers } = await fetch(address, { redirect: 'manual' });
    await app.expect('Leading on', async () => status, 307);
    const published = (await online(app)).map(({ secure_url }) => secure_url);
    await app.expect('The published PDF', async () => published.includes(headers.get('location')), true);
  },
  'PUB-12': async (app) => {
    // A Master CV of more than one page.
    await app.conditions({ storage_set_up: true, long_texts: true });
    await app.chooseBaseline('Master Reference CV');
    await app.generate();
    await app.button('Save & Publish All (3)').click();
    await app.sees('Saved EN, FR, and PT-BR to Saved Documents.');
    await app.openSection(/^Saved Documents/);
    const preview = app.button(/^Preview: /).first();
    await preview.click();
    const shown = app.page.getByRole('dialog');
    const picture = shown.getByRole('img');
    const pane = shown.getByRole('region');
    const sizes = () =>
      picture.evaluate((image) => [image.naturalWidth, Math.round(image.clientWidth * devicePixelRatio)]);
    const isSharp = async () => {
      const [drawn, seen] = await sizes();
      return drawn > 0 && Math.abs(drawn - seen) <= 1;
    };
    const reset = (percent) => app.sees(app.button(`${percent}%, reset PDF zoom`), shown);
    await app.expect('One dot of the picture for each dot of the screen', isSharp, true);
    const [width] = await sizes();
    await app.expect('A size that can be read', async () => width >= 900, true);
    await app.page.keyboard.press('PageDown');
    await app.expect('The page is moved', () => pane.evaluate(({ scrollTop }) => scrollTop > 0), true);
    await app.sees(/^Page 1 of \d$/, shown);
    await app.button('Zoom in PDF').click();
    await reset(115);
    await app.expect('A sharp picture after the zoom', async () => (await sizes())[0] > width && isSharp(), true);
    await app.page.keyboard.press('0');
    await reset(100);
    for (const percent of [85, 70, 55, 40]) {
      await app.page.keyboard.press('-');
      await reset(percent);
    }
    await app.expect(
      'The whole page',
      () => pane.evaluate((element) => element.scrollHeight <= element.clientHeight),
      true,
    );
    await app.expect('A sharp small picture', isSharp, true);
    await app.page.keyboard.press('Escape');
    await shown.waitFor({ state: 'hidden' });
    await app.expectFocus('The button Preview', preview);
  },
  'PUB-7': async (app) => {
    await app.service.save({ document_type: 'resume', role: 'Old Resume', company: 'TEST Alpha' });
    await app.service.save({ document_type: 'resume', role: 'New Resume', company: 'TEST Beta' });
    await app.service.save({ document_type: 'cover_letter', ...LETTER_POSITION });
    await app.openInWindow();
    await app.openSection(/^Saved Documents/);
    await app.choose('Company', 'TEST Beta');
    const folder = app.service.newFolder();
    await app.chooseFolder(folder);
    await app.button('Download all shown (1)').click();
    await app.sees(`Saved new-resume_en_resume.pdf to ${folder}.`);
    await app.expect('The files', async () => filesIn(folder), ['new-resume_en_resume.pdf']);
    await expectPdfs(app, folder);
    await app.button('Clear filters').click();
    await app.button('Download all shown (2)').click();
    await app.sees(`Saved 2 files to ${folder}.`);
    await app.expect('The files', async () => filesIn(folder), [
      'new-resume_en_resume (2).pdf',
      'new-resume_en_resume.pdf',
      'old-resume_en_resume.pdf',
    ]);
  },
};
