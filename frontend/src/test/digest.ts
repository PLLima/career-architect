import type {
  Digest,
  DigestSettings,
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
  where: [{ country: 'France', region: 'Occitanie' }],
  workplace: '',
  contract: 'Internship',
  works: null,
  contracts: [],
  hours: [],
  pay: null,
  starts: '',
  lasts: null,
  experience: null,
  open: [],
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
  text: 'Your missions\nYou will build simulators in Python.',
  form: [
    {
      part: 'responsibilities',
      lines: [
        { text: 'Simulators', is_heading: true },
        { text: 'You will build simulators in Python.', is_heading: false },
      ],
    },
    { part: 'tools', lines: [{ text: 'Python', is_heading: false }] },
  ],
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

/** Whole countries, as somebody chose them. */
export const wholeCountries = (...names: string[]) =>
  names.map((country) => ({ country, regions: [] }));

/** Settings without any wish. */
export const makeSettings = (patch: Partial<DigestSettings> = {}): DigestSettings => ({
  starts_by_itself: true,
  fields: null,
  levels: null,
  places: [],
  workplaces: [],
  posted_within: null,
  also: [],
  never: [],
  not_at: [],
  contracts: [],
  hours: [],
  pay: null,
  starts: null,
  lasts: null,
  experience: null,
  only_my_languages: false,
  needs_permit: false,
  ...patch,
});

/** A digest whose look of the day is done. */
export const makeDigest = ({ look, ...patch }: Partial<Omit<Digest, 'look'>> & {
  look?: Partial<Digest['look']>;
} = {}): Digest => ({
  settings: makeSettings(),
  defaults: { fields: ['machine_learning', 'quant'], levels: ['internship'] },
  fields: [
    {
      key: 'machine_learning',
      name: 'Machine Learning',
      chapter: 'Computers and Data',
      from: 'focus_area',
    },
    { key: 'quant', name: 'Quantitative Finance', chapter: 'Money and Business', from: 'extra' },
    { key: 'data', name: 'Data', chapter: 'Computers and Data', from: 'extra' },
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
  hidden: [],
  ...patch,
  look: {
    state: 'finished',
    last_at: '2026-12-24T08:00:00+00:00',
    is_due: false,
    needs_wish: false,
    left_today: 1,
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
    new_jobs: 2,
    ...patch,
  },
});
