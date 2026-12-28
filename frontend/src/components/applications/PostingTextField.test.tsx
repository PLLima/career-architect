import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import pages from '../../../../tests/page_examples.json';
import type { ReadLinkResponse } from '../../api/types';
import type { ReadLink } from '../../hooks/useLinkReader';
import { makeApplication } from '../../test/applications';
import { accessibilityProblems } from '../../test/axe';
import { followFieldEdits } from '../../utils/fieldHistory';
import { AddApplicationDialog } from './AddApplicationDialog';
import { PostingDialog } from './PostingDialog';

const [JOB] = pages;
const LONG = pages.find(({ isCut }) => isCut) ?? JOB;
const LIST = pages.find(({ jobs }) => jobs?.isWhole) ?? JOB;
const OTHER_PAGE = pages.find(({ hasNoPosting }) => hasNoPosting) ?? JOB;
const props = { isSaving: false, error: null, onClose: vi.fn() };

function editPosting(description: string, readLink: ReadLink, onSave = vi.fn()) {
  const application = makeApplication();
  application.posting = { ...application.posting, description };
  const form = <PostingDialog {...props} {...{ application, readLink, onSave }} />;
  return { onSave, form, ...render(form) };
}

const text = () => screen.getByLabelText<HTMLTextAreaElement>(/^(Original text|Text of the job)/);
const press = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('a link in the text of a job posting', () => {
  let stop = () => {};
  beforeEach(() => {
    localStorage.clear();
    stop = followFieldEdits(document);
  });
  afterEach(() => stop());

  it('has its page written below it, which can be undone and is saved with the form', async () => {
    const user = userEvent.setup();
    const readLink = vi.fn<ReadLink>().mockResolvedValue(JOB);
    const { onSave } = editPosting(`Found here: ${JOB.url}`, readLink);
    expect(readLink).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /^Read This Link/ }));
    const written = `Found here: ${JOB.url}\n\n${JOB.quote}`;
    await waitFor(() => expect(text()).toHaveValue(written));
    expect(screen.getByRole('status')).toHaveTextContent('The text of the page is in the field.');
    // Its button is gone, so the keyboard goes on in the field.
    expect(text()).toHaveFocus();
    expect(await accessibilityProblems()).toEqual([]);

    await user.keyboard('{Control>}z{/Control}');
    expect(text()).toHaveValue(`Found here: ${JOB.url}`);
    expect(screen.getByRole('button', { name: /^Read This Link/ })).toBeVisible();
    await user.keyboard('{Control>}y{/Control}');
    press(/^Save Job Posting$/);
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ description: written }));
  });

  it('says when its page does not look like a posting, and leaves it to the person', async () => {
    editPosting(OTHER_PAGE.url, vi.fn<ReadLink>().mockResolvedValue(OTHER_PAGE));
    press(/^Read This Link/);
    await waitFor(() => expect(text()).toHaveValue(`${OTHER_PAGE.url}\n\n${OTHER_PAGE.quote}`));
    expect(screen.getByRole('status')).toHaveTextContent(
      /^This page does not look like the posting of a job\./,
    );
    expect(await accessibilityProblems()).toEqual([]);
  });

  it('comes back with its page after a restart, and says when that was cut', async () => {
    const readLink = vi.fn<ReadLink>().mockResolvedValue(LONG);
    const { form, unmount } = editPosting(LONG.url, readLink);
    press(/^Read This Link/);
    const cut = `only its first ${LONG.text.length} characters are in the field`;
    expect(await screen.findByText(new RegExp(cut))).toBeVisible();
    unmount();
    render(form);
    expect(text()).toHaveValue(`${LONG.url}\n\n${LONG.quote}`);
    expect(screen.getByText(new RegExp(cut))).toBeVisible();
    expect(readLink).toHaveBeenCalledTimes(1);
  });

  it('holds back a new application until its page is there, and keeps what is typed', async () => {
    let answer: (page: ReadLinkResponse) => void = () => {};
    const readLink = vi.fn<ReadLink>(() => new Promise((resolve) => (answer = resolve)));
    render(<AddApplicationDialog {...props} readLink={readLink} onSave={vi.fn()} />);
    fireEvent.change(text(), { target: { value: JOB.url } });
    const save = screen.getByRole('button', { name: 'Save Application' });
    expect(save).toBeEnabled();
    press(/^Read This Link/);
    expect(save).toBeDisabled();
    expect(screen.getByText('Waiting for the page of a link…')).toBeVisible();
    fireEvent.change(text(), { target: { value: `${JOB.url}\nMine` } });
    await act(async () => answer(JOB));
    expect(text()).toHaveValue(`${JOB.url}\nMine\n\n${JOB.quote}`);
    expect(save).toBeEnabled();
  });

  it('does not take a list of jobs for a posting', async () => {
    editPosting(LIST.url, vi.fn<ReadLink>().mockResolvedValue(LIST));
    press(/^Read This Link/);
    expect(await screen.findByText(/^This page is a list of 3 jobs/)).toBeVisible();
    expect(text()).toHaveValue(LIST.url);
    expect(screen.getByRole('button', { name: /^Try Again/ })).toBeVisible();
  });

  it('leaves the field as it was when the reading fails or is stopped', async () => {
    const readLink = vi
      .fn<ReadLink>()
      .mockRejectedValueOnce(new Error('This page no longer exists.'))
      .mockImplementationOnce(
        (_url, signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason as Error));
          }),
      );
    editPosting(JOB.url, readLink);
    press(/^Read This Link/);
    expect(await screen.findByText('This page no longer exists.')).toBeVisible();
    press(/^Try Again/);
    press(/^Stop/);
    expect(await screen.findByRole('button', { name: /^Read This Link/ })).toBeVisible();
    expect(text()).toHaveValue(JOB.url);
  });
});
