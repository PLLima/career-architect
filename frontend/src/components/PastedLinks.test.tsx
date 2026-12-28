import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { ReadLinkResponse } from '../api/types';
import { useAttachmentList } from '../hooks/useAttachmentList';
import { type ReadLink, useAttachedLinks } from '../hooks/useLinkReader';
import { linkRows } from '../utils/pastedLinks';
import { PastedLinks } from './PastedLinks';

const JOB = 'https://careers.example/jobs/42';
const OTHER = 'https://other.example/jobs/7';

const pageOf = (url: string, text = 'Rust, in Toulouse.', isCut = false): ReadLinkResponse => {
  const title = url === JOB ? 'Embedded Engineer' : '';
  const heading = title ? `${title}, ${url}` : url;
  const end = isCut ? '[The page goes on]\n[End of page]' : '[End of page]';
  return { url, title, quote: `[Page: ${heading}]\n${text}\n${end}` };
};

/** Answers each request when the test says so, and ends with the request like the client. */
function slowReader() {
  const answers = new Map<string, { give: (page?: ReadLinkResponse) => void; fail: (why: string) => void }>();
  const readLink = vi.fn<ReadLink>(
    (url, signal) =>
      new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        answers.set(url, {
          give: (page = pageOf(url)) => resolve(page),
          fail: (why) => reject(new Error(why)),
        });
      }),
  );
  return { readLink, answers };
}

function Harness({
  readLink,
  startsWith,
  onImport,
}: {
  readLink: ReadLink;
  startsWith: string;
  onImport?: (repository: string) => void;
}) {
  const [text, setText] = useState(startsWith);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const list = useAttachmentList();
  const links = useAttachedLinks(list, readLink, 'processed');
  return (
    <>
      <textarea ref={field} aria-label="Text" value={text} onChange={(e) => setText(e.target.value)} />
      <PastedLinks
        found={linkRows(text, links.states, { importsRepositories: Boolean(onImport) })}
        links={links}
        field={field}
        onImport={onImport}
      />
      <button type="button" onClick={list.clear}>
        Clear
      </button>
      <output>{list.items.map(({ name, result }) => `${name}: ${result}`).join('\n')}</output>
    </>
  );
}

const button = (name: RegExp | string) => screen.getByRole('button', { name });
const attached = () => screen.getByText((_, element) => element?.tagName === 'OUTPUT').textContent;
const rows = () => within(screen.getByRole('list', { name: 'Links in the text' })).getAllByRole('listitem');

