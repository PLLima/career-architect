/** An invented Job Digest: many lists, jobs with long titles and a job in many places. */
const list = (length, make) => Array.from({ length }, (_, index) => make(index));
const YESTERDAY = new Date(Date.now() - 86_400_000).toISOString();

const TITLES = [
  'Simulation Intern',
  'Quantitative Researcher Internship, Systematic Strategies and Market Microstructure, Summer 2027 (m/f/d)',
  'Stage de fin d’études : vérification formelle de logiciels embarqués pour satellites (H/F)',
  'Graduate Software Engineer',
  'Apprentice in Machine Learning for Autonomous Systems',
  'Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamten-Praktikum',
];
const COMPANIES = [
  'Acme Aerospace Research',
  'Beta Trading',
  'Gamma Robotics and Autonomous Systems International',
  'Delta Cloud',
];
const COUNTRIES = [
  'France', 'Germany', 'Switzerland', 'United Kingdom', 'Netherlands', 'Belgium', 'Luxembourg',
  'Spain', 'Portugal', 'Italy', 'Austria', 'Ireland', 'Denmark', 'Sweden', 'Norway', 'Finland',
  'Poland', 'Czechia', 'Hungary', 'Greece', 'Romania', 'Estonia', 'Latvia', 'Lithuania',
  'Brazil', 'Canada', 'United States', 'Japan', 'Singapore', 'Australia',
];
const FIELDS = [
  ['f0', 'Compilers and Formal Methods 0', 'focus_area'],
  ['f1', 'Compilers and Formal Methods 1', 'focus_area'],
  ['machine_learning', 'Machine Learning', 'extra'],
  ['quant', 'Quantitative Finance', 'extra'],
  ['software', 'Software Engineering', 'extra'],
  ['data', 'Data', 'extra'],
  ['aerospace', 'Aerospace and Defense', 'extra'],
  ['robotics', 'Robotics and Autonomous Systems', 'extra'],
];
const LEVELS = ['strong', 'good', 'partial', 'weak'];

const job = (index) => ({
  id: `job-${index}`,
  title: TITLES[index % TITLES.length],
  company: COMPANIES[index % COMPANIES.length],
  // One of them is offered in every country.
  places: index === 1 ? COUNTRIES.map((country) => `Capital, ${country}`) : ['Toulouse, France'],
  countries: index === 1 ? COUNTRIES : ['France'],
  where: (index === 1 ? COUNTRIES : ['France']).map((country) => ({
    country,
    region: country === 'France' ? 'Auvergne-Rhône-Alpes' : '',
  })),
  workplace: ['', 'Hybrid', 'Remote'][index % 3],
  contract: 'Internship',
  works: [null, 'hybrid', 'remote'][index % 3],
  contracts: index % 4 === 1 ? ['fixed_term'] : [],
  hours: index % 2 ? ['full_time', 'part_time'] : [],
  pay: index % 3 === 1 ? { least: 1_200, most: 1_650, currency: 'EUR', per: 'month' } : null,
  starts: ['', '2027-03', 'now'][index % 3],
  lasts: index % 3 === 1 ? { least: 4, most: 6 } : null,
  experience: index % 5 === 2 ? 2 : null,
  open: index % 4 === 0 ? ['workplace', 'pay', 'start', 'duration'] : [],
  level: ['internship', 'unclear', 'graduate', 'apprenticeship', 'regular'][index % 5],
  fields: index === 1 ? FIELDS.map(([, name]) => name) : [FIELDS[index % FIELDS.length][1]],
  url: `https://jobs.example/${index}`,
  posted_at: index % 4 ? '2026-12-20' : null,
  first_seen_at: '2026-12-20T08:00:00+00:00',
  is_new: index % 3 === 1,
  is_closed: index % 10 === 9,
  decision: ['none', 'saved', 'none', 'none', 'none', 'none', 'dismissed'][index % 7],
  application_id: index % 8 === 2 ? 'app-1' : null,
  sources: [index % 5 ? COMPANIES[index % COMPANIES.length] : 'Example Network'],
  has_text: true,
  fit: { score: 97 - 2 * index, level: LEVELS[Math.min(3, Math.floor(index / 10))] },
  notes:
    index % 5 === 1
      ? [
          'It asks for a PhD, and your Career Database names a master’s degree as the highest one.',
          'It starts in January 2027.',
        ]
      : [],
});

/** One of them says neither who offers it nor where it is. */
const JOBS = list(42, job).map((one) =>
  one.id === 'job-3' ? { ...one, company: '', places: [], countries: [] } : one,
);

const STATES = [
  { status: 'read' },
  { status: 'read', left_out: 3 },
  {
    status: 'partly',
    message: 'The site ended the list after 3,000 jobs, so the rest of it could not be read.',
    total: 13_432,
    read: 3_000,
    left_out: 100,
  },
  {
    status: 'refused',
    message:
      'The site answered that the app reads too much, so it waits until tomorrow. Its jobs are from December 24, 2026.',
  },
  { status: 'gone', message: 'This list is no longer at its address.' },
];
const GROUPS = ['job_sites', 'quant', 'technology', 'industry'];

function source(index) {
  const { left_out: left = 0, ...state } = STATES[index % STATES.length];
  return {
    key: `list-${index}`,
    name: `${COMPANIES[index % COMPANIES.length]} ${index + 1}`,
    url: `https://lists.example/${index}`,
    group: GROUPS[Math.floor(index / 19)],
    is_on: index % 6 !== 5,
    read_at: YESTERDAY,
    message: '',
    total: 1_200,
    read: 1_200,
    fitting: index % 4,
    left_out: list(left, (number) => ({
      title: TITLES[number % TITLES.length],
      url: `https://jobs.example/left/${number}`,
      why: ['field', 'word', 'country'][number % 3],
    })),
    ...state,
  };
}

