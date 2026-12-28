import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ExtractJdImageResponse } from '../api/types';
import { type Attachment, useAttachmentList } from '../hooks/useAttachmentList';
import {
  CONTEXT_DONE_DETAIL,
  composeJobContext,
  fillMissingJobFields,
  hasContextAttachments,
  imageContextBlock,
  processJobContextAttachments,
  screenshotsMayFillFields,
} from './jobContextAttachments';
import type { StudioFormState } from './formValidation';
import { INITIAL_FORM } from './studioRequests';

const textFile = (name: string, text: string, type = 'text/markdown') =>
  Object.assign(new File([text], name, { type }), { text: async () => text });
const png = (name: string) => new File(['png'], name, { type: 'image/png' });

const pdfText = (text: string, total = text.length) => ({
  text,
  char_count: text.length,
  total_chars: total,
});

const extracted = (overrides: Partial<ExtractJdImageResponse> = {}): ExtractJdImageResponse => ({
  job_description: 'Build data pipelines.',
  role: '',
  company: '',
  country: '',
  ...overrides,
});

const formWith = (changes: Partial<StudioFormState> = {}): StudioFormState => ({
  ...INITIAL_FORM,
  ...changes,
});

function setup(files: File[]) {
  const hook = renderHook(() => useAttachmentList());
  act(() => {
    hook.result.current.addFiles(files);
  });
  return hook;
}

describe('processJobContextAttachments', () => {
  it('batches screenshots, reads PDFs and text files, and caches the results', async () => {
    const shots = ['1', '2', '3', '4', '5', '6'].map((n) => png(`shot-${n}.png`));
    const { result } = setup([
      ...shots,
      new File(['%PDF'], 'offer.pdf', { type: 'application/pdf' }),
      textFile('notes.md', '  Team of five.  '),
    ]);
    act(() => result.current.addSidecarImagePaths(['/srv/shot-7.png']));
    const extractImages = vi
      .fn()
      .mockResolvedValueOnce(extracted({ content_type: 'company_info', role: 'Data Engineer' }))
      .mockResolvedValueOnce(extracted({ job_description: 'Remote friendly.', company: 'Acme' }))
      .mockResolvedValueOnce(extracted({ job_description: 'Based in Lyon.', country: 'France' }));
    const extractPdfText = vi.fn().mockResolvedValue(pdfText('Salary band B.'));

    let outcome: Awaited<ReturnType<typeof processJobContextAttachments>> | undefined;
    await act(async () => {
      outcome = await processJobContextAttachments(result.current, {
        extractImages,
        extractPdfText,
      });
    });

    expect(outcome?.failures).toEqual([]);
    expect(outcome?.fields).toHaveLength(3);
    expect(extractImages).toHaveBeenCalledTimes(3);
    expect(extractImages.mock.calls[0][0].images).toHaveLength(5);
    expect(extractImages.mock.calls[1][0].images).toHaveLength(1);
    expect(extractImages).toHaveBeenLastCalledWith({ local_paths: ['/srv/shot-7.png'] });
    expect(extractPdfText).toHaveBeenCalledWith(expect.objectContaining({ name: 'offer.pdf' }));

    const items = result.current.getItems();
    expect(items.every((item) => item.phase === 'processed')).toBe(true);
    expect(items.every((item) => item.detail === CONTEXT_DONE_DETAIL)).toBe(true);
    expect(items[0].batchId).toBe(items[0].id);
    expect(items[4]).toMatchObject({ batchId: items[0].id, result: '' });
    expect(items[5]).toMatchObject({ batchId: undefined, result: 'Remote friendly.' });

    expect(composeJobContext(formWith({ jobDescription: '  Typed notes ' }), items)).toBe(
      [
        'Typed notes',
        '[Company Info]\nBuild data pipelines.',
        'Remote friendly.',
        '[PDF: offer.pdf]\nSalary band B.',
        '[File: notes.md]\nTeam of five.',
        'Based in Lyon.',
      ].join('\n\n'),
    );

    // A second run has nothing new to read.
    extractImages.mockClear();
    await act(async () => {
      await processJobContextAttachments(result.current, { extractImages, extractPdfText });
    });
    expect(extractImages).not.toHaveBeenCalled();
  });

  it('marks failed and empty attachments so they can be retried', async () => {
    const { result } = setup([
      png('shot.png'),
      textFile('empty.txt', '   ', 'text/plain'),
      new File(['%PDF'], 'scan.pdf', { type: 'application/pdf' }),
    ]);
    const extractImages = vi.fn().mockRejectedValue(new Error('Quota exceeded'));
    const extractPdfText = vi.fn().mockRejectedValue('Sidecar offline');

    let failures: string[] = [];
    await act(async () => {
      ({ failures } = await processJobContextAttachments(result.current, {
        extractImages,
        extractPdfText,
      }));
    });

    expect(failures).toEqual([
      "Could not read 'shot.png': Quota exceeded",
      "Could not read 'empty.txt': No text found",
      "Could not read 'scan.pdf': Sidecar offline",
    ]);
    const items = result.current.getItems();
    expect(items.map((item) => item.phase)).toEqual(['error', 'error', 'error']);
    expect(items[0]).toMatchObject({ attachFailed: false, error: 'Quota exceeded' });
    expect(screenshotsMayFillFields(items)).toBe(true);
    expect(composeJobContext(formWith(), items)).toBe('');

    extractPdfText.mockRejectedValueOnce({ unexpected: true });
    await act(async () => {
      ({ failures } = await processJobContextAttachments(result.current, {
        extractImages: vi.fn().mockResolvedValue(extracted({ job_description: '  ' })),
        extractPdfText,
      }));
    });
    expect(failures).toEqual([
      "Could not read 'shot.png': No text found",
      "Could not read 'empty.txt': No text found",
      "Could not read 'scan.pdf': Extraction failed",
    ]);
  });
});

