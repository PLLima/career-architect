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
/** The chapters of the fields of work with as many fields as the service has. */
const CHAPTERS = {
  '': ['Compilers and Formal Methods', 'Simulation of Autonomous Vehicles and Satellites'],
  'Computers and Data': [
    'Software Engineering', 'Data', 'Machine Learning and AI', 'Systems, Cloud and IT Support',
    'Embedded, Chips and Robotics', 'Cybersecurity', 'Games', 'Product Management',
  ],
  'Engineering and Science': [
    'Mechanical, Aerospace and Automotive Engineering', 'Electrical and Electronics Engineering',
    'Chemistry and Process Engineering', 'Energy and Environment', 'Science and Research',
  ],
  'Building, Making and Moving': [
    'Purchasing and Logistics', 'Construction and Civil Engineering', 'Manufacturing and Quality',
    'Skilled Trades and Maintenance', 'Farming, Nature and Animals', 'Driving, Aviation and Shipping',
  ],
  'Money and Business': [
    'Quantitative Finance', 'Finance, Accounting and Tax', 'Banking and Investment', 'Insurance',
    'Consulting and Strategy', 'Project Management', 'Administration and Operations',
    'People and Recruiting', 'Law and Compliance', 'Real Estate and Facilities',
  ],
  'Selling and Service': [
    'Sales and Business Development', 'Marketing and Communication', 'Customer Service',
    'Shops and Retail', 'Hotels, Restaurants and Travel',
  ],
  'Science and Health': [
    'Biology, Pharmacy and Medical Devices', 'Hospitals and Health Care', 'Social Work and Care',
  ],
  'People and Public Life': [
    'Education and Training', 'Public Service and Policy',
    'Security Guards, Police and Emergency Services',
  ],
  'Arts, Media and Design': [
    'Design and User Experience', 'Architecture and Urban Planning', 'Sport, Beauty and Wellness',
    'Writing, Media and Languages', 'Film, Music, Arts and Culture',
  ],
};
const FIELDS = Object.entries(CHAPTERS).flatMap(([chapter, names]) =>
  names.map((name) => ({
    key: name.toLowerCase().replaceAll(/[^a-z]+/g, '_'),
    name,
    chapter,
    from: chapter ? 'extra' : 'focus_area',
  })),
);
const FIELD_NAMES = FIELDS.map(({ name }) => name);
const LEVELS = ['strong', 'good', 'partial', 'weak'];

const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

const job = (index) => ({
  id: `job-${index}`,
  title: `${TITLES[index % TITLES.length]} - Engineering - Toulouse, France - ACME`,
  company: `${COMPANIES[index % COMPANIES.length].toUpperCase()} - Internships`,
  shown_title: TITLES[index % TITLES.length].replace(/ \([^)]*\)$/, ''),
  shown_company: COMPANIES[index % COMPANIES.length],
  company_group: index % 4 === 2 ? 'Gamma' : COMPANIES[index % COMPANIES.length],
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
  fields: index === 1 ? FIELD_NAMES.slice(0, 8) : [FIELD_NAMES[index % 8]],
  url: `https://jobs.example/${index}`,
  // A few on each day, so that the newest are the ones with the lowest numbers.
  posted_at: index % 4 ? daysAgo(Math.floor(index / 4)) : null,
  first_seen_at: `${daysAgo(Math.floor(index / 4))}T12:00:00+00:00`,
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
  one.id === 'job-3'
    ? { ...one, company: '', shown_company: '', company_group: '', places: [], countries: [] }
    : one,
);

const CREDIT =
  'Contains public sector information of an invented country, licensed under its Open Government Licence v3.0.';
const STATES = [
  { status: 'read' },
  { status: 'read', left_out: 3 },
  {
    status: 'partly',
    message: 'The site ended the list after 3,000 jobs, so the rest of it could not be read.',
    total: 13_432,
    read: 3_000,
    left_out: 25,
  },
  { status: 'read', total: 91_250, read: 1_000, is_newest: true },
  {
    status: 'refused',
    message:
      'The site answered that the app reads too much, so it waits until tomorrow. Its jobs are from December 24, 2026.',
  },
  { status: 'never', read_at: null, total: 0, read: 0, fitting: 0 },
  { status: 'gone', message: 'This list is no longer at its address.' },
];

