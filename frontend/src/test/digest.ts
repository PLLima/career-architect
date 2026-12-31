import type {
  Digest,
  DigestProgress,
  DigestSearches,
  DigestSettings,
  DigestSource,
  DigestSources,
  FoundJob,
  FoundJobDetails,
  ListCheck,
  LookEvent,
  SearchSite,
} from '../api/digestTypes';

/** An open job of an invented employer, found on the day of the tests. */
export const makeFoundJob = ({
  title = 'Simulation Intern',
  company = 'Acme Robotics',
  ...patch
}: Partial<FoundJob> = {}): FoundJob => ({
  id: 'j-1',
  title,
  company,
  shown_title: title,
  shown_company: company,
  company_group: company,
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
  credits: [],
  ...patch,
});

/** A list that was read on the day of the tests. */
export const makeSource = (patch: Partial<DigestSource> = {}): DigestSource => ({
  key: 'acme',
  name: 'Acme Robotics',
  url: 'https://jobs.example/acme',
  sector: 'industry',
  countries: ['France', 'Germany'],
  is_everywhere: false,
  fields: ['Mechanical Engineering'],
  is_on: true,
  is_wanted: true,
  read_at: '2026-12-24T08:00:00+00:00',
  status: 'read',
  is_newest: false,
  message: '',
  total: 1200,
  read: 1200,
  fitting: 3,
  left_out: [],
  credit: '',
  ...patch,
});

/** Lists of three sectors, one of them not in use, and none that a person added. */
export const makeSources = (patch: Partial<DigestSources> = {}): DigestSources => ({
  sectors: [
    { key: 'own', name: 'Added by you' },
    { key: 'job_sites', name: 'Job sites' },
    { key: 'finance', name: 'Banks and investment' },
    { key: 'industry', name: 'Aerospace and defense' },
  ],
  sources: [
    makeSource(),
    makeSource({ key: 'beta', name: 'Beta Trading', sector: 'finance', fitting: 0 }),
    makeSource({ key: 'boards', name: 'Example Jobs', sector: 'job_sites', is_on: false }),
  ],
  ...patch,
});

/** What the app finds when it reads a list once. */
export const makeListCheck = (patch: Partial<ListCheck> = {}): ListCheck => ({
  url: 'https://careers.example/jobs',
  name: 'Careers Example',
  total: 40,
  read: 40,
  is_whole: true,
  is_newest: false,
  has_texts: true,
  fitting: 3,
  titles: ['Simulation Intern', 'Accountant'],
  message: '',
  ...patch,
});

/** A site that a person opens, with one search. */
export const makeSite = (patch: Partial<SearchSite> = {}): SearchSite => ({
  key: 'network',
  name: 'Example Network',
  kind: 'job_site',
  sectors: [],
  fields: [],
  countries: [],
  is_wanted: true,
  searches: [
    {
      label: 'Machine Learning in France',
      field: 'Machine Learning',
      country: 'France',
      url: 'https://network.example/jobs?q=ml',
    },
  ],
  url: 'https://network.example',
  why: 'closed',
  is_tried: true,
  note: '',
  ...patch,
});

/** A job site for everything, a hospital, and a site that does not fit. */
export const makeSearches = (patch: Partial<DigestSearches> = {}): DigestSearches => ({
  sectors: [
    { key: 'health', name: 'Health and care' },
    { key: 'public', name: 'Public service' },
  ],
  sites: [
    makeSite(),
    makeSite({
      key: 'clinic',
      name: 'Example Clinic',
      kind: 'employer',
      sectors: ['health'],
      fields: ['Nursing'],
      countries: ['France'],
      searches: [],
      url: 'https://clinic.example/careers',
      why: 'browser_only',
      is_tried: false,
      note: 'Choose the town first.',
    }),
    makeSite({
      key: 'town',
      name: 'Example Town Hall',
      sectors: ['public'],
      countries: ['Germany'],
      is_wanted: false,
      searches: [],
      url: 'https://town.example/jobs',
      why: 'account',
    }),
  ],
  ...patch,
});

/** Whole countries, as somebody chose them. */
export const wholeCountries = (...names: string[]) =>
  names.map((country) => ({ country, regions: [] }));

/** Settings without any wish. */
export const makeSettings = (patch: Partial<DigestSettings> = {}): DigestSettings => ({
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
  jobs: [makeFoundJob()],
  hidden: [],
  not_kept: 0,
  ...patch,
  look: {
    state: 'finished',
    last_at: '2026-12-24T08:00:00+00:00',
    is_due: false,
    needs_wish: false,
    starts_by_itself: true,
    reads_all: false,
    lists: 2,
    lists_on: 2,
    problems: 0,
    read_jobs: 1200,
    waiting_pages: 0,
    ...look,
  },
});

/** What the service says while it reads the lists. */
export const makeProgress = (patch: Partial<DigestProgress> = {}): LookEvent => ({
  event: 'progress',
  data: {
    phase: 'lists',
    done: 1,
    total: 4,
    source: 'Acme Robotics',
    read_jobs: 1200,
    new_jobs: 2,
    ...patch,
  },
});
