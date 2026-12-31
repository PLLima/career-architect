/** What a test does with the app, in the words of the app tests. */
const WAIT_MS = 8000;
/** Writing two documents runs pdflatex twice. */
const WRITE_MS = 40_000;

const WINDOW = { width: 1280, height: 720 };

/** A day of the computer's own calendar, as the app writes it. */
export function dayFromToday(days) {
  const day = new Date();
  day.setDate(day.getDate() + days);
  const pad = (number) => String(number).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

export const POSTING =
  'Internship of 6 months at Example Robotics in Toulouse with a flexible start date, for ' +
  '1500 euros a month. You will build simulators in Python and C++, write tests, and present ' +
  'your results to the team. You are studying computer science. Reference TEST-4711.';
export const FRENCH_POSTING =
  'Stage de 6 mois chez Example Robotics à Toulouse, pour 1500 euros par mois. Vous allez ' +
  'développer des simulateurs en Python et en C++ avec notre équipe. Vous préparez un diplôme ' +
  "d'ingénieur. Date de début flexible. Référence TEST-4711.";

/** Files as they can be handed to the page. */
const readable = (files) =>
  files.map(({ name, mimeType, buffer }) => ({ name, mimeType, base64: buffer.toString('base64') }));

/** Runs in the page: what a drag or the clipboard holds. */
function transferOf(files) {
  const transfer = new DataTransfer();
  for (const { name, mimeType, base64 } of files) {
    const bytes = Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0));
    transfer.items.add(new File([bytes], name, { type: mimeType }));
  }
  return transfer;
}

/** Runs in every page: what is copied stays there, instead of on the computer's clipboard. */
export function keepCopies() {
  const readAs = async (item, type) =>
    item.types.includes(type) ? (await item.getType(type)).text() : '';
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      async write([item]) {
        window.copied = {
          text: await readAs(item, 'text/plain'),
          html: await readAs(item, 'text/html'),
        };
      },
      async writeText(text) {
        window.copied = { text, html: '' };
      },
    },
  });
}

/**
 * Runs in every page: stands in for the desktop window where a test asks for it. What the app
 * asks of the system is only noted, and its folder window answers with the chosen folder.
 */
export function pretendWindow() {
  if (!sessionStorage.getItem('check:window')) {
    return;
  }
  const callbacks = [];
  let closeRequested;
  window.askedOfSystem = [];
  window.__TAURI_INTERNALS__ = {
    transformCallback: (callback) => callbacks.push(callback) - 1,
    invoke: async (command, details) => {
      if (command === 'plugin:event|listen' && details.event === 'close-requested') {
        closeRequested = callbacks[details.handler];
      }
      if (command === 'close_window') {
        window.wasClosed = true;
      }
      window.askedOfSystem.push([command, details]);
      return command === 'pick_local_folder' ? sessionStorage.getItem('check:folder') : null;
    },
  };
  window.requestClose = () => closeRequested({ payload: null });
}