/** As many sectors and lists as the service has. */
const SECTORS = {
  own: 'Added by you',
  job_sites: 'Job sites with many employers',
  health: 'Health and care',
  education: 'Education',
  public: 'Public service',
  nonprofit: 'Charities and international organizations',
  research: 'Research',
  building: 'Building and real estate',
  industry: 'Industry and engineering',
  energy: 'Energy and environment',
  mobility: 'Cars, trains and bicycles',
  aerospace: 'Aerospace and defense',
  logistics: 'Transport and logistics',
  retail: 'Shops and consumer goods',
  food: 'Food and restaurants',
  travel: 'Hotels, travel and leisure',
  media: 'Media, culture and sports',
  marketing: 'Marketing and design',
  games: 'Video games',
  banking: 'Banks, insurance and payments',
  trading: 'Trading and investment',
  consulting: 'Consulting and accounting',
  legal: 'Law',
  staffing: 'Recruitment agencies',
  pharma: 'Medicines and medical devices',
  software: 'Software and internet',
  ai: 'Artificial intelligence and robotics',
  cyber: 'Cybersecurity',
  chips: 'Computer chips and electronics',
  telecom: 'Telephone and internet providers',
};
const SECTOR_KEYS = Object.keys(SECTORS);
const sectorsOf = (keys) => keys.map((key) => ({ key, name: SECTORS[key] }));

function source(index) {
  const { left_out: left = 0, ...state } = STATES[index % STATES.length];
  return {
    key: `list-${index}`,
    name: `${COMPANIES[index % COMPANIES.length]} ${index + 1}`,
    url: `https://lists.example/${index}`,
    // Some chapters are much longer than others.
    sector: SECTOR_KEYS[1 + (Math.floor(Math.sqrt(index * 7)) % (SECTOR_KEYS.length - 1))],
    countries: list(index % 5, (number) => COUNTRIES[(index + number * 7) % COUNTRIES.length]),
    is_everywhere: index % 11 === 4,
    fields: list(index % 4, (number) => FIELD_NAMES[2 + ((index + number * 5) % 45)]),
    is_on: index % 19 !== 5,
    is_wanted: index % 8 === 1,
    read_at: YESTERDAY,
    is_newest: false,
    message: '',
    total: 1_200,
    read: 1_200,
    fitting: index % 4,
    credit: index % 6 === 2 ? CREDIT : '',
    left_out: list(left, (number) => ({
      title: TITLES[number % TITLES.length],
      url: `https://jobs.example/left/${number}`,
      why: ['field', 'word', 'country'][number % 3],
    })),
    ...state,
  };
}

const OWN_LISTS = [2, 0].map((state, index) => ({
  ...source(state),
  key: `own-${index}`,
  name: [
    'invented-company-with-a-very-long-name-and-its-graduate-programmes.example',
    'My Hospital',
  ][index],
  sector: 'own',
  is_on: true,
  is_wanted: true,
}));
const LISTS = {
  sectors: sectorsOf(SECTOR_KEYS),
  sources: [...OWN_LISTS, ...list(3_600, source)],
};

const SITE_NAMES = [
  'Example Network', 'Example Search', 'Example Jobs for Graduates', 'Invented Hospital Group',
  'National Employment Agency of an Invented Country', 'Town Hall',
];
const WHY = ['closed', 'browser_only', 'account', 'unread'];
const site = (index) => {
  const count = [3, 0, 12, 1][index % 4];
  const isWanted = index % 9 === 0 || index < 12;
  return {
    key: `site-${index}`,
    name: `${SITE_NAMES[index % SITE_NAMES.length]} ${index + 1}`,
    kind: index % 3 === 2 ? 'employer' : 'job_site',
    sectors: index % 4 === 0 ? [] : [SECTOR_KEYS[2 + (index % (SECTOR_KEYS.length - 2))]],
    fields: index % 3 ? [FIELD_NAMES[2 + (index % 45)]] : [],
    countries: index % 5 ? [COUNTRIES[index % COUNTRIES.length]] : [],
    is_wanted: isWanted,
    searches: isWanted
      ? list(count, (number) => ({
          label: `${FIELD_NAMES[number % 4]} in ${COUNTRIES[number % 3]}`,
          field: FIELD_NAMES[number % 4],
          country: COUNTRIES[number % 3],
          url: `https://site-${index}.example/jobs?q=${number}`,
        }))
      : [],
    url: `https://site-${index}.example`,
    why: WHY[index % WHY.length],
    is_tried: index % 7 !== 3,
    note: index % 6 === 1 ? 'Choose the town on the first page; the address cannot do it.' : '',
  };
};
const SITES = {
  sectors: sectorsOf(SECTOR_KEYS.slice(2)),
  sites: list(420, site),
};

/** What a list has that somebody wants to add. */
const LIST_CHECK = {
  url: 'https://careers.example/en/jobs/search?q=engineer',
  name: 'Example Careers',
  total: 13_432,
  read: 1_000,
  is_whole: false,
  is_newest: true,
  has_texts: false,
  fitting: 12,
  titles: TITLES.slice(0, 5),
  message: 'The site asks programs to wait ten seconds between two pages, so a look takes longer here.',
};