describe('job context helpers', () => {
  it('tags image extractions by content type', () => {
    expect(imageContextBlock(extracted({ content_type: 'company_info' }))).toBe(
      '[Company Info]\nBuild data pipelines.',
    );
    expect(imageContextBlock(extracted({ content_type: 'unknown' as never }))).toBe(
      'Build data pipelines.',
    );
    expect(imageContextBlock(extracted({ content_type: 'company_info', job_description: '' }))).toBe('');
  });

  it('fills only the empty job fields from the first screenshot that has them', () => {
    const form = { ...INITIAL_FORM, role: 'Analyst', company: ' ', country: '' };
    const filled = fillMissingJobFields(form, [
      { role: 'Engineer', company: '', country: '' },
      { role: '', company: ' Acme ', country: 'Remote' },
      { role: '', company: '', country: 'São Paulo, Brasil' },
    ]);
    expect(filled).toMatchObject({ role: 'Analyst', company: 'Acme', country: 'Brazil' });
    expect(fillMissingJobFields(form, [])).toBe(form);
    expect(
      fillMissingJobFields(form, [{ role: undefined as never, company: '', country: '' }]),
    ).toBe(form);
  });

  it('says when a PDF was too long to be used whole', async () => {
    const { result } = setup([new File(['%PDF'], 'brochure.pdf', { type: 'application/pdf' })]);
    await act(async () => {
      await processJobContextAttachments(result.current, {
        extractImages: vi.fn(),
        extractPdfText: vi.fn().mockResolvedValue(pdfText('x'.repeat(16_000), 45_120)),
      });
    });
    const [item] = result.current.getItems();
    expect(item.note).toBe(
      '“brochure.pdf” is long: only its first 16,000 of 45,120 characters are used. ' +
        'Paste what is missing.',
    );
    expect(item.result?.endsWith('x\n[The document goes on]')).toBe(true);
  });

  it('uses a list of jobs for a handout only, whenever that is switched on or off', () => {
    const link = 'https://a.example/jobs';
    const list: Attachment = {
      id: 'a',
      name: 'Jobs',
      kind: 'text',
      category: 'text',
      phase: 'processed',
      link,
      result: `[Page: ${link}]\n[List of 3 jobs, all read]\n- One\n- Two\n- Three\n[End of page]`,
    };
    const application = formWith({ jobDescription: 'Mine' });
    const handout = { ...application, networkingHandout: true };
    expect(composeJobContext(application, [list])).toBe('Mine');
    expect(composeJobContext(handout, [list])).toBe(`Mine\n\n${list.result}`);
    expect(hasContextAttachments(application, [list])).toBe(false);
    expect(hasContextAttachments(handout, [list])).toBe(true);
    // A file that only looks like one is what somebody attached.
    expect(hasContextAttachments(application, [{ ...list, link: undefined }])).toBe(true);
  });

  it('reports which attachments count as context', () => {
    const item = (overrides: Partial<Attachment>): Attachment => ({
      id: 'a',
      name: 'a.png',
      kind: 'image',
      category: 'image',
      size: 1,
      phase: 'attached',
      ...overrides,
    });
    expect(hasContextAttachments(formWith(), [])).toBe(false);
    expect(
      hasContextAttachments(formWith(), [item({ phase: 'error', attachFailed: true })]),
    ).toBe(false);
    expect(hasContextAttachments(formWith(), [item({ phase: 'attaching' })])).toBe(true);
    expect(screenshotsMayFillFields([item({ phase: 'processed' })])).toBe(false);
    expect(screenshotsMayFillFields([item({ kind: 'pdf', category: 'pdf' })])).toBe(false);
  });
});
