import { answerDigest, FORM } from './digest.mjs';

/** Invented answers of the background service, long enough to test every view. */
const API_PORT = '8000';
const same = (en, fr = en, pt = en) => ({ en, fr, 'pt-br': pt });
const list = (length, make) => Array.from({ length }, (_, index) => make(index));

const SKILLS = [
  'Python',
  'TypeScript',
  'React & Next.js',
  'Google Cloud Platform',
  'Formal Verification (SMT)',
  'Distributed Systems Architecture',
  'Docker',
  'C++',
  'Embedded Linux',
  'Team Leadership',
];
const SOFT_SKILL = SKILLS.length - 1;
const skillIds = SKILLS.map((_name, index) => `s${index}`);
const PROJECT_NAMES = [
  'Analytical Engine Simulator',
  'Real-Time Multi-Agent Trading Platform for Distributed Markets',
  'Notes',
];
const BULLETS = same(['Cut run time by *40%*.', 'Led three people.']);
const TEXT = 'Simulates every column of the engine and *proves* the carry logic with exhaustive tests.';

const profile = {
  _id: 'prof-1',
  name: 'Ada Lovelace',
  contact: {
    email: 'ada@example.com',
    phone: '+44 20 7946 0000',
    website: 'ada.example',
    linkedin: 'linkedin.com/in/ada',
    github: 'github.com/ada',
  },
  location: same('London, UK', 'Londres, Royaume-Uni', 'Londres, Reino Unido'),
  metadata: { profilePicturePath: '', defaultLanguage: 'en', websiteMaxProjects: 6 },
  i18n_strings: {
    tagline: same('Analytical *engine* programmer'),
    about: same('First paragraph with *impact*.\n\nSecond one.'),
  },
  focusAreas: list(2, (i) => ({
    _id: `f${i}`,
    icon: 'Brain',
    title: same(`Compilers and Formal Methods ${i}`),
    description: i ? { en: TEXT } : same(TEXT),
    metadata: { displayOrder: i, isActive: i === 0 },
  })),
  skills: SKILLS.map((name, i) => ({
    _id: `s${i}`,
    category: i === SOFT_SKILL ? 'soft_skill' : 'hard_skill',
    subCategory:
      i === SOFT_SKILL ? 'Soft Skills' : i % 2 ? 'Tools & Environments' : 'Languages',
    name: same(name),
    proficiencyLevel: 1 + (i % 5),
    metadata: { displayOrder: i },
  })),
  languages: ['English', 'French', 'Portuguese'].map((name, i) => ({
    _id: `l${i}`,
    language: same(name),
    level: same('Fluent – C1'),
    frameworkOrStandard: 'CEFR (Common European Framework)',
    metadata: { displayOrder: i },
  })),
  experiences: list(3, (i) => ({
    _id: `e${i}`,
    companyUrl: 'https://acme.example',
    timeline: { startDate: `202${i}-01`, endDate: null },
    metadata: { showOnWebsite: true },
    title: same('Software Engineering Intern'),
    company: same('International Institute for Computational Mathematics and Engineering'),
    location: same('London, UK'),
    // One that is only named so far.
    briefDescription: i === 1 ? {} : same(TEXT),
    detailedDescription: i === 1 ? {} : BULLETS,
    techStackRefs: skillIds.filter((_id, index) => index < 7 || index === SOFT_SKILL),
  })),
  education: list(2, (i) => ({
    _id: `ed${i}`,
    institutionUrl: 'https://uni.example',
    timeline: { startDate: '2019-09', courseworkEndDate: null, endDate: '2023-06' },
    metadata: { ongoing: false, showOnWebsite: true, type: 'degree' },
    degree: same('Master of Science in Computer Science and Applied Mathematics'),
    institution: same('University of London'),
    country: same('United Kingdom'),
    briefDescription: same(TEXT),
    highlights: same(['First-class honours']),
    detailedDescription: same(['Thesis on series']),
    resumeDescription: same(TEXT),
  })),
  projects: list(14, (i) => ({
    _id: `p${i}`,
    url: `https://github.com/ada/analytical-engine-${i}`,
    timeline: { startDate: `2024-0${1 + (i % 9)}`, endDate: '2025-02' },
    metadata: { showOnWebsite: i < 6, priorityScore: 90 - i },
    name: same(`${PROJECT_NAMES[i % 3]} ${i}`),
    briefDescription: same(TEXT),
    // One in five is only written in English.
    detailedDescription: i % 5 === 2 ? { en: BULLETS.en } : BULLETS,
    techStackRefs: skillIds.slice(0, 6),
  })),
  volunteering: list(1, () => ({
    _id: 'v1',
    organizationUrl: '',
    timeline: { startDate: '2022-01', endDate: null },
    metadata: { showOnWebsite: true },
    roleTitle: same('Mentor'),
    organization: same('Code Club'),
    location: same('London, UK'),
    briefDescription: same('Teaches programming to children.'),
    detailedDescription: {},
  })),
  achievements: list(2, (i) => ({
    _id: `a${i}`,
    link: 'https://prize.example',
    dateIssued: ['2024-05', '2025-05'],
    metadata: { displayTitle: {}, linkText: {}, showOnWebsite: true },
    event: same('International Student Hackathon'),
    eventType: same('Hackathon'),
    awardOrRole: same(i ? 'Participant' : '1st place out of more than twenty teams'),
    issuer: same('Foundation'),
  })),
  interests: [{ _id: 'i1', title: same('Chess and puzzles'), metadata: { displayOrder: 1 } }],
};