export function driveApp(page, address, service) {
  const button = (name, exact = false, scope = page) => scope.getByRole('button', { name, exact });
  const field = (label, scope = page) => scope.getByLabel(label, { exact: true });
  const located = (target, scope = page) =>
    typeof target === 'string' || target instanceof RegExp ? scope.getByText(target) : target;

  const app = {
    page,
    service,
    button,
    field,
    /** Waits until a text or an element is there. */
    sees: (target, scope) => located(target, scope).first().waitFor(),
    /** Waits until a text or an element is not there. */
    seesNo: (target, scope) => located(target, scope).first().waitFor({ state: 'hidden' }),
    /** Waits until a value is what it should be. */
    expect: (what, read, expected) => app.expectWithin(WAIT_MS, what, read, expected),
    async expectWithin(milliseconds, what, read, expected) {
      const deadline = Date.now() + milliseconds;
      let value = await read();
      while (JSON.stringify(value) !== JSON.stringify(expected)) {
        if (Date.now() > deadline) {
          const [found, wanted] = [value, expected].map((item) => JSON.stringify(item));
          throw new Error(`${what}: ${found} instead of ${wanted}`);
        }
        await page.waitForTimeout(50);
        value = await read();
      }
    },
    expectFocus: (what, target) =>
      app.expect(what, () => target.evaluate((node) => node === document.activeElement), true),

    /** What the last copy put on the clipboard. The computer's own one is never touched. */
    async copied() {
      const copy = await page.waitForFunction(() => window.copied);
      const { text, html } = await copy.jsonValue();
      await page.evaluate(() => {
        window.copied = undefined;
      });
      return { text, html };
    },

    /** Opens the app as if it was just installed. */
    async open() {
      await page.setViewportSize(WINDOW);
      // A page without the app, which would keep its unsaved work again while it leaves.
      await page.goto(`${address}/nothing`);
      await service.startOver();
      await page.evaluate(() => {
        localStorage.clear();
        sessionStorage.clear();
        return new Promise((done) => {
          const request = indexedDB.deleteDatabase('career-architect');
          request.onsuccess = request.onerror = request.onblocked = done;
        });
      });
      await page.goto(address);
      await page.getByTestId('main-menu-home').waitFor();
    },
    /** Kills the app and opens it again: what it wants to keep while it leaves is lost. */
    async restart() {
      await page.evaluate(() => {
        Storage.prototype.setItem = () => undefined;
      });
      await page.goto(address);
      await page.getByTestId('main-menu-home').waitFor();
    },
    /** Closes the app, and starts it with other values in its settings file. */
    async startWith(settings, open = app.restart) {
      // Without its page, which would go on asking a service that is gone.
      await page.goto(`${address}/nothing`);
      await service.startAgain(settings);
      await open();
    },
    /** Opens the app as the desktop window does, which asks before it closes. */
    async openInWindow() {
      await page.evaluate(() => sessionStorage.setItem('check:window', 'yes'));
      await page.goto(address);
      await page.getByTestId('main-menu-home').waitFor();
    },
    /** What happens when somebody closes the desktop window. */
    closeWindow: () => page.evaluate(() => window.requestClose()),
    /** What the folder window of the system answers from now on; without one, it is canceled. */
    chooseFolder: (folder = '') =>
      page.evaluate((path) => sessionStorage.setItem('check:folder', path), folder),
    /** What the app asked of the system with a command, one after the other. */
    askedOfSystem: (command) =>
      page.evaluate(
        (name) => window.askedOfSystem.filter(([asked]) => asked === name).map(([, what]) => what),
        command,
      ),
    isWindowClosed: () => page.evaluate(() => window.wasClosed === true),
    /**
     * What is not as usual: `seconds` per answer, `offline`, `storage_set_up`,
     * `github_refuses`, `long_texts` in the Career Database, the words with which the paid
     * `credit_ends_at`, and a model that `invents_facts`.
     */
    conditions: (unusual) => service.ask(`/api/check/conditions?${new URLSearchParams(unusual)}`),
    goTo: (view) => page.keyboard.press(`Alt+${view}`),
    /** Opens a section of the Career Database, and waits until the profile is there to show. */
    async openSection(name) {
      await app.goTo(3);
      await button(name, false, page.getByRole('navigation', { name: 'Database sections' })).click();
      await app.seesNo('Loading your career profile...');
    },
    /** The form for a new entry of a career section. */
    async openForm(section, singular) {
      await app.openSection(new RegExp(`^${section}`));
      await button(`Add ${singular}`).click();
      return app.entryForm();
    },
    async entryForm() {
      const form = page.getByTestId('section-item-modal').first();
      await form.waitFor();
      return form;
    },
    /** What is stored for the invented person, as the service gives it. */
    profile: async () => (await service.ask('/api/profile')).profile,
    /** Shows the texts of a form or a card in another language. */
    showLanguage: (language, scope) =>
      button(new RegExp(`^${language}$`, 'i'), false, scope).first().click(),
    /** Chooses from a list, one with a search included. */
    async choose(label, option, scope = page) {
      const list = scope.getByRole('combobox', { name: label, exact: true });
      await list.or(button(`${label}: `, false, scope)).first().click();
      await page.getByRole('option', { name: option, exact: true }).click();
    },
    /** Chooses one of the answers shown, by how it starts. */
    tick: (answer, scope = page) =>
      scope.getByRole('radio', { name: new RegExp(`^${answer}`) }).check(),
    resize: (width) => page.setViewportSize({ ...WINDOW, width }),
    /** The names of the filters above the list, on the lines they are on. */
    filterLines: () =>
      page
        .getByTestId('browse-bar')
        .locator('label')
        .evaluateAll((labels) => {
          const lines = Map.groupBy(labels, (label) => Math.round(label.getBoundingClientRect().top));
          return [...lines.values()].map((line) => line.map((label) => label.textContent));
        }),
    /** Drags files over the window, and drops them after `meanwhile`. */
    async drop(files, meanwhile = async () => undefined) {
      const dragged = await page.evaluateHandle(transferOf, readable(files));
      const over = page.locator('body');
      await over.dispatchEvent('dragenter', { dataTransfer: dragged });
      await over.dispatchEvent('dragover', { dataTransfer: dragged });
      await meanwhile();
      await over.dispatchEvent('drop', { dataTransfer: dragged });
    },
    /** Pastes copied files into what has the keyboard. */
    async paste(files) {
      const copied = await page.evaluateHandle(transferOf, readable(files));
      await copied.evaluate((clipboardData) =>
        document.activeElement.dispatchEvent(
          new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
        ),
      );
    },
    /** Pastes formatted text, as a browser or an office program copies it. */
    async pasteText(html, text) {
      await page.evaluate(
        ([formatted, plain]) => {
          const clipboardData = new DataTransfer();
          clipboardData.setData('text/html', formatted);
          clipboardData.setData('text/plain', plain);
          document.activeElement.dispatchEvent(
            new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
          );
        },
        [html, text],
      );
    },
    /**
     * Selects a text on a PDF page with the mouse, copies it, and pastes it into an empty field:
     * with the clipboard of this browser, which is not the one of the computer.
     */
    async copyFromPdf(pageText, text, paste) {
      const line = pageText.getByText(text).first();
      let selected = '';
      // The page may still be drawn again in another size, which moves the text away.
      const select = async () => {
        await line.scrollIntoViewIfNeeded();
        const { x, y, width, height } = await line.boundingBox();
        await page.mouse.move(x + 1, y + height / 2);
        await page.mouse.down();
        await page.mouse.move(x + width - 1, y + height / 2, { steps: 5 });
        await page.mouse.up();
        selected = await page.evaluate(() => getSelection().toString().trim());
        return selected.includes(text);
      };
      await app.expect('The selected text', select, true);
      await page.keyboard.press('ControlOrMeta+c');
      const target = await paste();
      await target.focus();
      await page.keyboard.press('ControlOrMeta+v');
      await app.expect('The pasted text', async () => (await target.inputValue()).trim(), selected);
    },
    confirm: (label) => button(label, true, page.getByRole('alertdialog')).click(),
    /** Opens what an entry of a list keeps under **Details**, and gives its card back. */
    async openEntry(title) {
      const card = page.getByRole('article', { name: title, exact: true });
      const details = button('Details', true, card);
      if ((await details.getAttribute('aria-expanded')) !== 'true') {
        await details.click();
      }
      return card;
    },
    /** Deletes an entry of the Career Database; `what` is the name of its kind. */
    async deleteEntry(title, what) {
      await button('Delete', true, await app.openEntry(title)).click();
      await app.confirm(`Delete ${what}`);
    },

    /** Fills in a job application in the Document Studio. */
    async describeJob({ role, company, posting = POSTING, withLetter = false }) {
      await app.goTo(2);
      if (withLetter) {
        await button('Cover Letter', true).click();
      }
      await page.getByLabel(/Job Title/).fill(role);
      await page.getByLabel(/^Company/).fill(company);
      await button('Country: ').click();
      await page.getByRole('option', { name: 'France', exact: true }).click();
      await page.getByLabel(/Job Description/).first().fill(posting);
    },
    /** Chooses a baseline document in three languages. */
    async chooseBaseline(name) {
      await app.goTo(2);
      await button('Baseline CVs').click();
      await app.choose('Baseline Document', name);
      const languages = page.getByRole('group', { name: 'Target languages' });
      for (const language of ['EN', 'FR', 'PT-BR']) {
        const choice = button(language, true, languages);
        if ((await choice.getAttribute('aria-pressed')) !== 'true') {
          await choice.click();
        }
      }
    },
    /** Generates what the form asks for, and answers the start date if it is asked. */
    async generate(startDate = 'July 2027') {
      await button(/^Generate /).click();
      const asked = page.getByTestId('clarification-dialog');
      const stop = button('Stop', true);
      await asked.or(stop).first().waitFor();
      if (await asked.isVisible()) {
        const date = asked.getByLabel('Preferred Start Date');
        if (await date.count()) {
          await date.fill(startDate);
        }
        await button('Apply & Generate').click();
        await stop.waitFor();
      }
      await stop.waitFor({ state: 'hidden', timeout: WRITE_MS });
      await button(/^Save & Publish/).and(page.locator(':enabled')).first().waitFor();
    },

    /** An application with its documents, saved without the Document Studio. */
    async addApplication({ documents = ['resume', 'cover_letter'], ...position } = {}) {
      let saved;
      for (const document_type of documents) {
        saved = await service.save({ document_type, ...position });
      }
      return saved.application;
    },
    async openApplications() {
      await app.goTo(5);
      await page.getByRole('heading', { name: 'Applications', exact: true, level: 2 }).waitFor();
    },
    application: (title = 'Simulation Engineer') => page.getByRole('article', { name: title }),
    async openDetails(title) {
      await button('Details', true, app.application(title)).click();
      await page.getByRole('list', { name: 'Stages' }).waitFor();
    },
    /** Says what happened to an application, and fills in what else is given. */
    async updateStatus(what, { other, day, note } = {}) {
      await button('Update Status').first().click();
      const dialog = page.getByRole('dialog', { name: 'Update Status' });
      await app.tick(what, dialog);
      if (other) {
        await app.choose('New status', other, dialog);
      }
      if (day !== undefined) {
        await field('Day (optional)', dialog).fill(day);
      }
      if (note) {
        await field('Note (optional)', dialog).fill(note);
      }
      await button('Save Status', true, dialog).click();
      await dialog.waitFor({ state: 'hidden' });
    },
    /** How many applications a number above the list says there are. */
    countOf: (situation) =>
      button(new RegExp(`${situation}$`))
        .innerText()
        .then((text) => Number.parseInt(text, 10)),
  };
  return app;
}
