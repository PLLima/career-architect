import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import type { Digest, DigestSettings } from '../../api/digestTypes';
import { makeDigest, makeSettings, wholeCountries } from '../../test/digest';
import { renderDigest } from '../../test/renderDigest';
import { countryName, countryOptions } from '../../utils/countries';
import { keptDigestForm } from '../../utils/unsavedForms';
import { WANTED_LEVELS } from './digestMeta';

const { settings: DEFAULTS } = makeDigest();
const OWN: DigestSettings = makeSettings({
  starts_by_itself: false,
  fields: ['data', 'gone'],
  levels: ['graduate', 'regular'],
  places: [{ country: 'Brazil', regions: ['Bahia'] }, ...wholeCountries('France', 'Germany')],
  also: ['compiler'],
  never: ['sales'],
});

const dialog = () => screen.getByRole('dialog', { name: 'What You Look For' });
const inDialog = () => within(dialog());
const button = (name: string) => inDialog().getByRole('button', { name });
const group = (name: string) => within(inDialog().getByRole('group', { name }));
const choose = (list: string, answer: RegExp) =>
  fireEvent.click(group(list).getByRole('radio', { name: answer }));
const check = (name: string | RegExp) =>
  fireEvent.click(inDialog().getByRole('checkbox', { name }));
const words = (name: RegExp) => inDialog().getByRole<HTMLTextAreaElement>('textbox', { name });
const type = (name: RegExp, value: string) =>
  fireEvent.change(words(name), { target: { value } });
const addCountry = (name: string) => {
  fireEvent.click(button('Countries: Add a country'));
  fireEvent.click(screen.getByRole('option', { name }));
};

async function openSettings(digest: Digest = makeDigest()) {
  const view = await renderDigest(digest);
  const update = vi
    .spyOn(view.api, 'updateDigestSettings')
    .mockImplementation(async (settings) => makeDigest({ settings }));
  const opener = screen.getByRole('button', { name: 'What You Look For' });
  opener.focus();
  fireEvent.click(opener);
  return { ...view, update, opener };
}