const counts = {
  ...Object.fromEntries(
    Object.entries(profile)
      .filter(([, value]) => Array.isArray(value))
      .map(([key, value]) => [key, value.length]),
  ),
  resumes: 13,
  coverLetters: 6,
  applications: 14,
};

const savedDocument = (collection) => (i) => ({
  id: `${collection}-${i}`,
  collection,
  target_language: ['en', 'fr', 'pt-br'][i % 3],
  target_role: 'Software Engineering Intern, Distributed Low-Latency Systems',
  // A Master CV is for nobody in particular.
  target_company: i % 3 === 1 ? 'none' : i % 4 ? `International Research Laboratories ${i}` : 'Acme',
  target_country: 'United Kingdom',
  template_used: ['targeted_resume', 'master_cv', 'generalist_online_resume'][i % 3],
  generated_at: `2026-10-0${1 + (i % 9)}T10:00:00Z`,
  pdf_url: i % 5 ? 'https://res.cloudinary.com/demo/a.pdf' : '',
  has_latex: true,
  applications: [
    { id: 'application-1', stage: 'documents', state: i % 4 ? 'waiting' : 'to_do' },
    { id: 'application-2', stage: 'interview', state: 'canceled' },
  ].slice(0, i % 3),
});

const repository = (i) => ({
  name: `analytical-engine-simulator-${i}`,
  full_name: `ada/analytical-engine-simulator-${i}`,
  description: i % 3 ? 'A simulator of the Analytical Engine with a card editor (Rust, React).' : '',
  html_url: 'https://github.com/ada/engine',
  homepage: i % 2 ? 'https://engine.example/a/long/path/to/the/live/demo' : '',
  language: 'TypeScript',
  topics: ['simulation', 'webassembly', 'history-of-computing', 'react'].slice(0, i % 5),
  stars: 12 * i,
  fork: i === 3,
  archived: i === 4,
  created_at: '2025-01-01T00:00:00Z',
  pushed_at: '2026-10-01T00:00:00Z',
  project_id: i < 3 ? `p${i}` : null,
  project_label: i < 3 ? `Analytical Engine Simulator ${i}` : '',
});

const mediaFile = (local_filename, rest) => ({
  local_filename,
  cloudinary_name: local_filename.split('.')[0],
  asset_format: local_filename.split('.')[1],
  cached_locally: true,
  local_bytes: 120000,
  cloudinary_bytes: 240000,
  cloudinary_url: `https://res.cloudinary.com/demo/${local_filename}`,
  width: 1000,
  height: 1000,
  uploaded_at: '2026-10-01T10:00:00Z',
  ...rest,
});

