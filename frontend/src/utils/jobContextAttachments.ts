/**
 * Turn the Studio's "Job Description & Context" attachments into context for
 * the pipeline when the user clicks Generate: screenshots go to the vision
 * model in batches, PDFs to the text extractor one at a time, and text/code
 * files are read locally. Results are cached on each attachment, so later
 * runs only process what is new, and nothing is copied into the text box.
 */
import type { ExtractFileResponse, ExtractJdImageResponse } from '../api/types';
import {
  type Attachment,
  type AttachmentList,
  needsProcessing,
} from '../hooks/useAttachmentList';
import { countryName } from './countries';
import { fileToDataUrl } from './fileEncoding';
import type { StudioFormState } from './formValidation';
import { quotedPages } from './quotedPages';
import { CONTENT_TAG_MAP } from './studioRequests';

/** The sidecar's vision endpoint accepts at most this many images per call. */
const MAX_CONTEXT_IMAGES_PER_REQUEST = 5;

export const CONTEXT_DONE_DETAIL = 'Added to context';
const CONTEXT_EMPTY_ERROR = 'No text found';

export interface JobContextExtractors {
  /** Vision extraction for up to 5 images (data URLs or sidecar-readable paths). */
  extractImages: (request: {
    images?: string[];
    local_paths?: string[];
  }) => Promise<ExtractJdImageResponse>;
  /** Text of one PDF, up to what is used of it. */
  extractPdfText: (file: File) => Promise<Omit<ExtractFileResponse, 'filename'>>;
}

/** The text of attachments, "" for none, and what to know about it. */
interface ReadText {
  block: string;
  note?: string;
}

export interface JobContextOutcome {
  /** Role/company/country read from screenshots, in attachment order. */
  fields: Pick<ExtractJdImageResponse, 'role' | 'company' | 'country'>[];
  /** One message per failed attachment or batch. */
  failures: string[];
}

function chunk<T>(values: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }
  return chunks;
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : typeof err === 'string' ? err : fallback;
}

/** Context block for an image extraction, tagged with its content type. */
export function imageContextBlock(extracted: ExtractJdImageResponse): string {
  const tag = extracted.content_type ? CONTENT_TAG_MAP[extracted.content_type] : undefined;
  const text = extracted.job_description.trim();
  return tag && text ? `${tag}\n${text}` : text;
}

/** The text of a file below its name; "" when it has none. */
const fileBlock = (kind: 'PDF' | 'File', { name }: Attachment, text: string): string =>
  text.trim() && `[${kind}: ${name}]\n${text.trim()}`;

/** A PDF, with a note for the user and a mark for the model when it is longer than what is used. */
async function readPdf(item: Attachment, extractors: JobContextExtractors): Promise<ReadText> {
  const { text, char_count, total_chars } = await extractors.extractPdfText(item.file as File);
  const block = fileBlock('PDF', item, text);
  if (total_chars <= char_count) {
    return { block };
  }
  const [used, all] = [char_count, total_chars].map((count) => count.toLocaleString('en-US'));
  return {
    block: `${block}\n[The document goes on]`,
    note:
      `“${item.name}” is long: only its first ${used} of ${all} characters are used. ` +
      'Paste what is missing.',
  };
}

/**
 * Process every attachment that still needs it, updating each chip as it
 * goes. Never throws: failures are reported in the outcome.
 */
