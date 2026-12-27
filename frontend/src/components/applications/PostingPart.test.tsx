import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Application } from '../../api/applicationTypes';
import type { StudioApiClient } from '../../api/client';
import { useEnglishTexts } from '../../hooks/useEnglishTexts';
import { useMatchChecks } from '../../hooks/useMatchChecks';
import { makeApplication, makeBrief, makeMatch } from '../../test/applications';
import { accessibilityProblems } from '../../test/axe';
import { createMockApi } from '../../test/mockStudioApi';
import { announcementRegion } from '../../utils/announce';
import { ApplicationsView } from './ApplicationsView';

const MODEL = { provider: 'gemini', geminiTier: 'free' } as const;
const HANDLERS = { onWriteDocument: vi.fn(), onOpenStudio: vi.fn(), onCountChange: vi.fn() };
const { posting: POSTING } = makeApplication();
const OUTDATED = makeApplication({
  posting: { ...POSTING, is_brief_outdated: true },
  match: makeMatch(),
});

/** The view with the requests that go on when it is left, as in the app. */
function Harness({ api }: { api: StudioApiClient }) {
  const english = useEnglishTexts(api);
  const matches = useMatchChecks(api, english.write);
  return (
    <>
      <div {...announcementRegion} />
      <ApplicationsView
        api={api}
        initialId="a-1"
        isStudioBusy={false}
        {...HANDLERS}
        englishRuns={english.runs}
        englishResult={english.stored}
        onPutInEnglish={(id) => void english.write(id, MODEL)}
        matchRuns={matches.runs}
        matchResult={matches.stored}
        onCheckMatch={(application) => void matches.check(application, MODEL)}
        onStopMatch={matches.stop}
      />
    </>
  );
}

async function show(application: Application = OUTDATED) {
  const api = createMockApi();
  vi.spyOn(api, 'fetchApplications').mockResolvedValue([application]);
  render(<Harness api={api} />);
  await screen.findByRole('article');
  return api;
}

const part = (title: string) =>
  within(screen.getByRole('heading', { level: 4, name: title }).closest('section')!);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const announced = () => screen.getAllByRole('status')[0];

/** Changes some fields of the job posting, and gives back what is sent for its standard form. */
async function edit(api: StudioApiClient, changed: Application, fields: Record<string, string>) {
  const update = vi.spyOn(api, 'updateApplicationPosting').mockResolvedValueOnce(changed);
  press('Edit Job Posting');
  press('Standard Form');
  for (const [name, value] of Object.entries(fields)) {
    fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
  }
  press('Save Job Posting');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  return update.mock.calls.at(-1)![1].brief;
}

describe('a standard form that is out of date', () => {
  it('stays, and says so with the posting and with its match', async () => {
    const api = await show(makeApplication({ match: makeMatch() }));
    expect(screen.queryByText(/out of date/)).not.toBeInTheDocument();

    // A new text says nothing about the form, which is not sent.
    const sent = await edit(api, OUTDATED, { 'Original text (optional)': 'Sell engines.' });
    expect(sent).toBeNull();
    expect(part('Job posting').getByText(/^This standard form is out of date/)).toBeInTheDocument();
    expect(part('Job posting').getByText('A job on engines.')).toBeInTheDocument();
    expect(part('Match').getByText(/which is out of date, because/)).toBeInTheDocument();
    await waitFor(() =>
      expect(announced()).toHaveTextContent('The standard form of the job posting is out of date.'),
    );
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('is up to date once it is corrected by hand', async () => {
    const api = await show();
    const corrected = makeApplication({ match: makeMatch({ outdated: 'changed' }) });
    const sent = await edit(api, corrected, { 'What you would do': 'Sell engines' });
    expect(sent).toEqual(makeBrief({ responsibilities: ['Sell engines'] }));
    expect(screen.queryByText(/out of date/)).not.toBeInTheDocument();
    // The match says in the usual way that something it was worked out from has changed.
    expect(part('Match').getByText(/changed after that/)).toBeInTheDocument();
    await waitFor(() => expect(announced()).toHaveTextContent('Saved. Sent, awaiting an answer.'));
    expect(announced()).not.toHaveTextContent('out of date');
  });

  it('says so before a match was checked, too', async () => {
    await show({ ...OUTDATED, match: null });
    expect(part('Match').getByText(/which is out of date, because/)).toBeInTheDocument();
  });
});