const problem = (id, name, detail) => ({ id, name, status: 'error', detail, required: false });

const strategy = {
  strategy: 'targeted_resume',
  cultural_standard: 'continental',
  resolved_language: 'fr',
  company_type: 'multinational',
  origin_country: 'France',
  rationale: 'Acme Aerospace Research uses the Continental standard (circular photo, Interests).',
  company_summary: 'Builds simulation software for aerospace customers in more than thirty countries.',
  engineering_focus: 'Rust, C++, Kubernetes, simulation',
  sources: ['https://acme.example/careers', 'https://acme.example/blog'],
  corpus_precedent: 'Calibrated to Continental from 2/3 past approved resumes.',
  researched_on: '2026-12-01',
};

const latex = [
  '\\documentclass{article}',
  '\\begin{document}',
  ...list(60, (i) => `\\resumeItem{Cut run time by \\textbf{40\\%} with a vectorized scheduler (${i}).}`),
  '\\end{document}',
].join('\n');

const blueprint = [
  '# Ada Lovelace',
  '## Projects',
  '### [TARGET MATCH] Analytical Engine Simulator',
  '- **Cut run time by 40%** with a vectorized scheduler, proven by tests on three platforms.',
].join('\n\n');

const compiled = (failed) => ({
  artifact_id: 'artifact',
  success: !failed,
  pdf_path: '',
  tex_path: '',
  sanitized_latex: latex,
  log_output: '! Undefined control sequence.\n'.repeat(12),
  diagnostics: failed
    ? [{ message: 'Undefined control sequence \\resumeItemWithALongName', line: 12, severity: 'error' }]
    : [],
  page_count: failed ? 2 : 1,
  page_overflow: failed,
  max_pages: 1,
  auto_repair_attempts: 1,
  left_out:
    'To fit on one page, the resume leaves out Analytical Engine Simulator for Three Platforms and ' +
    'says less about Example Robotics. The plan says what the page shows now.',
});

/** The events of a finished run: two documents, the first with errors. */
function generationEvents() {
  const events = [['strategy', strategy]];
  for (const [document_type, failed] of [
    ['resume', true],
    ['cover_letter', false],
  ]) {
    const slot = { document_type, language: 'fr' };
    events.push(
      [
        'blueprint',
        {
          ...slot,
          professional_id: 'prof-1',
          blueprint,
          resolved_role: 'Simulation Engineer',
          job_description_used: '',
          strategy: 'targeted_resume',
          strategy_resolution: strategy,
        },
      ],
      ['latex', { ...slot, latex_code: latex }],
      ['compiled', { ...slot, ...compiled(failed) }],
    );
  }
  events.push(['done', { success: false, document_types: ['resume', 'cover_letter'] }]);
  return asStream(events);
}

const asStream = (events) =>
  events.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('');

/** The status events of a run that is planning its second document. */
export function runningEvents() {
  const messages = [
    [1, 'Researching Acme Aerospace Research...'],
    [2, 'Reading your Career Database...'],
    [3, 'Planning the resume (PT-BR)...'],
    [4, 'Writing the resume (PT-BR)...'],
    [5, 'Creating the PDF of the resume (PT-BR)...'],
    [5, 'Fitting the resume (PT-BR) on its pages...'],
    [5, 'Shortening the resume (PT-BR)...'],
    [5, 'Creating the PDF of the resume (PT-BR) again...'],
    [6, 'Planning the cover letter (PT-BR)...'],
  ];
  const detail =
    'The PDF could not be built because of 3 errors in the document, so the AI model is ' +
    'correcting it (attempt 1 of 2).';
  const statuses = messages.map(([step, message]) => [
    'status',
    { stage: 'any', message, detail, step, step_count: 9 },
  ]);
  return asStream([statuses[0], ['strategy', strategy], ...statuses.slice(1)]);
}

