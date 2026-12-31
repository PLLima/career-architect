import type {
  Application,
  EnglishDraft,
  FirstFit,
  Match,
  MatchLine,
  PostingBrief,
  StatusStep,
} from '../api/applicationTypes';
import type { ArchivedDocument } from '../api/profileTypes';
import { type StatusKey, statusOf } from '../utils/applicationStatus';

export const makeDocument = (patch: Partial<ArchivedDocument> = {}): ArchivedDocument => ({
  id: 'r-1',
  collection: 'resumes',
  target_language: 'en',
  target_role: 'Simulation Engineer',
  target_company: 'Acme',
  target_country: 'France',
  template_used: 'targeted_resume',
  generated_at: '2026-12-01T10:00:00',
  pdf_url: 'https://res.cloudinary.com/demo/a.pdf',
  has_latex: true,
  applications: [],
  ...patch,
});

/** A job posting in its standard form. */
export const makeBrief = (patch: Partial<PostingBrief> = {}): PostingBrief => ({
  summary: ['A job on engines.'],
  responsibilities: ['Build engines'],
  requirements: ['A master’s degree'],
  preferred: [],
  tools: ['Python', 'MATLAB'],
  conditions: [],
  process: [],
  team: [],
  other: [],
  ...patch,
});

/** What a model writes for a posting. */
export const makeEnglishDraft = (patch: Partial<EnglishDraft> = {}): EnglishDraft => ({
  brief: makeBrief(),
  brief_basis: 'a'.repeat(64),
  replaces: '',
  texts: [],
  left_out: [],
  model_used: 'model',
  ...patch,
});

/** One compared line of a posting. */
export const makeLine = (patch: Partial<MatchLine> = {}): MatchLine => ({
  text: 'Python',
  kind: 'required',
  verdict: 'met',
  proof: [{ section: 'skills', id: 'sk-1', title: 'Python' }],
  note: '',
  ...patch,
});

/** What the app worked out by itself about a posting that no model has compared. */
export const makeFirstFit = (overrides: Partial<FirstFit> = {}): FirstFit => ({
  score: 67,
  level: 'good',
  parts: [
    {
      name: 'field', percent: 100, share: 50, met: ['Software Engineering'], missing: [],
      reason: 'The title names it.',
    },
    { name: 'skills', percent: 33, share: 50, met: ['Python'], missing: ['Rust', 'Docker'], reason: '' },
  ],
  notes: ['Asks for a PhD, or for studies that lead to one.'],
  ...overrides,
});

/** A match whose parts add up to its number, with one condition that does not fit. */
export const makeMatch = (patch: Partial<Match> = {}): Match => ({
  score: 72,
  level: 'good',
  parts: [
    {
      name: 'asked',
      points: 5.5,
      max_points: 7,
      percent: 79,
      share: 70,
      reason: '',
      lines: [
        makeLine({ note: 'You used it in two projects.' }),
        makeLine({
          text: 'A master’s degree',
          proof: [{ section: 'education', id: 'e-1', title: 'MIT, Master of Science' }],
        }),
        makeLine({ text: 'Rust', verdict: 'missing', proof: [], note: 'You name no work with it.' }),
        makeLine({ text: 'Sailing', kind: 'preferred', verdict: 'partly' }),
        makeLine({ text: 'Travels often', verdict: 'only_you', proof: [] }),
        makeLine({ text: 'MATLAB', kind: 'tool' }),
        makeLine({ text: 'Speaks well', verdict: 'not_compared', proof: [] }),
      ],
    },
    {
      name: 'work',
      points: 1.5,
      max_points: 3,
      percent: 50,
      share: 30,
      reason: '',
      lines: [
        makeLine({
          text: 'Build engines',
          kind: 'duty',
          verdict: 'partly',
          proof: [{ section: 'focusAreas', id: 'f-1', title: 'Simulation' }],
        }),
        makeLine({ text: 'Join the meeting', kind: 'duty', verdict: 'not_about_the_work', proof: [] }),
        makeLine({ text: 'A sales team', kind: 'team', verdict: 'partly', proof: [] }),
      ],
    },
  ],
  conditions: [
    makeLine({ text: 'In Paris', kind: 'condition', proof: [
      { section: 'location', id: '', title: 'Paris Area, France' },
    ] }),
    makeLine({
      text: 'Starts in September 2027',
      kind: 'condition',
      verdict: 'missing',
      proof: [{ section: 'answers', id: '', title: 'Start date: July 2027' }],
      note: 'You said that you can start in July 2027.',
    }),
    makeLine({ text: 'A salary', kind: 'condition', verdict: 'only_you', proof: [] }),
  ],
  checked_at: '2026-12-20T10:00:00+00:00',
  outdated: '',
  ...patch,
});

/** One step of a history. */
export const makeStep = (key: StatusKey, date = '', note = ''): StatusStep => ({
  ...statusOf(key),
  date,
  note,
});

/**
 * An application whose resume was sent on December 1. Where it stands and when it was sent
 * follow from its history, as in the service.
 */
export function makeApplication({
  history = [
    makeStep('preparation/to_do', '2026-11-30'),
    makeStep('documents/waiting', '2026-12-01'),
  ],
  ...patch
}: Partial<Omit<Application, 'status' | 'applied_at'>> = {}): Application {
  return {
    id: 'a-1',
    posting: {
      company: 'Acme',
      title: 'Simulation Engineer',
      country: 'France',
      description: 'Build engines.',
      external_id: 'REQ-1234',
      status: 'open',
      brief: makeBrief(),
      form: [],
      is_brief_outdated: false,
      text_basis: '',
      form_hash: '',
      fetched_at: '2026-11-30T09:00:00+00:00',
    },
    source: 'company_site',
    event_name: '',
    source_detail: '',
    history,
    status: history[history.length - 1],
    stage_order: [],
    applied_at: history.find(({ stage }) => stage === 'documents')?.date ?? '',
    channel: 'online_form',
    sent_documents: ['resume'],
    resume_id: 'r-1',
    cover_letter_id: null,
    resume: makeDocument(),
    cover_letter: null,
    company_research: 'Acme builds engines.',
    answered_questions: [
      {
        question: 'Why Acme?',
        answer: 'Its engines.',
        origin: 'application_form',
        original_question: '',
        original_answer: '',
      },
    ],
    notes: 'Met Grace at the forum.',
    company_research_original: '',
    notes_original: '',
    needs_english: false,
    match: null,
    first_fit: null,
    created_at: '2026-11-30T09:00:00+00:00',
    updated_at: '2026-12-01T10:00:00+00:00',
    ...patch,
  };
}
