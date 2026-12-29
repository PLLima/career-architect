import type {
  Digest,
  DigestSource,
  FoundJob,
  FoundJobDetails,
  LookEvent,
} from '../api/digestTypes';

/** An open job of an invented employer, found on the day of the tests. */
export const makeFoundJob = (patch: Partial<FoundJob> = {}): FoundJob => ({
  id: 'j-1',
  title: 'Simulation Intern',
  company: 'Acme Robotics',
  places: ['Toulouse, France'],
  countries: ['France'],
  workplace: '',
  contract: 'Internship',
  level: 'internship',
  fields: ['Machine Learning'],
  url: 'https://jobs.example/acme/1',
  posted_at: '2026-12-20',
  first_seen_at: '2026-12-24T08:00:00+00:00',
  is_new: false,
  is_closed: false,
  decision: 'none',
  application_id: null,
  sources: ['Acme Robotics'],
  has_text: true,
  fit: { score: 72, level: 'good' },
  notes: [],
  ...patch,
});

/** The same job with its text and what its number is made of. */
export const makeFoundJobDetails = (patch: Partial<FoundJobDetails> = {}): FoundJobDetails => ({
  ...makeFoundJob(),
  text: 'You will build simulators in Python.',
  fit_parts: [
    {
      name: 'field',
      percent: 100,
      share: 50,
      met: ['Machine Learning'],
      missing: [],
      reason: 'The title names it.',
    },
    {
      name: 'skills',
      percent: 44,
      share: 50,
      met: ['Python', 'C++'],
      missing: ['Rust'],
      reason: '',
    },
  ],
  ...patch,
});

/** A list that was read on the day of the tests. */
export const makeSource = (patch: Partial<DigestSource> = {}): DigestSource => ({
  key: 'acme',
  name: 'Acme Robotics',
  url: 'https://jobs.example/acme',
  group: 'industry',
  is_on: true,
  read_at: '2026-12-24T08:00:00+00:00',
  status: 'read',
  message: '',
  total: 1200,
  read: 1200,
  fitting: 3,
  left_out: [],
  ...patch,
});

/** A digest whose look of the day is done. */
export const makeDigest = ({ look, ...patch }: Partial<Omit<Digest, 'look'>> & {
  look?: Partial<Digest['look']>;
} = {}): Digest => ({
  settings: {
    starts_by_itself: true,
    fields: null,
    levels: null,
    countries: [],
    also: [],
    never: [],
  },
  defaults: { fields: ['machine_learning', 'quant'], levels: ['internship'] },
  fields: [
    { key: 'machine_learning', name: 'Machine Learning', from: 'focus_area' },
    { key: 'quant', name: 'Quantitative Finance', from: 'extra' },
    { key: 'data', name: 'Data', from: 'extra' },
  ],
  sources: [
    makeSource(),
    makeSource({ key: 'beta', name: 'Beta Trading', group: 'quant', fitting: 0 }),
    makeSource({ key: 'boards', name: 'Example Jobs', group: 'job_sites', is_on: false }),
  ],
  searches: [
    {
      site: 'Example Network',
      field: 'Machine Learning',
      country: 'France',
      url: 'https://network.example/jobs?q=ml',
    },
    {
      site: 'Example Search',
      field: 'Quantitative Finance',
      country: '',
      url: 'https://search.example/jobs?q=quant',
    },
  ],
  jobs: [makeFoundJob()],
  ...patch,
  look: {
    state: 'finished',
    last_at: '2026-12-24T08:00:00+00:00',
    is_due: false,
    left_today: 1,
    new_jobs: 1,
    read_jobs: 1200,
    waiting_pages: 0,
    ...look,
  },
});

/** What the service says while it reads the lists. */
export const makeProgress = (
  patch: Partial<Extract<LookEvent, { event: 'progress' }>['data']> = {},
): LookEvent => ({
  event: 'progress',
  data: {
    done: 1,
    total: 4,
    source: 'Acme Robotics',
    read_jobs: 1200,
    fitting: 3,
    new_jobs: 2,
    ...patch,
  },
});