const draft = (index, change) => ({
  section: 'projects',
  item: profile.projects[index],
  matched_skill_ids: ['s1'],
  suggested_new_skills: [],
  rationale: 'Drafted from the supplied career notes.',
  star_gaps: [],
  ...change,
});

const readme = `# Hi, I am Ada\n\n${list(
  14,
  (i) =>
    `## Section ${i}\n\nA paragraph long enough to wrap in a narrow window.\n\n` +
    '```\nnpm run a-long-command -- --with=many --flags=that --do-not=wrap\n```\n',
).join('\n')}`;

// Every kind of status, with the longest names and texts, and documents that are gone.
const PREPARING = ['preparation', 'to_do'];
const PATHS = [
  [PREPARING, ['interview', 'waiting']],
  [PREPARING],
  [PREPARING, ['assessment', 'to_do']],
  [PREPARING, ['documents', 'waiting']],
  [PREPARING, ['documents', 'rejected']],
  [PREPARING, ['documents', 'waiting'], ['offer', 'accepted']],
  // The longest row of stages: checks before an accepted offer is final.
  [
    PREPARING,
    ['documents', 'waiting'],
    ['interview', 'waiting'],
    ['offer', 'accepted'],
    ['checks', 'to_do'],
  ],
  // An exam that came before the documents.
  [['assessment', 'waitlisted']],
];
const NO_BRIEF = {
  summary: [],
  responsibilities: [],
  requirements: [],
  preferred: [],
  tools: [],
  conditions: [],
  process: [],
  team: [],
  other: [],
};
const BRIEF = {
  ...NO_BRIEF,
  summary: ['A six-month internship on the automation of software quality for satellites.'],
  responsibilities: [
    'Write test campaigns for embedded software, with the teams of three countries',
    'Automate the analysis of results: https://example.com/a-long-link/that-has-no/place-to-break',
  ],
  requirements: ['A master’s degree in progress', 'English and French'],
  tools: ['Python', 'Rust', 'ContinuousIntegrationAndDeliveryPlatformWithALongName', 'Git'],
  conditions: ['Toulouse, France', 'From March 2027, for six months'],
  process: ['Online form, then a technical interview'],
};
const LONG_LINE =
  'A final-year engineering degree or a gap year, with experience in embedded C++, real-time ' +
  'operating systems and https://example.com/a-long-link/that-has-no/place-to-break-anywhere-at-all';
const line = (kind, verdict, more = {}) => ({
  text: LONG_LINE,
  kind,
  verdict,
  proof: ['met', 'partly'].includes(verdict)
    ? [
        {
          section: 'education',
          id: 'ed0',
          title: 'University of London, Master of Science in Computer Science and Applied Mathematics',
        },
        { section: 'skills', id: 's0', title: 'Rust' },
      ]
    : [],
  note: 'You are in the second year of it, and your courses cover a part of what they name here.',
  ...more,
});
const numbered = (lines) =>
  lines.map((item, index) => ({ ...item, text: `${index + 1}. ${item.text}` }));

/** What the app worked out without AI about a position that AI has not compared yet. */
const FIRST_FIT = {
  score: 58,
  level: 'good',
  parts: [
    {
      name: 'field',
      percent: 100,
      share: 50,
      met: ['Embedded, Chips and Robotics', 'Mechanical and Aerospace Engineering'],
      missing: [],
      reason: 'The title names it.',
    },
    {
      name: 'skills',
      percent: 17,
      share: 50,
      met: ['Rust'],
      missing: ['MATLAB', 'Simulink', 'Model-Based Systems Engineering', 'Kubernetes', 'Docker'],
      reason: '',
    },
  ],
  notes: ['Asks for a PhD, or for studies that lead to one.', 'Asks for German and Dutch.'],
};

/** How a position matches: with every kind of line, without a condition that does not fit, or old. */
const matchOf = (index) =>
  [
    {
      score: 72,
      level: 'good',
      parts: [
        {
          name: 'asked',
          points: 17.5,
          max_points: 24,
          percent: 73,
          share: 70,
          reason: '',
          lines: numbered([
            line('required', 'met'),
            line('required', 'partly'),
            line('required', 'missing'),
            line('preferred', 'only_you'),
            line('preferred', 'not_compared'),
            line('tool', 'missing', { text: 'Simulink', note: '' }),
            line('tool', 'met', { text: 'Rust' }),
          ]),
        },
        {
          name: 'work',
          points: 2,
          max_points: 3,
          percent: 67,
          share: 30,
          reason: '',
          lines: numbered([
            line('duty', 'met', {
              proof: [{ section: 'focusAreas', id: 'f0', title: 'Simulation & Embedded Systems' }],
            }),
            line('team', 'missing'),
            line('team', 'not_about_the_work', { text: '20,000 employees' }),
          ]),
        },
      ],
      conditions: numbered([
        line('condition', 'missing', {
          proof: [{ section: 'answers', id: '', title: 'Preferred Start Date: March 2027' }],
        }),
        line('condition', 'missing', {
          proof: [{ section: 'location', id: '', title: 'London, UK' }],
        }),
        line('condition', 'only_you'),
      ]),
      checked_at: '2026-12-02T10:00:00+00:00',
      outdated: '',
    },
    {
      score: null,
      level: null,
      parts: [
        {
          name: 'asked',
          points: 2,
          max_points: 2,
          percent: null,
          share: 0,
          reason: 'too_few',
          lines: [line('required', 'met')],
        },
        {
          name: 'work',
          points: 0,
          max_points: 0,
          percent: null,
          share: 0,
          reason: 'no_focus_areas',
          lines: [],
        },
      ],
      conditions: [],
      checked_at: '2026-12-02T10:00:00+00:00',
      outdated: 'changed',
    },
  ][index] ?? null;

const application = (index) => {
  // Not in step with the paths, so that a list of one kind has several days to filter by.
  const date = `2026-12-0${1 + (index % 5)}`;
  const history = PATHS[index % PATHS.length].map(([stage, state]) =>
    stage === 'preparation'
      ? { stage, state, date: '2026-11-30', note: '' }
      : { stage, state, date, note: 'The first round is by phone, with two people of the team.' },
  );
  const hasApplied = history.some(({ stage }) => stage === 'documents');
  return {
    id: `application-${index}`,
    posting: {
      company: ['Laboratoire de Recherche en Sciences Aérospatiales', 'Acme'][index % 2],
      title: [
        'STAGE - Ingénieur Robotique Mobile, Simulation & Vision Artificielle (Réf. 123456) H/F',
        'Quant Intern',
      ][index % 2],
      country: 'France',
      // One without a text, which has no match.
      description:
        index === 7
          ? ''
          : 'Rust and C++ simulation for embedded systems, with formal methods.\n'.repeat(30),
      external_id: '!X_TEST_AB_EXAMPLE27-WITH-A-VERY-LONG-REFERENCE-WITHOUT-A-BREAK',
      status: ['open', 'closed', 'none'][index % 3],
      brief: index % 4 === 3 ? NO_BRIEF : BRIEF,
      form: index % 4 === 3 && index !== 7 ? FORM : [],
      is_brief_outdated: index === 1,
      text_basis: index === 1 ? 'a'.repeat(64) : '',
      form_hash: index === 1 ? 'b'.repeat(64) : '',
      fetched_at: '2026-11-30T09:00:00+00:00',
    },
    source: index % 2 ? 'other' : 'event',
    event_name: index % 2 ? '' : 'Forum CentraleSupélec 2026',
    source_detail: index % 2 ? 'An advertisement in the newspaper of the university' : '',
    history,
    status: history.at(-1),
    stage_order: [],
    applied_at: hasApplied ? date : '',
    channel: hasApplied ? 'online_form' : null,
    sent_documents: hasApplied ? ['resume'] : [],
    resume_id: 'resumes-1',
    cover_letter_id: index % 3 ? null : 'gone',
    resume: savedDocument('resumes')(1),
    cover_letter: null,
    company_research: 'Builds simulators for satellites and tests them in orbit. '.repeat(8),
    answered_questions: [
      {
        question: 'Quelle est votre date de disponibilité et la durée souhaitée du stage ?',
        answer: 'De mars à août 2027, soit six mois.',
        origin: 'before_writing',
        original_question: 'Quelle est votre date de disponibilité ?',
        original_answer: 'De mars à août 2027.',
      },
    ],
    company_research_original: 'Construit des simulateurs.',
    notes_original: '',
    needs_english: index % 4 === 3,
    match: index === 3 ? null : matchOf(index),
    first_fit: index === 3 ? FIRST_FIT : null,
    notes: 'Met at the forum: https://example.com/a-long-link/that-has-no/place-to-break-anywhere-at-all',
    created_at: '2026-11-30T09:00:00+00:00',
    updated_at: '2026-12-01T10:00:00+00:00',
  };
};

const ANSWERS = {
  '/api/jd/extract-file': {
    filename: 'brochure.pdf',
    text: TEXT,
    char_count: 16_000,
    total_chars: 145_120,
  },
  '/api/applications': { applications: list(14, application) },
  '/api/health': {
    status: 'ok',
    probed: true,
    active_provider: 'gemini',
    gemini_configured: true,
    gemini_free_configured: true,
    gemini_model: 'model',
    ollama_model: 'model',
    reasoner_model: 'model',
    coder_model: 'model',
    reasoner_think: true,
    coder_think: false,
    ollama_num_ctx: 4096,
    ollama_num_threads: 4,
    tesseract_available: true,
    pdflatex_available: true,
    cloudinary_configured: true,
    github_deploy_configured: true,
    components: [
      problem('mongodb', 'Career Database', 'The connection was refused.'),
      problem('gemini', 'Gemini API', 'The check failed. Verify the network access.'),
      // The longest detail: a setting filled in behind a "#" in the settings file.
      problem(
        'cloudinary',
        'Cloudinary',
        'Cloudinary not configured; compiled PDFs remain local. A value for it in the settings ' +
          'file is on a line that starts with "#", which the app ignores: delete the "#", save ' +
          'the file, and restart Career Architect.',
      ),
      // Every other state, in the words of the header.
      {
        ...problem('ollama', 'Local Ollama', 'Ollama is running, but Local Mode needs 2 more models.'),
        status: 'degraded',
      },
      { ...problem('github_deploy', 'Website Updates', 'Not set up.'), status: 'unconfigured' },
      {
        ...problem('pdflatex', 'pdflatex', 'The program that makes the PDFs is installed.'),
        status: 'ok',
      },
    ],
  },
  '/api/overview': { your_turn: 5, waiting: 8, last_look_at: '2026-12-28T17:45:00+00:00' },
  '/api/profile': { profile, counts },
  // Entries came and went since, and one language has no summary to keep.
  '/api/profile/earlier-resume': {
    saved_at: '2026-12-22T23:35:36+00:00',
    entries: [
      ...list(3, (index) => ({ section: 'projects', title: `Compilers and Formal Methods for Embedded Systems ${index + 1}` })),
      { section: 'experiences', title: 'Laboratoire de Recherche en Sciences Aérospatiales' },
      { section: 'achievements', title: 'Airbus & IBM Hackathon' },
    ],
    removed: ['Supercalifragilisticexpialidocious-Simulation-Toolkit-for-Embedded-Systems'],
    added: [{ section: 'projects', title: 'Drone Swarm Coordination with Reinforcement Learning' }],
    summary_languages: ['en'],
    summary_kept: true,
  },
  // Long names, a resume without a company, and entries that were deleted since.
  '/api/pipeline/starting-resumes': {
    resumes: [
      ['offer', 'Simulation Engineer', 'Acme Aerospace Research', 0],
      [
        'rejected',
        'Software Engineering Intern, Distributed Low-Latency Systems',
        'Laboratoire de Recherche en Sciences Aérospatiales',
        12,
      ],
      ['waiting', 'Data Engineer', '', 1],
      ...list(9, (index) => ['unknown', `Research Engineer ${index + 1}`, 'Example Robotics', 0]),
    ].map(([outcome, role, company, removed], index) => ({
      id: `starting-resume-${index}`,
      role,
      company,
      language: index % 2 ? 'pt-br' : 'en',
      saved_at: '2026-09-22T23:35:36+00:00',
      outcome,
      removed,
    })),
  },
  '/api/profile/documents': {
    resumes: list(13, savedDocument('resumes')),
    cover_letters: list(6, savedDocument('coverLetters')),
  },
  '/api/media/assets': {
    cloudinary_configured: true,
    assets: [
      mediaFile('ProfilePhoto.jpg'),
      mediaFile('ProfilePhoto_light.jpg', { cached_locally: false }),
      mediaFile('Signature.pdf', { cloudinary_url: '', cloudinary_bytes: null, uploaded_at: null }),
    ],
  },
  '/api/github/status': { username: 'ada', username_source: 'profile', can_publish: true },
  '/api/github/repos': { username: 'ada', repositories: list(13, repository) },
  '/api/github/profile-readme': {
    username: 'ada',
    repository: 'ada/ada',
    exists: true,
    content: readme,
  },
  '/api/strategy/resolve': strategy,
  '/api/intake/draft': {
    drafts: [
      draft(1, {
        item: { ...profile.projects[1], url: '' },
        star_gaps: ['How many people used the simulator, and over which period?'],
        left_out_link: 'https://github.com/ada/analytical-engine-simulator-with-a-long-name',
      }),
      draft(0, { action: 'update', item_id: 'p0', implied: true }),
      // Its form has no list of skills, so they are named below it.
      draft(0, {
        section: 'achievements',
        item: profile.achievements[0],
        matched_skill_ids: profile.skills.map(({ _id }) => _id),
        suggested_new_skills: [
          ['hard_skill', 'Frameworks & Libraries', 'Real-Time Simulation of Distributed Control Systems'],
          ['soft_skill', '', 'Teamwork'],
        ].map(([category, subCategory, name]) => ({ category, subCategory, name: { en: name } })),
        implied: true,
      }),
      draft(2, { action: 'delete', item_id: 'p2' }),
      draft(0, {
        section: 'profileCore',
        action: 'update',
        item: { tagline: { en: 'Simulation engineer' }, about: { en: 'Builds simulators.' } },
        matched_skill_ids: [],
      }),
    ],
    message: 'Your projects are up to date, except for the simulator.',
    provider_used: 'gemini',
    model_used: 'model',
    extracted_attachments_count: 0,
  },
};

const QUESTIONS = ['start_date', 'motivation', 'relocation'].map((id) => ({
  id,
  label: 'Preferred Start Date',
  question: 'The posting does not state a start date. When are you available to start this role?',
  placeholder: 'e.g. July or August 2027, September 2026, or immediately',
  suggested_default: 'July or August 2027',
  suggestion_source:
    'Suggested from your answer for Embedded Flight Software Engineering Intern at Acme Aerospace ' +
    'Research and Development on September 23, 2026.',
  multiline: id === 'motivation',
}));

const SUGGESTION = {
  name: 'engine-simulator',
  description: 'A simulator of the Analytical Engine with an interactive card editor (Rust).',
  homepage: '',
  topics: ['simulation', 'rust', 'webassembly', 'computer-history'],
  reasons: { description: 'Says what it is and who it is for.', name: 'Shorter to remember.' },
  warnings: ['Check the number 8: the repository does not mention it.'],
  has_releases: true,
  has_deployments: false,
  model_used: 'model',
};

const same3 = (text) => ({ en: text, fr: text, 'pt-br': text });
const WRITTEN = {
  headline: 'Engineer @ Acme Aerospace Research | Simulation | Embedded Systems | Rust & C++',
  intro: TEXT,
  projects: list(4, (i) => ({ title: `Simulation (Project ${i})`, text: TEXT })),
  experience: list(3, (i) => ({ title: `Acme Aerospace ${i}`, text: TEXT })),
  tech_stack: ['Python, Rust, C++', 'PyTorch, Docker'],
  availability: '',
  context: '',
  actions: '',
  results: '',
  description: '',
};
const LINKEDIN_TEXT = {
  languages: same3(WRITTEN),
  warnings: ['Compare the French text with the English one: their numbers differ.'],
  model_used: 'model',
};

/** A white page of A4, as large as it is asked for in dots per inch. */
const picture = (dpi) => {
  const [width, height] = [595, 842].map((points) => Math.round((points * dpi) / 72));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#fff"/></svg>`;
};