describe('the links under a field', () => {
  it('are only read after a click, and stay where they were typed', async () => {
    const { readLink, answers } = slowReader();
    const user = userEvent.setup();
    render(<Harness readLink={readLink} startsWith={`Look: ${JOB}.`} />);
    expect(readLink).not.toHaveBeenCalled();
    expect(rows()[0]).toHaveTextContent('Not read yet');
    expect(screen.getByRole('link', { name: 'careers.example/jobs/42' })).toHaveAttribute('href', JOB);

    await user.click(button('Read This Link: careers.example/jobs/42'));
    expect(readLink).toHaveBeenCalledWith(JOB, expect.any(AbortSignal));
    expect(within(rows()[0]).getByRole('status')).toHaveTextContent('Reading the page...');
    expect(attached()).toBe('');
    // The button that was used is still there, and says what it does now.
    expect(button(/^Stop/)).toHaveFocus();

    answers.get(JOB)?.give();
    const show = await screen.findByRole('button', { name: 'Show Text: Embedded Engineer' });
    expect(show).toHaveFocus();
    expect(within(rows()[0]).getByRole('status')).toHaveTextContent('18 characters read');
    expect(attached()).toContain('Rust, in Toulouse.');
    expect(screen.getByLabelText('Text')).toHaveValue(`Look: ${JOB}.`);

    await user.keyboard('{Enter}');
    const text = screen.getByRole('region', { name: 'Text of Embedded Engineer' });
    expect(text).toHaveTextContent('Rust, in Toulouse.');
    expect(button(/^Hide Text/)).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard('{Enter}');
    expect(text).not.toBeInTheDocument();
  });

  it('say that a page was cut, or how short it is', async () => {
    const readLink = vi
      .fn<ReadLink>()
      .mockResolvedValueOnce(pageOf(JOB, 'x'.repeat(16_000), true))
      .mockResolvedValueOnce(pageOf(OTHER, 'x'));
    render(<Harness readLink={readLink} startsWith={`${JOB} ${OTHER}`} />);
    fireEvent.click(button(/^Read This Link: careers/));
    expect(await screen.findByText(/^The page is long/)).toHaveTextContent(
      'The page is long: only its first 16,000 characters were read. Paste what is missing.',
    );
    fireEvent.click(button(/^Read This Link: other/));
    expect(await screen.findByText('1 character read')).toBeVisible();
  });

  it('say how many jobs of a list were read', async () => {
    const list = (mark: string, filters = '') => ({
      url: JOB,
      title: 'Jobs',
      quote: `[Page: Jobs, ${JOB}]\n[List of ${mark} read]\n${filters}- One\n- Two\n[End of page]`,
    });
    const readLink = vi
      .fn<ReadLink>()
      .mockResolvedValueOnce(list('1,234 jobs, all'))
      .mockResolvedValueOnce(list('3,432 jobs, the first 380'))
      .mockResolvedValueOnce(list('jobs, the first 380'))
      .mockResolvedValueOnce(list('1 job, all', '[The filters of the link were not used]\n'))
      .mockResolvedValueOnce(
        list('426 jobs, the first 253', '[The filters of the link were not used]\n'),
      );
    const user = userEvent.setup();
    render(<Harness readLink={readLink} startsWith={JOB} />);
    for (const said of [
      'List of 1,234 jobs, all read',
      'Only the first 380 of 3,432 jobs of this list were read. Filter the list on its site, ' +
        'and paste the new address here.',
      'Only the first 380 jobs of this list were read. Filter the list on its site, ' +
        'and paste the new address here.',
      'List of 1 job, all read. The app cannot use the filters of this link.',
      'Only the first 253 of 426 jobs of this list were read. The app cannot use the filters ' +
        'of this link.',
    ]) {
      await user.click(button(/^Read This Link/));
      expect(await screen.findByText(said)).toBeVisible();
      await user.click(button(/^Remove/));
    }
  });

  it('say which page was read when it is another one than the link', async () => {
    const link = 'https://www.linkedin.com/jobs/search/?currentJobId=42';
    const readAt = 'https://www.linkedin.com/jobs/view/42/';
    const quote = `[Page: Engineer, ${link}]\n[Read at: ${readAt}]\nRust\n[End of page]`;
    const readLink = vi.fn<ReadLink>().mockResolvedValue({ url: link, title: 'Engineer', quote });
    render(<Harness readLink={readLink} startsWith={link} />);
    fireEvent.click(button(/^Read This Link/));
    const own = await screen.findByRole('link', { name: 'linkedin.com/jobs/view/42' });
    expect(own).toHaveAttribute('href', readAt);
    expect(own.parentElement).toHaveTextContent('Read on the page of the job itself:');
    expect(within(rows()[0]).getByRole('status')).toHaveTextContent('4 characters read');
  });

  it('say in which job system the jobs of an employer were read', async () => {
    const link = 'https://acme.example/careers';
    const readAt = 'https://jobs.lever.co/acme';
    const quote = `[Page: Careers, ${link}]\n[Read at: ${readAt}]\n[List of 1 job, all read]\n- Buyer\n[End of page]`;
    const readLink = vi.fn<ReadLink>().mockResolvedValue({ url: link, title: 'Careers', quote });
    render(<Harness readLink={readLink} startsWith={link} />);
    fireEvent.click(button(/^Read This Link/));
    expect(await screen.findByRole('link', { name: 'jobs.lever.co/acme' })).toHaveAttribute('href', readAt);
    expect(screen.getByText(/^The jobs were read at:/)).toBeVisible();
    expect(screen.getByText('List of 1 job, all read')).toBeVisible();
  });

  it('say why a page could not be read, and leave everything as it was', async () => {
    const { readLink, answers } = slowReader();
    render(<Harness readLink={readLink} startsWith={JOB} />);
    fireEvent.click(button(/^Read This Link/));
    answers.get(JOB)?.fail('This page asks for a login.');
    await waitFor(() =>
      expect(within(rows()[0]).getByRole('status')).toHaveTextContent('This page asks for a login.'),
    );
    expect(attached()).toBe('');
    fireEvent.click(button(/^Try Again/));
    answers.get(JOB)?.give();
    expect(await screen.findByRole('button', { name: /^Show Text/ })).toBeVisible();
    expect(screen.queryByText('This page asks for a login.')).toBeNull();
  });

  it('are read at the same time, and stopped one by one', async () => {
    const { readLink, answers } = slowReader();
    render(<Harness readLink={readLink} startsWith={`${JOB}\n${OTHER}`} />);
    fireEvent.click(button(/^Read This Link: careers/));
    fireEvent.click(button(/^Read This Link: other/));
    expect(screen.getAllByRole('button', { name: /^Stop/ })).toHaveLength(2);

    fireEvent.click(button(/^Stop: careers/));
    expect(await screen.findByRole('button', { name: /^Read This Link: careers/ })).toBeVisible();
    expect(readLink.mock.calls[0][1].aborted).toBe(true);
    expect(readLink.mock.calls[1][1].aborted).toBe(false);
    // What was stopped can be asked for again, and only the new answer counts.
    fireEvent.click(button(/^Read This Link: careers/));
    answers.get(OTHER)?.give();
    answers.get(JOB)?.give();
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Show Text/ })).toHaveLength(2));
    expect(readLink).toHaveBeenCalledTimes(3);
    expect(attached()?.match(/\[Page: /g)).toHaveLength(2);
  });

  it('take a double click for one', async () => {
    const { readLink } = slowReader();
    const user = userEvent.setup();
    render(<Harness readLink={readLink} startsWith={JOB} />);
    await user.dblClick(button(/^Read This Link/));
    expect(readLink).toHaveBeenCalledTimes(1);
    expect(button(/^Stop/)).toBeVisible();
  });

  it('are offered five at a time, which is said', async () => {
    const links = [1, 2, 3, 4, 5, 6, 7].map((number) => `https://a.example/${number}`);
    const readLink = vi.fn<ReadLink>((url) => Promise.resolve(pageOf(url)));
    render(<Harness readLink={readLink} startsWith={links.join('\n')} />);
    expect(rows()).toHaveLength(5);
    expect(screen.getByText(/more links are offered/)).toHaveTextContent(
      '2 more links are offered once one of these is read or taken out of the text.',
    );
    fireEvent.click(button('Read This Link: a.example/1'));
    await waitFor(() => expect(rows()).toHaveLength(6));
    expect(screen.getByText(/more link is offered/)).toBeVisible();
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: links[0] } });
    expect(rows()).toHaveLength(1);
    expect(screen.queryByText(/more link/)).toBeNull();
  });

  it('give the text of a page back, and keep the keyboard in place', async () => {
    const user = userEvent.setup();
    const readLink = vi.fn<ReadLink>((url) => Promise.resolve(pageOf(url)));
    render(<Harness readLink={readLink} startsWith={JOB} />);
    await user.click(button(/^Read This Link/));
    await user.click(await screen.findByRole('button', { name: 'Remove: Embedded Engineer' }));
    expect(attached()).toBe('');
    expect(button(/^Read This Link/)).toHaveFocus();

    // Taken out of the text, the page stays until somebody removes it, with its row.
    await user.click(button(/^Read This Link/));
    await screen.findByRole('button', { name: /^Show Text/ });
    await user.clear(screen.getByLabelText('Text'));
    expect(rows()).toHaveLength(1);
    await user.click(button(/^Remove/));
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByLabelText('Text')).toHaveFocus();
  });

  it('are not read for work that was cleared, or a view that was closed', async () => {
    const { readLink, answers } = slowReader();
    const { unmount } = render(<Harness readLink={readLink} startsWith={JOB} />);
    fireEvent.click(button(/^Read This Link/));
    fireEvent.click(button('Clear'));
    expect(readLink.mock.calls[0][1].aborted).toBe(true);
    answers.get(JOB)?.give();
    expect(await screen.findByRole('button', { name: /^Read This Link/ })).toBeVisible();
    expect(attached()).toBe('');

    fireEvent.click(button(/^Read This Link/));
    unmount();
    expect(readLink.mock.calls[1][1].aborted).toBe(true);
  });

  it('import a repository instead of reading its page', () => {
    const { readLink } = slowReader();
    const onImport = vi.fn();
    render(
      <Harness readLink={readLink} startsWith="https://github.com/ada/engine" onImport={onImport} />,
    );
    expect(rows()[0]).toHaveTextContent('This is a repository. Import it from GitHub');
    fireEvent.click(button('Import from GitHub: github.com/ada/engine'));
    expect(onImport).toHaveBeenCalledWith('ada/engine');
    expect(readLink).not.toHaveBeenCalled();
  });
});
