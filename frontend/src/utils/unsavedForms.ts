import {
  type DatabaseNavKey,
  PROFILE_SECTIONS,
} from '../components/database/sectionMeta';
import { forgetDraft, keptDraftOf } from '../hooks/useKeptDraft';
import { goesOn } from './workAge';
import { APPLICATION_DRAFT_KEY } from './workKeys';

/** Where each form keeps what was not saved yet, on this computer. */
export { APPLICATION_DRAFT_KEY };
export const ENTRY_DRAFT_KEY = 'career-architect:unsaved-entry:v1';
export const PROFILE_DRAFT_KEY = 'career-architect:unsaved-profile:v1';
export const DIGEST_DRAFT_KEY = 'career-architect:unsaved-digest:v1';

/** The forms of an application, by the name its draft is kept under. */
export const APPLICATION_FORMS = ['new', 'status', 'stages', 'details', 'posting'] as const;

/** The forms of the Job Digest, by the name its draft is kept under, and what each is about. */
export const DIGEST_FORMS = {
  wanted: 'what you look for',
  source: 'a new list of jobs',
} as const;
export type DigestForm = keyof typeof DIGEST_FORMS;

/** The form of the Job Digest that somebody left without saving. */
export const keptDigestForm = (): DigestForm | undefined => {
  const kind = keptDraftOf(DIGEST_DRAFT_KEY)?.kind;
  return (Object.keys(DIGEST_FORMS) as DigestForm[]).find((form) => form === kind);
};

/** Forms with unsaved changes in one place of the app. */
export interface UnsavedForms {
  place: 'Applications' | 'Job Digest' | 'Career Database';
  /** What the changes are to, as a sentence names it: "a project", "Profile Core". */
  subjects: string[];
  /** The part of the Career Database that has the first of them. */
  section: DatabaseNavKey;
  /** When they go by themselves, if they do. */
  goesOn: Date | null;
}

/** "a new project", "an education entry". */
function entryName(kind: string, id: string): string | null {
  const singular = PROFILE_SECTIONS.find(({ key }) => key === kind)?.singular.toLowerCase();
  if (!singular) {
    return null;
  }
  return id ? `${/^[aeiou]/.test(singular) ? 'an' : 'a'} ${singular}` : `a new ${singular}`;
}

/** Every form that still waits to be saved, by the place that has it. */
export function unsavedForms(): UnsavedForms[] {
  const applicationForm = keptDraftOf(APPLICATION_DRAFT_KEY)?.kind;
  const digestForm = keptDigestForm();
  const entry = keptDraftOf(ENTRY_DRAFT_KEY);
  const name = entry && entryName(entry.kind, entry.id);
  const career = [
    ...(entry && name ? [{ subject: name, section: entry.kind as DatabaseNavKey }] : []),
    ...(keptDraftOf(PROFILE_DRAFT_KEY)
      ? [{ subject: 'Profile Core', section: 'core' as const }]
      : []),
  ];
  return [
    ...(APPLICATION_FORMS.some((form) => form === applicationForm)
      ? [
          {
            place: 'Applications' as const,
            subjects: [applicationForm === 'new' ? 'a new application' : 'an application'],
            section: 'core' as const,
            goesOn: goesOn(APPLICATION_DRAFT_KEY),
          },
        ]
      : []),
    ...(digestForm
      ? [
          {
            place: 'Job Digest' as const,
            subjects: [DIGEST_FORMS[digestForm]],
            section: 'core' as const,
            goesOn: null,
          },
        ]
      : []),
    ...(career.length > 0
      ? [
          {
            place: 'Career Database' as const,
            subjects: career.map(({ subject }) => subject),
            section: career[0].section,
            goesOn: null,
          },
        ]
      : []),
  ];
}

const DRAFT_KEYS: Record<UnsavedForms['place'], readonly string[]> = {
  Applications: [APPLICATION_DRAFT_KEY],
  'Job Digest': [DIGEST_DRAFT_KEY],
  'Career Database': [ENTRY_DRAFT_KEY, PROFILE_DRAFT_KEY],
};

/** Drops what was not saved in one place. */
export function discardForms({ place }: UnsavedForms): void {
  DRAFT_KEYS[place].forEach(forgetDraft);
}
