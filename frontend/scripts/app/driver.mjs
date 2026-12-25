/** What a test does with the app, in the words of the manual tests. */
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
    async expect(what, read, expected) {
      const deadline = Date.now() + WAIT_MS;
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

    /** Opens the app as if it was just installed. */
    async open() {
      await page.setViewportSize(WINDOW);
      // A page without the app, which would keep its unsaved work again while it leaves.
      await page.goto(`${address}/nothing`);
      await page.evaluate(() => {
        localStorage.clear();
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
    goTo: (view) => page.keyboard.press(`Alt+${view}`),
    async openSection(name) {
      await app.goTo(3);
      await button(name, false, page.getByRole('navigation', { name: 'Database sections' })).click();
    },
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
    confirm: (label) => button(label, true, page.getByRole('alertdialog')).click(),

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