const OWN_LIST = {
  ...source(0),
  key: 'own-1',
  name: 'invented-company-with-a-very-long-name-and-its-graduate-programmes.example',
  group: 'own',
};

const SETTINGS = {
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
};

const DIGEST = {
  settings: SETTINGS,
  defaults: { fields: ['f0', 'f1', 'machine_learning', 'quant'], levels: ['internship', 'graduate'] },
  fields: FIELDS.map(([key, name, from], index) => ({
    key,
    name,
    from,
    chapter: ['Computers and Data', 'Engineering and Science'][index % 2],
  })),
  sources: [...list(75, source), OWN_LIST],
  searches: ['Example Network', 'Example Search', 'Example Jobs for Graduates'].flatMap((site) =>
    FIELDS.slice(0, 5).flatMap(([, field]) =>
      ['France', ''].map((country) => ({
        site,
        field,
        country,
        url: `https://${site.toLowerCase().replaceAll(' ', '-')}.example/jobs?q=${encodeURIComponent(field + country)}`,
      })),
    ),
  ),
  jobs: JOBS,
  hidden: [
    { why: 'age', count: 128 },
    { why: 'region', count: 41 },
  ],
  look: {
    state: 'finished',
    last_at: YESTERDAY,
    is_due: false,
    needs_wish: false,
    left_today: 1,
    read_jobs: 48_212,
    waiting_pages: 12,
  },
};

/** What a scene shows instead: only what differs from the usual. */
export const DIGEST_STATES = {
  first: {
    jobs: [],
    look: { state: 'never', last_at: null, is_due: true, left_today: 2, read_jobs: 0 },
  },
  noWish: {
    jobs: [],
    defaults: { fields: [], levels: ['regular', 'senior', 'lead'] },
    look: { state: 'never', last_at: null, needs_wish: true, left_today: 2, read_jobs: 0 },
  },
  due: { look: { is_due: true, left_today: 2 } },
  elsewhere: { look: { state: 'running' } },
  unfinished: { look: { state: 'unfinished' } },
  noJobs: { jobs: [], look: { waiting_pages: 0, left_today: 0 } },
  manyWishes: {
    settings: {
      ...SETTINGS,
      fields: FIELDS.map(([key]) => key),
      levels: ['internship', 'apprenticeship', 'graduate', 'regular'],
      places: COUNTRIES.map((country) => ({ country, regions: [] })),
      also: ['compiler', 'summer analyst'],
      never: ['sales'],
    },
  },
};

export const lookProgress = {
  event: 'progress',
  data: {
    done: 41,
    total: 63,
    source: 'Gamma Robotics and Autonomous Systems International',
    read_jobs: 31_212,
    new_jobs: 14,
  },
};

const TEXT =
  'You will build and prove simulators of satellites together with our engineers in Toulouse. ';

// A posting in the parts of its standard form, with headings and words without a break.
export const FORM = [
  { part: 'summary', lines: [TEXT, TEXT].map((text) => ({ text, is_heading: false })) },
  {
    part: 'responsibilities',
    lines: [
      { text: 'Développement et industrialisation des démonstrateurs :', is_heading: true },
      { text: TEXT, is_heading: false },
      { text: 'https://example.com/a-long-link/that-has-no/place-to-break-anywhere', is_heading: false },
      { text: 'Documentation :', is_heading: true },
      { text: TEXT, is_heading: false },
    ],
  },
  { part: 'requirements', lines: [{ text: TEXT.repeat(3), is_heading: false }] },
  {
    part: 'tools',
    lines: ['Python', 'ContinuousIntegrationAndDeliveryPlatformWithALongName', 'C++'].map((text) => ({
      text,
      is_heading: false,
    })),
  },
  { part: 'conditions', lines: [{ text: 'Durée : 6 mois', is_heading: false }] },
];

const REASONS = [
  {
    name: 'field',
    percent: 100,
    share: 60,
    met: ['Compilers and Formal Methods 0', 'Software Engineering'],
    missing: [],
    reason: 'The title names it.',
  },
  {
    name: 'skills',
    percent: 44,
    share: 40,
    met: ['Python', 'C++', 'Formal Verification (SMT)', 'Distributed Systems Architecture'],
    missing: ['Rust', 'Coq', 'Kubernetes', 'Field-Programmable Gate Arrays (FPGA)'],
    reason: 'Of the 8 tools that the text names, 4 are in your Career Database.',
  },
];

/** The answer to a request of the Job Digest and its status, or nothing for another path. */
export function answerDigest(path, method, body) {
  const [, part, id, action] = /^\/api\/digest(?:\/([a-z-]+))?(?:\/([^/]+))?(?:\/([a-z]+))?$/.exec(path) ?? [];
  if (!path.startsWith('/api/digest')) {
    return undefined;
  }
  const found = DIGEST.jobs.find((one) => one.id === id);
  switch (`${method} ${part ?? ''} ${action ?? ''}`.trim()) {
    case 'POST sources':
      return [{ detail: 'No list of jobs was found on this page.' }, 422];
    case 'POST copied-page':
      return [{ digest: DIGEST, read: 25, added: 14, known: 3, left_out: 8 }];
    case 'GET jobs':
      return [{ ...found, text: `${TEXT.repeat(4)}\n\n`.repeat(12), form: FORM, fit_parts: REASONS }];
    case 'PUT jobs decision':
      return [{ ...found, decision: JSON.parse(body).decision }];
    case 'POST jobs application':
      return [{ detail: 'The database cannot be reached. Nothing was changed.' }, 503];
    default:
      return [DIGEST];
  }
}