/** A three-page PDF, blank but for its size: a long one shows a page at a time beside the code. */
const PDF = [
  '%PDF-1.4',
  '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj',
  '2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R 5 0 R]/Count 3>>endobj',
  ...[3, 4, 5].map((id) => `${id} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj`),
  'trailer<</Root 1 0 R>>',
].join('\n');

/**
 * The page of a link: a long one with a long title, a list of jobs, the page of a job that was
 * selected in a list, or what a link to a login says.
 */
function pageOf(url) {
  if (url.includes('login')) {
    return [
      {
        detail:
          'This page asks for a login: open it in your browser, and paste the text or a screenshot.',
      },
      422,
    ];
  }
  const title = `Simulation Engineer for Real-Time Orbital Mechanics (m/f/d) | ${TEXT}`;
  const about = url.includes('currentJobId')
    ? '[Read at: https://www.linkedin.com/jobs/view/4242424242/]\n'
    : url.includes('/search')
      ? '[Read at: https://job-boards.eu.greenhouse.io/invented-company-with-a-long-name]\n' +
        '[List of 3,432 jobs, the first 1,380 read]\n'
      : url.includes('/students')
        ? '[No job posting was recognized]\n'
        : '';
  const quote = `[Page: ${title}, ${url}]\n${about}${`${TEXT}\n\n`.repeat(30)}End.\n[The page goes on]\n[End of page]`;
  return [{ url, title, quote }];
}

