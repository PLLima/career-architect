import { DIGEST_STATES, lookProgress } from './digest.mjs';

/** The views of the Job Digest, each opened the way a user would. */
export function makeDigestScenes({ page, button, tab, goTo, restart }) {
  const job = (number) => page.getByRole('article').nth(number);
  const dialog = (name) => page.getByRole('dialog', { name });

  /** Has the service answer with another state than usual. */
  const withState = (state) =>
    page.evaluate((patch) => {
      const answer = window.fetch;
      window.fetch = async (input, init) => {
        const response = await answer(input, init);
        if (!String(input).endsWith('/api/digest')) {
          return response;
        }
        const digest = await response.json();
        return Response.json({ ...digest, ...patch, look: { ...digest.look, ...patch.look } });
      };
    }, DIGEST_STATES[state]);

  /** Answers a request with a stream that says this; without an end, it goes on for ever. */
  const withLook = (events, ends) =>
    page.evaluate(
      ([text, isWhole]) => {
        const answer = window.fetch;
        window.fetch = (input, init) =>
          String(input).endsWith('/api/digest/look')
            ? Promise.resolve(
                new Response(
                  new ReadableStream({
                    start: (body) => {
                      body.enqueue(new TextEncoder().encode(text));
                      if (isWhole) {
                        body.close();
                      }
                    },
                  }),
                  { headers: { 'Content-Type': 'text/event-stream' } },
                ),
              )
            : answer(input, init);
      },
      [
        events.map(({ event, data }) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join(''),
        ends,
      ],
    );

  const chooseSort = async (name) => {
    await page.getByRole('combobox', { name: 'Sort by' }).click();
    await page.getByRole('option', { name, exact: true }).click();
  };

  const paste = (html) =>
    page.getByRole('textbox', { name: 'Copied page' }).evaluate((field, page_) => {
      const data = new DataTransfer();
      data.setData('text/html', page_);
      data.setData('text/plain', 'Simulation Intern, Acme Aerospace Research');
      field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }));
    }, html);

  const open = async (state) => {
    if (state) {
      await withState(state);
    }
    await goTo(6);
    await page.getByRole('region', { name: 'Look for jobs' }).waitFor();
  };

  const scenes = {
    digest: () => open(),
    // Before anything was asked of any site.
    digestFirst: () => open('first'),
    // Nobody knows yet what to look for.
    digestNoWish: () => open('noWish'),
    // By itself, because it is the first time on a day.
    digestLooking: async () => {
      await withLook([lookProgress], false);
      await open('due');
      await page.getByText('841 of 1,212 lists read').waitFor();
    },
    digestElsewhere: () => open('elsewhere'),
    digestNoJobs: () => open('noJobs'),
    // It ended with an error, and can go on.
    digestLookFailed: async () => {
      await withLook(
        [
          lookProgress,
          {
            event: 'error',
            data: { message: 'The connection to the database was lost. What was read is kept.' },
          },
        ],
        true,
      );
      await open('unfinished');
      await button('Go On', true).click();
      await page.getByRole('alert').waitFor();
    },
    digestNotLoaded: async () => {
      await page.evaluate(() => {
        const answer = window.fetch;
        window.fetch = (input, init) =>
          String(input).endsWith('/api/digest')
            ? Promise.resolve(
                Response.json(
                  { detail: 'The database cannot be reached. Check your internet connection.' },
                  { status: 503 },
                ),
              )
            : answer(input, init);
      });
      await goTo(6);
      await page.getByRole('alert').waitFor();
    },
    // The job with the longest title, all its places, its terms and what its fit is made of.
    digestDetails: async () => {
      await open();
      await button('27 more places').click();
      await job(1).getByRole('button', { name: 'Details' }).click();
      await page.getByRole('heading', { name: 'Tools and skills' }).waitFor();
    },
    // One line that offers to undo it, and what could not be added.
    digestPutAside: async () => {
      await open();
      await job(2).getByRole('button', { name: 'Not for Me' }).click();
      await button('Undo', true).waitFor();
      await job(4).getByRole('button', { name: 'Details' }).click();
      await job(4).getByRole('button', { name: 'Add to Applications' }).click();
      await page.getByRole('alert').waitFor();
    },
    digestClosed: async () => {
      await open();
      await button(/Closed$/).click();
      await page.getByText(/are deleted 60 days after/).waitFor();
    },
    digestFilters: async () => {
      await open();
      await button('More filters').click();
    },
    digestPosting: async () => {
      await open();
      await job(1).getByRole('button', { name: 'Read the Posting' }).click();
      await page.getByText('What you would do').waitFor();
    },
    digestPostingText: async () => {
      await open();
      await job(1).getByRole('button', { name: 'Read the Posting' }).click();
      await page.getByRole('tab', { name: 'Original Text' }).click();
      await page.getByText(/You will build and prove/).first().waitFor();
    },
    // What the list of a job does not say, and an application needs.
    digestIncomplete: async () => {
      await open();
      await job(3).getByRole('button', { name: 'Details' }).click();
      await job(3).getByRole('button', { name: 'Add to Applications' }).click();
      await button('Add Application').click();
      await page.getByRole('alert').nth(1).waitFor();
    },
    // From the line of what is hidden to where it can be changed.
    digestHidden: async () => {
      await open();
      await button(/^Pay 7/).click();
      await page.getByRole('textbox', { name: 'Amount' }).waitFor();
    },
    digestWanted: async () => {
      await open();
      await tab('What You Look For').click();
      await page.getByRole('form', { name: 'What You Look For' }).waitFor();
    },
    // Every own choice, with as many countries as somebody may want.
    digestWantedOwn: async () => {
      await open('manyWishes');
      await tab('What You Look For').click();
      await button('Remove Australia').scrollIntoViewIfNeeded();
    },
    // One chapter after the other, or found by name.
    digestWantedSearch: async () => {
      await scenes.digestWanted();
      await page
        .getByRole('group', { name: 'Fields of work', exact: true })
        .getByRole('radio', { name: /^Choose myself/ })
        .check();
      await page.getByRole('searchbox', { name: 'Search fields of work' }).fill('engineering');
    },
    digestWantedRegions: async () => {
      await scenes.digestWantedOwn();
      await button('Regions of France: Add a region').click();
      await page.getByRole('listbox').waitFor();
    },
    // Everything that few people need.
    digestWantedMore: async () => {
      await scenes.digestWantedOwn();
      await page.getByRole('textbox', { name: 'Companies never to show' }).scrollIntoViewIfNeeded();
    },
    digestWantedErrors: async () => {
      await scenes.digestWanted();
      const levels = page.getByRole('group', { name: 'Kinds of jobs', exact: true });
      await levels.getByRole('radio', { name: /^Choose myself/ }).check();
      await page.getByRole('checkbox', { name: 'Internships' }).uncheck();
      await page.getByRole('checkbox', { name: 'Jobs for graduates' }).uncheck();
      await page.getByLabel('Words that always fit').fill('---');
      await button(/^More/).click();
      await page.getByRole('textbox', { name: 'Amount' }).fill('1,200');
      await page.getByRole('textbox', { name: 'First month' }).fill('spring');
      await page.getByRole('textbox', { name: 'At least' }).fill('6');
      await page.getByRole('textbox', { name: 'At most' }).fill('4');
      await button('Save Choices').click();
      await page.getByRole('alert').nth(4).waitFor();
    },
    digestWantedDiscard: async () => {
      await scenes.digestWanted();
      await page.getByRole('checkbox', { name: 'Hybrid' }).check();
      await button('Discard Changes').click();
      await page.getByRole('alertdialog').waitFor();
    },
    digestLists: async () => {
      await open();
      await button('Where and When to Look').click();
      await button(/^Added by you/).click();
    },
    // One chapter of a sector with its pages, and a switch for many lists that can be undone.
    digestSector: async () => {
      await scenes.digestLists();
      await button(/^Health and care/).click();
      await page.getByLabel('Use the lists of Education').click();
      await button('Undo', true).waitFor();
    },
    // The jobs that were left out of the lists, the longest list of them, too.
    digestLeftOut: async () => {
      await scenes.digestLists();
      await chooseSort('Name');
      await button('3 jobs left out here').first().click();
      await button('25 jobs left out here').first().click();
      await page.getByText(/There can be more than these 25/).scrollIntoViewIfNeeded();
    },
    digestListFilters: async () => {
      await scenes.digestLists();
      await page.getByRole('searchbox', { name: 'Search' }).fill('nothing like it');
      await page.getByText('No lists match').waitFor();
    },
    digestListAgain: async () => {
      await scenes.digestLists();
      await button(/With a problem$/).click();
      await button('Check Again').first().click();
      await page.getByRole('alert').waitFor();
    },
    digestListAdd: async () => {
      await scenes.digestLists();
      await button('Add a List').click();
      await page.getByLabel('Web address').fill('https://careers.example/other');
      await button('Check This List').click();
      await page.getByRole('alert').waitFor();
    },
    digestListCheck: async () => {
      await scenes.digestListAdd();
      await page
        .getByLabel('Web address')
        .fill('https://careers.example/en/jobs/search?q=engineer');
      await button('Check This List').click();
      await button('Add List', true).waitFor();
    },
    digestListRemove: async () => {
      await scenes.digestLists();
      await button(/^Remove/).first().click();
      await page.getByRole('alertdialog').waitFor();
    },
    digestSearches: async () => {
      await open();
      await tab('Searches to Open Yourself').click();
      await page.getByRole('article').first().waitFor();
    },
    // Hundreds of sites, by sector and as one list.
    digestAllSites: async () => {
      await scenes.digestSearches();
      await button(/All sites$/).click();
    },
    digestSiteList: async () => {
      await scenes.digestAllSites();
      await chooseSort('Name');
    },
    digestPaste: async () => {
      await scenes.digestSearches();
      await button('Paste a Copied Page').click();
      await paste('<a href="https://example-network.example/jobs/1">Simulation Intern</a>');
      await button('Find Jobs').click();
      await button('Show 14 New Jobs').waitFor();
    },
    digestPasteText: async () => {
      await scenes.digestSearches();
      await button('Paste a Copied Page').click();
      await paste('');
      await page.getByRole('alert').waitFor();
    },
    // Left without saving, and open again with what was typed.
    digestRestored: async () => {
      await scenes.digestWanted();
      await page.getByLabel('Words that never fit').fill('sales');
      await restart();
      await page.getByTestId('unsaved-digest').waitFor();
      await button('Open Job Digest').click();
      await page.getByText('Your changes from last time are back.').waitFor();
    },
  };
  return scenes;
}