export async function processJobContextAttachments(
  list: AttachmentList,
  extractors: JobContextExtractors,
): Promise<JobContextOutcome> {
  const pending = list.getItems().filter(needsProcessing);
  const outcome: JobContextOutcome = { fields: [], failures: [] };
  const fail = (items: Attachment[], err: unknown, fallback: string) => {
    const message = errorText(err, fallback);
    list.patch(
      items.map((item) => item.id),
      { phase: 'error', attachFailed: false, error: message },
    );
    outcome.failures.push(
      `Could not read ${items.map((item) => `'${item.name}'`).join(', ')}: ${message}`,
    );
  };

  list.patch(
    pending.map((item) => item.id),
    { phase: 'queued', error: undefined },
  );

  const images = pending.filter((item) => item.kind === 'image' && item.file);
  const sidecarImages = pending.filter((item) => item.kind === 'image' && !item.file);
  const jobs: { items: Attachment[]; run: () => Promise<ReadText> }[] = [
    ...chunk(images, MAX_CONTEXT_IMAGES_PER_REQUEST).map((batch) => ({
      items: batch,
      run: async () => {
        const encoded = await Promise.all(batch.map((item) => fileToDataUrl(item.file as File)));
        const extracted = await extractors.extractImages({ images: encoded });
        outcome.fields.push(extracted);
        return { block: imageContextBlock(extracted) };
      },
    })),
    ...chunk(sidecarImages, MAX_CONTEXT_IMAGES_PER_REQUEST).map((batch) => ({
      items: batch,
      run: async () => {
        const extracted = await extractors.extractImages({
          local_paths: batch.map((item) => item.sidecarPath as string),
        });
        outcome.fields.push(extracted);
        return { block: imageContextBlock(extracted) };
      },
    })),
    ...pending
      .filter((item) => item.kind !== 'image')
      .map((item) => ({
        items: [item],
        run: () =>
          item.kind === 'pdf'
            ? readPdf(item, extractors)
            : (item.file as File).text().then((text) => ({ block: fileBlock('File', item, text) })),
      })),
  ];

  // One request at a time, so a local Ollama model never gets parallel calls.
  for (const job of jobs) {
    const ids = job.items.map((item) => item.id);
    list.patch(ids, { phase: 'processing' });
    try {
      const { block, note } = await job.run();
      if (!block) {
        fail(job.items, CONTEXT_EMPTY_ERROR, CONTEXT_EMPTY_ERROR);
        continue;
      }
      const batchId = job.items.length > 1 ? ids[0] : undefined;
      const [first, ...rest] = ids;
      list.patch([first], {
        phase: 'processed',
        result: block,
        batchId,
        detail: CONTEXT_DONE_DETAIL,
        note,
      });
      list.patch(rest, { phase: 'processed', result: '', batchId, detail: CONTEXT_DONE_DETAIL });
    } catch (err) {
      fail(job.items, err, 'Extraction failed');
    }
  }
  return outcome;
}

/** The attachments a document uses. A list of jobs says nothing about the one applied for. */
const usedFor = (form: Pick<StudioFormState, 'networkingHandout'>, items: readonly Attachment[]) =>
  form.networkingHandout
    ? items
    : items.filter(({ link, result = '' }) => !(link && quotedPages(result)[0]?.jobs));

/** The typed context of `form` plus the processed attachments' text, in attachment order. */
export function composeJobContext(form: StudioFormState, items: readonly Attachment[]): string {
  return [
    form.jobDescription.trim(),
    ...usedFor(form, items)
      .filter((item) => item.phase === 'processed' && item.result)
      .map((item) => item.result as string),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Fill empty Job Title / Company / Country from screenshot extractions. */
export function fillMissingJobFields(
  form: StudioFormState,
  fields: JobContextOutcome['fields'],
): StudioFormState {
  const pick = (current: string, key: 'role' | 'company') =>
    current.trim() || fields.map((entry) => entry[key]?.trim() ?? '').find(Boolean) || current;
  const role = pick(form.role, 'role');
  const company = pick(form.company, 'company');
  const country =
    form.country.trim() || fields.map((entry) => countryName(entry.country ?? '')).find(Boolean) || '';
  return role === form.role && company === form.company && country === form.country
    ? form
    : { ...form, role, company, country };
}

/** Whether unprocessed screenshots could still fill Job Title / Company / Country. */
export function screenshotsMayFillFields(items: readonly Attachment[]): boolean {
  return items.some((item) => item.kind === 'image' && needsProcessing(item));
}

/** Whether the job context has attachments that will be sent (or already were). */
export function hasContextAttachments(
  form: StudioFormState,
  items: readonly Attachment[],
): boolean {
  return usedFor(form, items).some((item) => !item.attachFailed);
}