/** Answers a request of the page; nothing ever leaves the computer. */
export function answerRequest(route) {
  const request = route.request();
  const url = new URL(request.url());
  const headers = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
    'access-control-allow-methods': '*',
  };
  const json = (value, status = 200) => route.fulfill({ json: value, headers, status });
  if (request.method() === 'OPTIONS') {
    return route.fulfill({ status: 204, headers });
  }
  if (url.port !== API_PORT || url.pathname.endsWith('.png') || url.pathname.includes('/media/local/')) {
    const body = picture(Number(url.searchParams.get('dpi') ?? 75));
    return route.fulfill({ body, contentType: 'image/svg+xml', headers });
  }
  if (url.pathname.endsWith('/pdf')) {
    return route.fulfill({ body: PDF, contentType: 'application/pdf', headers });
  }
  if (url.pathname.includes('clarif')) {
    const asked = String(request.postData()).includes('ask me');
    return json({ needs_clarification: asked, questions: asked ? QUESTIONS : [] });
  }
  const answer = ANSWERS[url.pathname];
  if (url.pathname.startsWith('/api/pipeline') && !answer) {
    return route.fulfill({ body: generationEvents(), contentType: 'text/event-stream', headers });
  }
  if (url.pathname.endsWith('/suggestions')) {
    return json(SUGGESTION);
  }
  if (url.pathname === '/api/links/read') {
    return json(...pageOf(request.postDataJSON().url));
  }
  if (url.pathname === '/api/linkedin/texts') {
    return json(LINKEDIN_TEXT);
  }
  if (url.pathname === '/api/applications' && request.method() === 'POST') {
    return json({ detail: 'You already have an open application for this position.' }, 409);
  }
  const digest = answerDigest(url.pathname, request.method(), request.postData());
  if (digest) {
    return json(...digest);
  }
  return answer ? json(answer) : json({ detail: 'Not found' }, 404);
}
