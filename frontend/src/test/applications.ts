import type { Application } from '../api/applicationTypes';
import type { ArchivedDocument } from '../api/profileTypes';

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

/** An application whose resume was sent on December 1. */
export function makeApplication(patch: Partial<Application> = {}): Application {
  const step = { stage: 'documents', state: 'waiting', date: '2026-12-01', note: '' } as const;
  return {
    id: 'a-1',
    posting: {
      company: 'Acme',
      title: 'Simulation Engineer',
      country: 'France',
      description: 'Build engines.',
      source: 'company_site',
      event_name: '',
      external_id: 'REQ-1234',
      status: 'open',
      fetched_at: '2026-11-30T09:00:00+00:00',
    },
    status: step,
    history: [{ stage: 'preparation', state: 'to_do', date: '2026-11-30', note: '' }, step],
    applied_at: '2026-12-01',
    channel: 'online_form',
    sent_documents: ['resume'],
    resume_id: 'r-1',
    cover_letter_id: null,
    resume: makeDocument(),
    cover_letter: null,
    company_research: 'Acme builds engines.',
    answered_questions: [
      { question: 'Why Acme?', answer: 'Its engines.', origin: 'application_form' },
    ],
    notes: 'Met Grace at the forum.',
    updated_at: '2026-12-01T10:00:00+00:00',
    ...patch,
  };
}
