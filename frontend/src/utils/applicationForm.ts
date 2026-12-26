import type { Application, SentDocument } from '../api/applicationTypes';
import { clarificationBlockOf, mergeClarificationsIntoJd } from './clarification';
import type { StudioFormState } from './formValidation';

/**
 * The Studio's settings to write one more document for an application, with the answers that
 * were given before the first one, so that nobody has to give them again.
 */
export function formForApplication(
  { posting, source, event_name: eventName, answered_questions: answers }: Application,
  document: SentDocument,
): Partial<StudioFormState> {
  const isResume = document === 'resume';
  return {
    workflowMode: 'application',
    includeResume: isResume,
    includeCoverLetter: !isResume,
    // A handout is a resume; a letter after an event is one like any other.
    networkingHandout: isResume && source === 'event',
    role: posting.title,
    company: posting.company,
    country: posting.country,
    eventName,
    jobDescription: mergeClarificationsIntoJd(
      posting.description,
      clarificationBlockOf(answers.filter(({ origin }) => origin === 'before_writing')),
    ),
  };
}