describe('what a person looks for', () => {
  afterEach(() => vi.restoreAllMocks());

  it('follows the Career Database by itself, and says what that means now', async () => {
    const { update, opener } = await openSettings();
    expect(
      screen.getByText(
        'You look for internships in Machine Learning and Quantitative Finance, anywhere.',
      ),
    ).toBeInTheDocument();
    const fields = group('Fields of work');
    const follows = fields.getByRole('radio', { name: /^Follow my Career Database/ });
    expect(follows).toBeChecked();
    // A long form is read from its start.
    expect(follows).toHaveFocus();
    expect(fields.getByText('Now: Machine Learning and Quantitative Finance.')).toBeVisible();
    expect(group('Kinds of jobs').getByText('Now: internships.')).toBeVisible();
    expect(inDialog().queryByRole('checkbox', { name: 'Data' })).not.toBeInTheDocument();
    fireEvent.click(button('Save Choices'));
    await waitFor(() => expect(update).toHaveBeenCalledExactlyOnceWith(DEFAULTS));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(opener).toHaveFocus();
  });

  it('takes an own choice of everything', async () => {
    const { update } = await openSettings();
    choose('Fields of work', /^Choose myself/);
    // It starts with what counted until now.
    expect(inDialog().getByRole('checkbox', { name: /^Machine Learning/ })).toBeChecked();
    expect(inDialog().getByRole('checkbox', { name: /^Machine Learning/ })).toHaveAccessibleName(
      'Machine Learning (one of your focus areas)',
    );
    check('Data');
    check('Quantitative Finance');
    choose('Kinds of jobs', /^Choose myself/);
    check('Jobs for graduates');
    addCountry('France');
    addCountry('Brazil');
    type(/that always fit/, ' compiler \n\nsummer  analyst');
    type(/that never fit/, 'sales');
    check(/^Look for jobs once a day by itself/);
    fireEvent.click(button('Save Choices'));
    await waitFor(() =>
      expect(update).toHaveBeenCalledExactlyOnceWith(
        makeSettings({
          starts_by_itself: false,
          fields: ['machine_learning', 'data'],
          levels: ['internship', 'graduate'],
          places: wholeCountries('France', 'Brazil'),
          also: ['compiler', 'summer analyst'],
          never: ['sales'],
        }),
      ),
    );
    expect(
      await screen.findByText(
        'You look for internships and jobs for graduates in Machine Learning and Data, in France and Brazil.',
      ),
    ).toBeInTheDocument();
  });

  it('shows what was chosen before, without what is gone, and can go back', async () => {
    const { update } = await openSettings(makeDigest({ settings: OWN }));
    expect(inDialog().getByRole('checkbox', { name: 'Data' })).toBeChecked();
    expect(inDialog().getByRole('checkbox', { name: 'Regular jobs' })).toBeChecked();
    expect(words(/that never fit/)).toHaveValue('sales');
    choose('Fields of work', /^Follow my Career Database/);
    fireEvent.click(button('Save Choices'));
    await waitFor(() => expect(update).toHaveBeenCalledWith({ ...OWN, fields: null }));
  });

  it('saves nothing while a list is empty, and goes to it', async () => {
    const { update } = await openSettings(
      makeDigest({ settings: { ...OWN, fields: ['data'], also: [] } }),
    );
    check('Data');
    expect(inDialog().queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(button('Save Choices'));
    expect(inDialog().getByRole('alert')).toHaveTextContent(
      'Choose at least one field of work, or enter a word that always fits.',
    );
    expect(inDialog().getByRole('checkbox', { name: /^Machine Learning/ })).toHaveFocus();
    expect(update).not.toHaveBeenCalled();
    check('Quantitative Finance');
    expect(inDialog().queryByRole('alert')).not.toBeInTheDocument();
    // Leaving the list says it, too.
    check('Jobs for graduates');
    check('Regular jobs');
    fireEvent.blur(inDialog().getByRole('checkbox', { name: 'Regular jobs' }), {
      relatedTarget: button('Save Choices'),
    });
    expect(inDialog().getByRole('alert')).toHaveTextContent('Choose at least one kind of job.');
  });

  it('needs no field of work when there are words that always fit', async () => {
    const { update } = await openSettings(makeDigest({ settings: { ...OWN, fields: ['data'] } }));
    check('Data');
    fireEvent.click(button('Save Choices'));
    await waitFor(() => expect(update).toHaveBeenCalledWith({ ...OWN, fields: [] }));
    expect(
      await screen.findByText(
        /^You look for jobs for graduates and regular jobs whose title has one of your words, in/,
      ),
    ).toBeInTheDocument();
  });

  it('says which words cannot be used, and keeps them as they were typed', async () => {
    const { update } = await openSettings();
    type(/that always fit/, 'quant, trading');
    fireEvent.click(button('Save Choices'));
    expect(inDialog().getByRole('alert')).toHaveTextContent(/^Line 1: write each word/);
    expect(words(/that always fit/)).toHaveFocus();
    expect(words(/that always fit/)).toHaveValue('quant, trading');
    type(/that always fit/, 'quant');
    type(/that never fit/, 'Quant');
    fireEvent.click(button('Save Choices'));
    expect(inDialog().getByRole('alert')).toHaveTextContent('cannot always fit and never fit');
    expect(update).not.toHaveBeenCalled();
  });

  it('removes countries by keyboard, one after the other', async () => {
    await openSettings(makeDigest({ settings: OWN }));
    const remove = (name: string) => fireEvent.click(button(`Remove ${name}`));
    remove('France');
    expect(button('Remove Germany')).toHaveFocus();
    remove('Germany');
    expect(button('Remove Brazil')).toHaveFocus();
    expect(inDialog().getByText(/^Remote jobs, and jobs that do not say/)).toBeInTheDocument();
    remove('Brazil');
    expect(button('Countries: Add a country')).toHaveFocus();
    expect(inDialog().getByText(/^Without a country, jobs from everywhere/)).toBeInTheDocument();
  });

  it('offers no more countries than can be stored', async () => {
    const countries = countryOptions('en')
      .slice(0, 50)
      .map(({ label }) => label);
    await openSettings(makeDigest({ settings: { ...OWN, places: wholeCountries(...countries) } }));
    expect(button('Countries: Add a country')).toBeDisabled();
    expect(inDialog().getByText(/You can choose at most 50 countries\.$/)).toBeInTheDocument();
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
    const { update, unmount } = await openSettings();
    update.mockRejectedValueOnce(new ApiError('The database cannot be reached.', 503));
    type(/that never fit/, 'sales');
    addCountry('Portugal');
    fireEvent.click(button('Save Choices'));
    expect(await inDialog().findByRole('alert')).toHaveTextContent('The database cannot be reached.');
    expect(keptDigestForm()).toBe('wanted');
    unmount();
    await renderDigest();
    expect(dialog()).toHaveTextContent('Your changes from last time are back.');
    expect(words(/that never fit/)).toHaveValue('sales');
    expect(button('Remove Portugal')).toBeInTheDocument();
    act(() => button('Cancel').click());
    expect(keptDigestForm()).toBeUndefined();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('asks before Escape drops changes', async () => {
    const { update } = await openSettings();
    type(/that never fit/, 'sales');
    fireEvent.keyDown(dialog(), { key: 'Escape' });
    const question = screen.getByRole('alertdialog', { name: 'Discard your changes?' });
    fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(words(/that never fit/)).toHaveValue('sales');
    expect(update).not.toHaveBeenCalled();
  });
});
