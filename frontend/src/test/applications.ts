import type { Application, PostingBrief, StatusStep } from '../api/applicationTypes';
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
      fetched_at: '2026-11-30T09:00:00+00:00',
    },
    source: 'company_site',
    event_name: '',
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
    created_at: '2026-11-30T09:00:00+00:00',
    updated_at: '2026-12-01T10:00:00+00:00',
    ...patch,
  };
}
