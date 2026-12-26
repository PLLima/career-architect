import { describe, expect, it } from 'vitest';
import { makeApplication } from '../test/applications';
import { formForApplication } from './applicationForm';

describe('another document for an application', () => {
  it('starts with the posting and the answers given before', () => {
    const [answer] = makeApplication().answered_questions;
    const application = makeApplication({
      answered_questions: [
        { ...answer, question: 'Start date', answer: 'March\n2027', origin: 'before_writing' },
        { ...answer, question: 'Salary', answer: 'Open' },
      ],
    });
    expect(formForApplication(application, 'cover_letter')).toEqual({
      workflowMode: 'application',
      includeResume: false,
      includeCoverLetter: true,
      networkingHandout: false,
      role: 'Simulation Engineer',
      company: 'Acme',
      country: 'France',
      eventName: '',
      application: {
        id: 'a-1',
        role: 'Simulation Engineer',
        company: 'Acme',
        country: 'France',
        eventName: '',
      },
      jobDescription:
        'Build engines.\n\n[Candidate Clarifications]\n- Start date: March 2027',
    });
  });

  it('is a handout for an event only when it is a resume', () => {
    const event = makeApplication({
      source: 'event',
      event_name: 'Forum',
      answered_questions: [],
    });
    expect(formForApplication(event, 'resume')).toMatchObject({
      networkingHandout: true,
      eventName: 'Forum',
      includeResume: true,
      jobDescription: 'Build engines.',
    });
    expect(formForApplication(event, 'cover_letter').networkingHandout).toBe(false);
  });
});
