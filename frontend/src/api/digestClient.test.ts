import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  makeDigest,
  makeFoundJob,
  makeFoundJobDetails,
  makeProgress,
  wholeCountries,
} from '../test/digest';
import { ApiError, StudioApiClient } from './client';
import type { LookEvent } from './digestTypes';

const answerWith = (answer: unknown, status = 200) => {
  const fetchMock = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(JSON.stringify(answer), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
const requestOf = (fetchMock: ReturnType<typeof answerWith>) => {
  const [url, init] = fetchMock.mock.calls[0]!;
  return {
    request: `${init?.method ?? 'GET'} ${String(url)}`,
    body: init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined,
  };
};

describe('the requests of the Job Digest', () => {
  const client = new StudioApiClient('');
  const digest = makeDigest();
  const page = { html: '<ul></ul>', text: 'Jobs', source: 'Example Network' };
  const settings = { ...digest.settings, places: wholeCountries('France') };

  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['asks for it', () => client.fetchDigest(), 'GET /api/digest', undefined, digest],
    [
      'saves what is looked for',
      () => client.updateDigestSettings(settings),
      'PUT /api/digest/settings',
      settings,
      digest,
    ],
    [
      'takes lists out of use',
      () => client.switchDigestSources(['acme', 'beta'], false),
      'PUT /api/digest/sources',
      { keys: ['acme', 'beta'], is_on: false },
      digest,
    ],
    [
      'adds a list with a name',
      () => client.addDigestSource({ url: 'https://jobs.example/acme', name: 'Acme' }),
      'POST /api/digest/sources',
      { url: 'https://jobs.example/acme', name: 'Acme' },
      digest,
    ],
    [
      'adds a list without a name',
      () => client.addDigestSource({ url: 'https://jobs.example/acme', name: '' }),
      'POST /api/digest/sources',
      { url: 'https://jobs.example/acme' },
      digest,
    ],
    [
      'removes a list',
      () => client.removeDigestSource('a/b'),
      'DELETE /api/digest/sources/a%2Fb',
      undefined,
      digest,
    ],
    [
      'sends a copied page',
      () => client.readCopiedPage(page),
      'POST /api/digest/copied-page',
      page,
      { digest, read: 25, added: 3, known: 2, left_out: 20 },
    ],
    [
      'asks for a job',
      () => client.fetchFoundJob('j-1'),
      'GET /api/digest/jobs/j-1',
      undefined,
      makeFoundJobDetails(),
    ],
    [
      'reads the page of a job',
      () => client.readFoundJob('j-1'),
      'POST /api/digest/jobs/j-1/text',
      {},
      makeFoundJobDetails(),
    ],
    [
      'stores a decision',
      () => client.decideOnJob('j-1', 'dismissed'),
      'PUT /api/digest/jobs/j-1/decision',
      { decision: 'dismissed' },
      makeFoundJob({ decision: 'dismissed' }),
    ],
    [
      'adds a job to the applications',
      () => client.addFoundJobToApplications('j-1'),
      'POST /api/digest/jobs/j-1/application',
      {},
      { id: 'a-1' },
    ],
    [
      'adds a job with what its list does not say',
      () => client.addFoundJobToApplications('j-1', { country: 'France' }),
      'POST /api/digest/jobs/j-1/application',
      { country: 'France' },
      { id: 'a-1' },
    ],
  ])('%s', async (_what, send, request, body, answer) => {
    const fetchMock = answerWith(answer);
    await expect(send()).resolves.toEqual(answer);
    expect(requestOf(fetchMock)).toEqual({ request, body });
  });

  it('says why something was refused, in the words of the service', async () => {
    answerWith({ detail: 'Both looks of today are used.' }, 409);
    await expect(client.streamJobLook(false, vi.fn())).rejects.toEqual(
      new ApiError('Both looks of today are used.', 409),
    );
    answerWith({ detail: 'This list was not added by you.' }, 422);
    await expect(client.removeDigestSource('acme')).rejects.toThrow(
      'This list was not added by you.',
    );
  });

  it('reports what a look finds while it reads', async () => {
    const sent: LookEvent[] = [
      makeProgress(),
      makeProgress({ done: 4 }),
      { event: 'done', data: { digest } },
    ];
    const frames = sent.map(
      ({ event, data }) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
    );
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(frames.join('')));
    vi.stubGlobal('fetch', fetchMock);
    const events: LookEvent[] = [];
    await client.streamJobLook(true, (event) => events.push(event));
    expect(events).toEqual(sent);
    expect(requestOf(fetchMock)).toEqual({
      request: 'POST /api/digest/look',
      body: { goes_on: true },
    });
  });
});
