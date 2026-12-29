import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';
import type { StartingResume } from './api/types';
import { createMockApi } from './test/mockStudioApi';
import { chooseCountry, chooseOption } from './test/selectMenu';
import { restoreStudio } from './utils/unsavedDocuments';
import { UNSAVED_DOCUMENTS_KEY } from './utils/workKeys';

const RESUMES: StartingResume[] = [
  {
    id: '6b3000000000000000000001',
    role: 'Data Engineer',
    company: 'Globex',
    language: 'en',
    saved_at: '2026-12-01T12:00:00+00:00',
    outcome: 'interview',
    removed: 2,
  },
  {
    id: '6b3000000000000000000002',
    role: 'Robotics Engineer',
    company: 'unknown-company',
    language: 'fr',
    saved_at: '?',
    outcome: 'rejected',
    removed: 1,
  },
];
const GONE = 'The resume you chose to start from was deleted.';

const fill = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const menu = () => screen.findByRole('button', { name: /^Entries: / });
const noMenu = () => expect(screen.queryByRole('button', { name: /^Entries: / })).toBeNull();

async function openStudio(resumes = RESUMES) {
  const api = createMockApi();
  const read = vi.spyOn(api, 'fetchStartingResumes').mockResolvedValue({ resumes });
  const run = vi.spyOn(api, 'streamPipeline').mockImplementation(async (_request, onEvent) => {
    // A run is never over before the view shows it: its end asks for the resumes again.
    await new Promise((resolve) => setTimeout(resolve, 20));
    onEvent({ event: 'error', data: { message: GONE } });
  });
  render(<App api={api} initialView="studio" />);
  await waitFor(() => expect(read).toHaveBeenCalled());
  return { read, run };
}

function describePosition() {
  fill(/Job Title/, 'Data Scientist');
  fill(/^Company/, 'Acme');
  chooseCountry('France');
  fill(/Job Description/, 'Python.');
}

describe('starting from an earlier resume', () => {
  it('lets AI choose the entries unless somebody chooses a resume', async () => {
    const { run } = await openStudio();
    expect(await menu()).toHaveAccessibleName('Entries: Let AI choose the entries');
    describePosition();
    await press('Generate Resume');
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(run.mock.calls[0][0]).not.toHaveProperty('start_from_resume');
  });

  it('says what each resume was for, when, and how far it got', async () => {
    await openStudio();
    fireEvent.click(await menu());
    const options = within(screen.getByRole('listbox')).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'Let AI choose the entries',
      'Data Engineer at GlobexDecember 1, 2026 • English • Led to an interview • 2 entries deleted since',
      'Robotics EngineerFrench • Rejected after document review • 1 entry deleted since',
    ]);
    // Its result finds a resume, and its ID does not.
    const search = screen.getByRole('combobox', { name: 'Search earlier resumes' });
    fireEvent.change(search, { target: { value: 'interview' } });
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(1);
    fireEvent.change(search, { target: { value: '6b3' } });
    expect(screen.getByText('No matches')).toBeVisible();
  });

  it('writes from the chosen resume, and says so when it is gone', async () => {
    const { read, run } = await openStudio();
    describePosition();
    chooseOption(await menu(), /^Data Engineer at Globex/);
    expect(await menu()).toHaveAccessibleName('Entries: Data Engineer at Globex');
    expect(await menu()).toHaveAccessibleDescription(
      'December 1, 2026 • English • Led to an interview • 2 entries deleted since. The new ' +
        'resume shows the same entries with their current texts, and AI writes its summary for ' +
        'this position.',
    );
    read.mockResolvedValue({ resumes: [] });
    await press('Generate Resume');
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(run.mock.calls[0][0]).toMatchObject({
      strategy: 'targeted_resume',
      start_from_resume: RESUMES[0].id,
    });
    expect(await screen.findByText(GONE)).toBeVisible();
    // It stays shown until something else is chosen.
    chooseOption(await menu(), 'Let AI choose the entries');
    await waitFor(noMenu, { timeout: 4000 });
  });

  it('asks for the best order once the position is typed', async () => {
    const { read } = await openStudio();
    const before = read.mock.calls.length;
    describePosition();
    await waitFor(() =>
      expect(read).toHaveBeenLastCalledWith(
        expect.objectContaining({ role: 'Data Scientist', company: 'Acme', country: 'France' }),
        expect.any(AbortSignal),
      ),
    );
    expect(read.mock.calls.length).toBe(before + 1);
  });

  it('is offered for a resume for a position only', async () => {
    const { run } = await openStudio();
    describePosition();
    chooseOption(await menu(), /^Data Engineer/);
    await press('Cover Letter');
    await menu();
    await press('Resume');
    noMenu();
    await press('Generate Cover Letter');
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    expect(run.mock.calls[0][0]).not.toHaveProperty('start_from_resume');
    await press(/^Networking Handout/);
    noMenu();
    await press('Baseline CVs');
    noMenu();
  });

  it('offers nothing when there is no earlier resume', async () => {
    await openStudio([]);
    noMenu();
  });

  it('is cleared with the other details, and comes back with them', async () => {
    await openStudio();
    chooseOption(await menu(), /^Robotics Engineer/);
    await press(/^Clear all job details/);
    expect(await menu()).toHaveAccessibleName('Entries: Let AI choose the entries');
    await press(/^Undo/);
    expect(await menu()).toHaveAccessibleName('Entries: Robotics Engineer');
  });

  it('is kept until the documents are written, and read with care', async () => {
    await openStudio();
    chooseOption(await menu(), /^Data Engineer/);
    await waitFor(() => expect(localStorage.getItem(UNSAVED_DOCUMENTS_KEY)).toContain('Globex'));
    cleanup();
    await openStudio([]);
    expect(await menu()).toHaveAccessibleName('Entries: Data Engineer at Globex');

    const [good] = RESUMES;
    for (const [stored, expected] of [
      [good, good],
      [{ ...good, more: 1 }, good],
      ['x', undefined],
      [{ ...good, id: '../x' }, undefined],
      [{ ...good, id: 3 }, undefined],
      [{ ...good, outcome: 'toString' }, undefined],
      [{ ...good, removed: '2' }, undefined],
      [{ ...good, role: null }, undefined],
    ]) {
      const kept = { form: { startFrom: stored }, workspaces: {} };
      localStorage.setItem(UNSAVED_DOCUMENTS_KEY, JSON.stringify(kept));
      expect(restoreStudio().form.startFrom).toEqual(expected);
    }
  });
});