const SETTINGS = {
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
  defaults: { fields: FIELDS.slice(0, 2).map(({ key }) => key), levels: ['internship', 'graduate'] },
  fields: FIELDS,
  jobs: JOBS,
  hidden: [
    { why: 'age', count: 1_128 },
    { why: 'region', count: 41 },
    { why: 'experience', count: 12 },
    { why: 'pay', count: 7 },
    { why: 'permit', count: 1 },
  ],
  not_kept: 312,
  look: {
    state: 'finished',
    last_at: YESTERDAY,
    is_due: false,
    needs_wish: false,
    starts_by_itself: true,
    reads_all: false,
    lists: 1_212,
    lists_on: 3_413,
    problems: 37,
    read_jobs: 1_048_212,
    waiting_pages: 12,
  },
};

/** What a scene shows instead: only what differs from the usual. */
export const DIGEST_STATES = {
  first: {
    jobs: [],
    look: { state: 'never', last_at: null, is_due: true, read_jobs: 0 },
  },
  noWish: {
    jobs: [],
    defaults: { fields: [], levels: ['regular', 'senior', 'lead'] },
    look: { state: 'never', last_at: null, needs_wish: true, read_jobs: 0 },
  },
  due: { look: { is_due: true } },
  elsewhere: { look: { state: 'running' } },
  unfinished: { look: { state: 'unfinished' } },
  noJobs: { jobs: [], look: { waiting_pages: 0, problems: 0 } },
  manyWishes: {
    settings: {
      ...SETTINGS,
      fields: FIELDS.map(({ key }) => key),
      levels: ['internship', 'apprenticeship', 'graduate', 'regular'],
      // A whole country next to some regions of another one.
      places: COUNTRIES.map((country) => ({
        country,
        regions: country === 'France' ? ['Occitanie', 'Provence-Alpes-Côte d’Azur'] : [],
      })),
      workplaces: ['hybrid', 'remote'],
      posted_within: 14,
      also: ['compiler', 'summer analyst', 'formal verification of embedded systems'],
      never: ['sales'],
      not_at: ['Example Company', 'Gamma Robotics and Autonomous Systems International'],
      contracts: ['fixed_term', 'permanent'],
      hours: ['full_time'],
      pay: { amount: 1200, currency: 'EUR', per: 'month' },
      starts: { first: '2027-03', last: '2027-09' },
      lasts: { least: 4, most: 6 },
      experience: 2,
      only_my_languages: true,
    },
  },
};

export const lookProgress = {
  event: 'progress',
  data: {
    phase: 'lists',
    done: 841,
    total: 1_212,
    source: 'Gamma Robotics and Autonomous Systems International',
    read_jobs: 431_212,
    new_jobs: 214,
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
    met: ['Compilers and Formal Methods', 'Software Engineering'],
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

const REGIONS = [
  'Auvergne-Rhône-Alpes', 'Brittany', 'Burgundy-Franche-Comté', 'Corsica', 'Grand Est',
  'Hauts-de-France', 'Ile-de-France', 'Normandy', 'Nouvelle-Aquitaine', 'Occitanie',
  'Pays de la Loire', 'Provence-Alpes-Côte d’Azur',
];

const switched = ({ keys, is_on: isOn }) => {
  const chosen = new Set(keys);
  return {
    ...LISTS,
    sources: LISTS.sources.map((one) => (chosen.has(one.key) ? { ...one, is_on: isOn } : one)),
  };
};

/** The answer to a request of the Job Digest and its status, or nothing for another path. */
export function answerDigest(path, method, body) {
  const [, part, id, action] = /^\/api\/digest(?:\/([a-z-]+))?(?:\/([^/]+))?(?:\/([a-z]+))?$/.exec(path) ?? [];
  if (!path.startsWith('/api/digest')) {
    return undefined;
  }
  const found = DIGEST.jobs.find((one) => one.id === id);
  switch (`${method} ${part ?? ''} ${action ?? ''}`.trim()) {
    case 'GET sources':
      return [LISTS];
    case 'PUT sources':
      return [switched(JSON.parse(body))];
    // Reading the list at an address, which works for one of them.
    case 'POST sources':
      return id && JSON.parse(body).url === LIST_CHECK.url
        ? [LIST_CHECK]
        : [{ detail: 'No list of jobs was found on this page.' }, 422];
    case 'POST sources check':
      return [{ detail: 'The site cannot be reached at the moment.' }, 422];
    case 'GET searches':
      return [SITES];
    case 'GET regions':
      return [{ country: '', regions: REGIONS }];
    case 'POST copied-page':
      return [{ digest: DIGEST, read: 25, added: 14, known: 3, left_out: 8 }];
    case 'GET jobs':
      return [{ ...found, text: `${TEXT.repeat(4)}\n\n`.repeat(12), form: FORM, fit_parts: REASONS, credits: [CREDIT] }];
    case 'PUT jobs decision':
      return [{ ...found, decision: JSON.parse(body).decision }];
    case 'POST jobs application':
      return [{ detail: 'The database cannot be reached. Nothing was changed.' }, 503];
    default:
      return [DIGEST];
  }
}
