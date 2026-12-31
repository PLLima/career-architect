import { act, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import type { Digest, DigestSettings } from '../../api/digestTypes';
import { makeDigest, makeSettings, wholeCountries } from '../../test/digest';
import { renderDigest } from '../../test/renderDigest';
import { countryName, countryOptions } from '../../utils/countries';
import { keptDigestForms } from '../../utils/unsavedForms';
import { DIGEST_DRAFT_KEY } from '../../utils/workKeys';
import { WANTED_LEVELS } from './digestMeta';

const DEFAULTS = makeSettings();
const OWN: DigestSettings = makeSettings({
  fields: ['data', 'gone'],
  levels: ['graduate', 'regular'],
  places: [{ country: 'Brazil', regions: ['Bahia'] }, ...wholeCountries('France', 'Germany')],
  also: ['compiler'],
  never: ['sales'],
});

const form = () => screen.getByRole('form', { name: 'What You Look For' });
const inForm = () => within(form());
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const group = (name: string) => within(inForm().getByRole('group', { name }));
const choose = (list: string, answer: RegExp) =>
  fireEvent.click(group(list).getByRole('radio', { name: answer }));
const check = (name: string | RegExp) =>
  fireEvent.click(inForm().getByRole('checkbox', { name }));
const field = (name: string) => inForm().getByRole<HTMLInputElement>('textbox', { name });
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
/** Types a word as a person does, and ends it with Enter. */
const enter = (name: string, value: string) => {
  type(name, value);
  fireEvent.keyDown(field(name), { key: 'Enter' });
};
const pills = (name: string) =>
  within(inForm().getByRole('list', { name: `Entered: ${name}` }))
    .getAllByRole('button')
    .map(({ textContent }) => textContent);
const pick = (list: string | RegExp, name: string) => {
  fireEvent.click(button(list));
  fireEvent.click(screen.getByRole('option', { name }));
};
const save = () => fireEvent.click(button('Save Choices'));
const openMore = () => fireEvent.click(button(/^More/));

async function openForm(digest: Digest = makeDigest()) {
  const view = await renderDigest(digest);
  const update = vi
    .spyOn(view.api, 'updateDigestSettings')
    .mockImplementation(async (settings) => makeDigest({ settings }));
  const fetchRegions = vi.spyOn(view.api, 'fetchRegions').mockResolvedValue(['Bahia', 'Occitanie']);
  fireEvent.click(screen.getByRole('tab', { name: 'What You Look For' }));
  await screen.findByRole('form');
  return { ...view, update, fetchRegions };
}

describe('what a person looks for', () => {
  afterEach(() => vi.restoreAllMocks());

  it('follows the Career Database by itself, and says what that means now', async () => {
    const { update } = await openForm();
    expect(
      screen.getByText(
        'You look for internships in Machine Learning and Quantitative Finance, anywhere.',
      ),
    ).toBeInTheDocument();
    const fields = group('Fields of work');
    expect(fields.getByRole('radio', { name: /^Follow my Career Database/ })).toBeChecked();
    expect(fields.getByText('Now: Machine Learning and Quantitative Finance.')).toBeVisible();
    expect(group('Kinds of jobs').getByText('Now: internships.')).toBeVisible();
    expect(inForm().queryByRole('checkbox', { name: 'Data' })).not.toBeInTheDocument();
    // What a job does not say never hides it, which nobody could guess.
    expect(inForm().getByText(/it stays on the list with a note/)).toBeVisible();
    expect(screen.getByText('Everything is saved.')).toBeVisible();
    save();
    await waitFor(() => expect(update).toHaveBeenCalledExactlyOnceWith(DEFAULTS));
  });

  it('takes an own choice of everything', async () => {
    const { update } = await openForm();
    choose('Fields of work', /^Choose myself/);
    // It starts with what counted until now, in chapters that are open where something is chosen.
    expect(
      inForm().getByRole('checkbox', { name: 'Machine Learning (one of your focus areas)' }),
    ).toBeChecked();
    expect(button('Computers and Data Machine Learning')).toHaveAttribute('aria-expanded', 'true');
    check('Data');
    expect(button('Computers and Data Machine Learning and Data')).toBeVisible();
    check('Quantitative Finance');
    choose('Kinds of jobs', /^Choose myself/);
    check('Jobs for graduates');
    pick('Countries: Add a country', 'France');
    pick('Countries: Add a country', 'Brazil');
    await waitFor(() => expect(button('Regions of Brazil: Add a region')).toBeEnabled());
    pick('Regions of Brazil: Add a region', 'Bahia');
    check('Remote');
    fireEvent.click(inForm().getByRole('combobox', { name: 'Posted' }));
    fireEvent.click(screen.getByRole('option', { name: 'In the last 7 days' }));
    enter('Words that always fit', ' compiler ');
    enter('Words that always fit', 'summer  analyst');
    // A word that nobody ended counts, too.
    type('Words that never fit', 'sales');
    save();
    await waitFor(() =>
      expect(update).toHaveBeenCalledExactlyOnceWith(
        makeSettings({
          fields: ['machine_learning', 'data'],
          levels: ['internship', 'graduate'],
          places: [
            { country: 'France', regions: [] },
            { country: 'Brazil', regions: ['Bahia'] },
          ],
          workplaces: ['remote'],
          posted_within: 7,
          also: ['compiler', 'summer analyst'],
          never: ['sales'],
        }),
      ),
    );
    expect(
      await screen.findByText(
        'You look for internships and jobs for graduates in Machine Learning and Data, in France and Brazil (Bahia).',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Everything is saved.')).toBeVisible();
    expect(keptDigestForms()).toEqual([]);
  });

  it('takes what only some people need', async () => {
    const { update } = await openForm();
    openMore();
    check('Fixed-term');
    check('Full-time');
    type('Amount', '1200');
    pick('Currency: Choose', 'EUR Euro');
    fireEvent.click(inForm().getByRole('combobox', { name: 'Period' }));
    fireEvent.click(screen.getByRole('option', { name: 'a month' }));
    type('First month', '3/2027');
    type('At most', '6');
    type('Most years that a job asks for', '0');
    check(/^Leave out jobs that ask for a language/);
    check(/^Leave out jobs that are only for citizens/);
    enter('Companies never to show', 'Acme, Beta Trading');
    save();
    await waitFor(() =>
      expect(update).toHaveBeenCalledExactlyOnceWith(
        makeSettings({
          contracts: ['fixed_term'],
          hours: ['full_time'],
          pay: { amount: 1200, currency: 'EUR', per: 'month' },
          starts: { first: '2027-03', last: '' },
          lasts: { least: 1, most: 6 },
          experience: 0,
          only_my_languages: true,
          needs_permit: true,
          not_at: ['Acme', 'Beta Trading'],
        }),
      ),
    );
    expect(await screen.findByRole('button', { name: /^More \(9 in use\)/ })).toBeVisible();
  });

  it('says what is wrong with a number, a month and a list, and saves nothing', async () => {
    const { update } = await openForm();
    openMore();
    type('Amount', '1,200');
    type('First month', '2027-06');
    type('Last month', '2027-03');
    type('At least', '6');
    type('At most', '4');
    type('Most years that a job asks for', '41');
    save();
    expect(inForm().getAllByRole('alert').map(({ textContent }) => textContent)).toEqual([
      'Enter a whole number without commas or points, such as 1200.',
      'Choose the currency.',
      'Choose the period.',
      'This is before the first month.',
      'This is less than the shortest duration.',
      'Enter a whole number from 0 to 40.',
    ]);
    expect(field('Amount')).toHaveFocus();
    expect(field('Amount')).toHaveValue('1,200');
    // What is wrong never goes out of sight.
    openMore();
    expect(field('Amount')).toBeVisible();
    expect(update).not.toHaveBeenCalled();
  });

  it('shows what was chosen before, without what is gone, and can go back', async () => {
    const { update } = await openForm(makeDigest({ settings: OWN }));
    expect(inForm().getByRole('checkbox', { name: 'Data' })).toBeChecked();
    expect(inForm().getByRole('checkbox', { name: 'Regular jobs' })).toBeChecked();
    expect(pills('Words that never fit')).toEqual(['sales']);
    choose('Fields of work', /^Follow my Career Database/);
    save();
    await waitFor(() => expect(update).toHaveBeenCalledWith({ ...OWN, fields: null }));
  });

  it('saves nothing while a list is empty, and goes to it', async () => {
    const { update } = await openForm(
      makeDigest({ settings: { ...OWN, fields: ['data'], also: [] } }),
    );
    check('Data');
    expect(inForm().queryByRole('alert')).not.toBeInTheDocument();
    save();
    expect(inForm().getByRole('alert')).toHaveTextContent(
      'Choose at least one field of work, or enter a word that always fits.',
    );
    expect(inForm().getByRole('checkbox', { name: 'Data' })).not.toHaveFocus();
    expect(group('Fields of work: your choice').getAllByRole('button')[0]).toHaveFocus();
    expect(update).not.toHaveBeenCalled();
    check('Data');
    expect(inForm().queryByRole('alert')).not.toBeInTheDocument();
    // Leaving the list says it, too.
    check('Jobs for graduates');
    check('Regular jobs');
    fireEvent.blur(inForm().getByRole('checkbox', { name: 'Regular jobs' }), {
      relatedTarget: button('Save Choices'),
    });
    expect(inForm().getByRole('alert')).toHaveTextContent('Choose at least one kind of job.');
  });

  it('needs no field of work when there are words that always fit', async () => {
    const { update } = await openForm(makeDigest({ settings: { ...OWN, fields: ['data'] } }));
    check('Data');
    save();
    await waitFor(() => expect(update).toHaveBeenCalledWith({ ...OWN, fields: [] }));
    expect(
      await screen.findByText(
        /^You look for jobs for graduates and regular jobs whose title has one of your words, in/,
      ),
    ).toBeInTheDocument();
  });

  it('finds a field by its name or its chapter among many', async () => {
    const many = Array.from({ length: 14 }, (_, index) => ({
      key: `f-${index}`,
      name: `Field ${index}`,
      chapter: index < 7 ? 'Health and Care' : 'Law',
      from: 'extra' as const,
    }));
    await openForm(
      makeDigest({
        settings: makeSettings({ fields: ['own'] }),
        fields: [...many, { key: 'own', name: 'Compilers', chapter: '', from: 'focus_area' }],
      }),
    );
    // What the person brings stands first.
    const chapters = group('Fields of work').getAllByRole('heading', { level: 4 });
    expect(chapters.map(({ textContent }) => textContent)).toEqual([
      'Your focus areasCompilers',
      'Health and Care7 fields',
      'Law7 fields',
    ]);
    fireEvent.click(button('Law 7 fields'));
    expect(inForm().getByRole('checkbox', { name: 'Field 9' })).toBeVisible();
    fireEvent.click(button('Law 7 fields'));
    expect(inForm().queryByRole('checkbox', { name: 'Field 9' })).not.toBeInTheDocument();
    const search = inForm().getByRole('searchbox', { name: 'Search fields of work' });
    fireEvent.change(search, { target: { value: 'health' } });
    expect(inForm().getByRole('checkbox', { name: 'Field 3' })).toBeVisible();
    fireEvent.change(search, { target: { value: 'field 12' } });
    check('Field 12');
    fireEvent.change(search, { target: { value: 'welder' } });
    expect(inForm().getByText(/^No field has this name\./)).toBeVisible();
    // Enter searches, and saves nothing.
    expect(fireEvent.keyDown(search, { key: 'Enter' })).toBe(false);
    fireEvent.change(search, { target: { value: '' } });
    expect(button('Law Field 12')).toBeVisible();
  });

  it('removes countries by keyboard, one after the other', async () => {
    await openForm(makeDigest({ settings: OWN }));
    const remove = (name: string) => fireEvent.click(button(`Remove ${name}`));
    remove('France');
    expect(button('Remove Germany')).toHaveFocus();
    remove('Germany');
    expect(button('Remove Brazil')).toHaveFocus();
    expect(inForm().getByText(/^A job that does not say where it is stays/)).toBeInTheDocument();
    remove('Brazil');
    expect(button('Countries: Add a country')).toHaveFocus();
    expect(inForm().getByText(/^Without a country, jobs from everywhere/)).toBeInTheDocument();
  });

  it('takes some regions of a country next to a whole one', async () => {
    const { fetchRegions } = await openForm(makeDigest({ settings: OWN }));
    const brazil = within(screen.getByText('Brazil').closest('li') as HTMLElement);
    expect(brazil.getByText(': only in')).toBeVisible();
    pick(/^Regions of Brazil/, 'Occitanie');
    // Nothing is left to add.
    expect(button(/^Regions of Brazil/)).toBeDisabled();
    fireEvent.click(button('Remove Bahia, Brazil'));
    expect(button('Remove Occitanie, Brazil')).toHaveFocus();
    fireEvent.click(button('Remove Occitanie, Brazil'));
    expect(button(/^Regions of Brazil/)).toHaveFocus();
    expect(brazil.getByText(': the whole country')).toBeVisible();
    // Each country is asked for once.
    expect(fetchRegions.mock.calls).toEqual([['Brazil'], ['France'], ['Germany']]);
  });

  it('keeps the chosen regions when the others cannot be loaded, and tries again', async () => {
    const view = await renderDigest(makeDigest({ settings: OWN }));
    const fetchRegions = vi
      .spyOn(view.api, 'fetchRegions')
      .mockImplementation(async (country) => {
        if (country === 'Germany') {
          return [];
        }
        throw new ApiError('No', 503);
      });
    fireEvent.click(screen.getByRole('tab', { name: 'What You Look For' }));
    expect(await screen.findAllByText(/^The regions could not be loaded/)).toHaveLength(2);
    expect(button('Remove Bahia, Brazil')).toBeVisible();
    // A country without regions offers none.
    expect(screen.queryByRole('button', { name: /^Regions of Germany/ })).not.toBeInTheDocument();
    fetchRegions.mockResolvedValue(['Bahia', 'Acre']);
    fireEvent.click(screen.getAllByRole('button', { name: 'Try Again' })[0]);
    expect(await screen.findByRole('button', { name: /^Regions of Brazil/ })).toBeVisible();
  });

  it('offers no more countries than can be stored', async () => {
    const countries = countryOptions('en')
      .slice(0, 50)
      .map(({ label }) => label);
    await openForm(makeDigest({ settings: { ...OWN, places: wholeCountries(...countries) } }));
    expect(button('Countries: Add a country')).toBeDisabled();
    expect(inForm().getByText(/You can choose at most 50 countries\.$/)).toBeInTheDocument();
    fireEvent.click(button(`Remove ${countries[0]}`));
    expect(button('Countries: Add a country')).toBeEnabled();
  });

  it('names a few of many countries', async () => {
    const countries = ['FR', 'DE', 'BR', 'PT', 'ES', 'IT'].map(countryName);
    await renderDigest(
      makeDigest({
        settings: {
          ...OWN,
          places: wholeCountries(...countries),
          levels: [...WANTED_LEVELS],
        },
      }),
    );
    expect(
      screen.getByText(
        'You look for jobs of every kind in Data and gone, in France, Germany, Brazil, and 3 more.',
      ),
    ).toBeInTheDocument();
  });

  it('keeps what was typed when saving fails and when the app ends', async () => {
    const { update, unmount } = await openForm();
    update.mockRejectedValueOnce(new ApiError('The database cannot be reached.', 503));
    type('Words that never fit', 'sales');
    pick('Countries: Add a country', 'Portugal');
    save();
    expect(await screen.findByRole('alert')).toHaveTextContent('The database cannot be reached.');
    expect(keptDigestForms()).toEqual(['wanted']);
    unmount();
    await renderDigest();
    // The form that waits is what the Job Digest opens with.
    expect(form()).toHaveTextContent(
      'Your changes from last time are back. Save them, or select Discard Changes to drop them.',
    );
    expect(field('Words that never fit')).toHaveValue('sales');
    expect(button('Remove Portugal')).toBeInTheDocument();
    fireEvent.click(button('Discard Changes'));
    const question = screen.getByRole('alertdialog', { name: 'Discard your changes?' });
    act(() => within(question).getByRole('button', { name: 'Discard' }).click());
    expect(keptDigestForms()).toEqual([]);
    expect(field('Words that never fit')).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Discard Changes' })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Your changes from last time/)).not.toBeInTheDocument();
    await waitFor(() => expect(button('Save Choices')).toHaveFocus());
  });

  it('asks before it drops changes, and reminds of them elsewhere', async () => {
    const { update } = await openForm();
    enter('Words that never fit', 'sales');
    fireEvent.click(button('Discard Changes'));
    const question = screen.getByRole('alertdialog', { name: 'Discard your changes?' });
    fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(pills('Words that never fit')).toEqual(['sales']);
    fireEvent.click(screen.getByRole('tab', { name: 'Found Jobs' }));
    expect(screen.getByText(/^You changed what you look for, but did not save it/)).toBeVisible();
    fireEvent.click(button('Go to the Changes'));
    expect(pills('Words that never fit')).toEqual(['sales']);
    save();
    await waitFor(() => expect(update).toHaveBeenCalledOnce());
    await screen.findByText('Everything is saved.');
    fireEvent.click(screen.getByRole('tab', { name: 'Found Jobs' }));
    expect(screen.queryByText(/^You changed what you look for/)).not.toBeInTheDocument();
  });

  it('keeps what is changed while it is saved', async () => {
    const { update } = await openForm();
    let answer: (digest: Digest) => void = () => {};
    update.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    check('Remote');
    save();
    expect(button('Saving...')).toHaveAttribute('aria-disabled', 'true');
    // Pressing it once more sends nothing.
    fireEvent.click(button('Saving...'));
    check('Hybrid');
    await act(async () => answer(makeDigest({ settings: makeSettings({ workplaces: ['remote'] }) })));
    expect(update).toHaveBeenCalledOnce();
    expect(inForm().getByRole('checkbox', { name: 'Hybrid' })).toBeChecked();
    expect(screen.getByText('Your changes are not saved yet.')).toBeVisible();
    expect(keptDigestForms()).toEqual(['wanted']);
  });

  it('brings the rest of an earlier form back, and ignores what cannot be shown', async () => {
    const keep = (draft: object) =>
      window.localStorage.setItem(
        DIGEST_DRAFT_KEY,
        JSON.stringify({ kind: 'wanted', id: '', draft }),
      );
    keep({ followsLevels: false, levels: ['graduate'], countries: ['France'], never: 'sales' });
    const { unmount } = await renderDigest();
    expect(inForm().getByRole('checkbox', { name: 'Jobs for graduates' })).toBeChecked();
    unmount();
    keep({ places: [{ country: 'France' }] });
    await renderDigest();
    expect(screen.queryByRole('form')).toBeInTheDocument();
    expect(inForm().queryByRole('list', { name: 'Chosen countries' })).not.toBeInTheDocument();
    expect(keptDigestForms()).toEqual([]);
  });
});

describe('words that are entered', () => {
  afterEach(() => vi.restoreAllMocks());
  const NAME = 'Words that always fit';

  it('become pills at Enter, at a comma and on leaving the field', async () => {
    await openForm();
    enter(NAME, 'quant');
    type(NAME, 'risk,');
    type(NAME, 'trading desk');
    fireEvent.blur(field(NAME));
    expect(pills(NAME)).toEqual(['quant', 'risk', 'trading desk']);
    expect(field(NAME)).toHaveValue('');
    // While a word is composed, Enter ends only that.
    type(NAME, '機械');
    const composing = createEvent.keyDown(field(NAME), { key: 'Enter', isComposing: true });
    fireEvent(field(NAME), composing);
    expect(field(NAME)).toHaveValue('機械');
  });

  it('are read from a pasted list, line by line', async () => {
    await openForm();
    const paste = (text: string) =>
      fireEvent.paste(field(NAME), { clipboardData: { getData: () => text } });
    paste('quant\nrisk\r\n---\n');
    expect(pills(NAME)).toEqual(['quant', 'risk']);
    expect(field(NAME)).toHaveValue('---');
    expect(inForm().getByRole('alert')).toHaveTextContent('“---” has no letters or numbers.');
    // One word is pasted as the system does it.
    expect(paste('trading')).toBe(true);
  });

  it('stay as they were typed while something is wrong with them', async () => {
    const { update } = await openForm(makeDigest({ settings: OWN }));
    enter(NAME, 'Sales');
    expect(inForm().getByRole('alert')).toHaveTextContent(
      '“Sales” is one of the words that never fit. Remove it there first.',
    );
    expect(field(NAME)).toHaveValue('Sales');
    expect(field(NAME)).toHaveAccessibleDescription(/Remove it there first/);
    save();
    expect(field(NAME)).toHaveFocus();
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(button('Remove sales'));
    expect(inForm().queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.keyDown(field(NAME), { key: 'Enter' });
    expect(pills(NAME)).toEqual(['compiler', 'Sales']);
  });

  it('keep what is right after a wrong one', async () => {
    await openForm();
    type(NAME, '---, quant, ri');
    expect(pills(NAME)).toEqual(['quant']);
    expect(field(NAME)).toHaveValue('---, ri');
  });

  it('are removed one after the other, and the field gets the focus last', async () => {
    await openForm();
    enter(NAME, 'quant, risk');
    fireEvent.click(button('Remove quant'));
    expect(button('Remove risk')).toHaveFocus();
    fireEvent.click(button('Remove risk'));
    expect(field(NAME)).toHaveFocus();
    // Pressing next to the field is meant for it.
    act(() => field(NAME).blur());
    fireEvent.click(field(NAME).parentElement as HTMLElement);
    expect(field(NAME)).toHaveFocus();
  });
});
