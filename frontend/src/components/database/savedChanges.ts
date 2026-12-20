import type {
  ProfessionalCoreUpdateRequest,
  ProfessionalProfile,
  ProfileSectionName,
} from '../../api/profileTypes';
import {
  type BaselineRebuildRecommendation,
  evaluateCoreBaselineImpact,
  evaluateSectionBaselineImpact,
  mergeBaselineImpacts,
} from './baselineImpact';
import { type DatabaseNavKey, getSectionLabel } from './sectionMeta';

export type ChangeAction = 'added' | 'updated' | 'removed';

/**
 * What a saved change touched: a Career Database section, the Profile Core
 * form, the tagline and about rewritten by the Career Intake, or the photo.
 */
type ChangeSubject = ProfileSectionName | 'core' | 'taglineAbout' | 'photo';

/** One change saved to the Career Database, and where it can be carried next. */
export interface SavedChange {
  subject: ChangeSubject;
  action: ChangeAction;
  /** New skills created and linked along with the entry. */
  createdSkillsCount: number;
  rebuild: BaselineRebuildRecommendation | null;
  /** The LinkedIn export shows something this change touched. */
  linkedin: boolean;
  /** The GitHub section features it (profile README and repository details). */
  github: boolean;
  /** Said after the change, e.g. the links a deletion removed. */
  note?: string;
}

/** Sections the LinkedIn export shows; focus areas also shape its headline. */
const LINKEDIN_SECTIONS = new Set<ProfileSectionName>([
  'experiences',
  'education',
  'projects',
  'volunteering',
  'achievements',
  'skills',
  'languages',
  'focusAreas',
]);

/** An entry added to, changed in or deleted from a section. */
export function sectionChange(
  section: ProfileSectionName,
  action: ChangeAction,
  payload: Record<string, unknown>,
  details: { createdSkillsCount?: number; note?: string } = {},
): SavedChange {
  return {
    subject: section,
    action,
    createdSkillsCount: details.createdSkillsCount ?? 0,
    rebuild: evaluateSectionBaselineImpact(section, payload),
    linkedin: LINKEDIN_SECTIONS.has(section),
    github: section === 'projects',
    note: details.note,
  };
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');

/** A Profile Core save. LinkedIn's headline and about use the tagline, about and public links. */
export function coreChange(
  prev: ProfessionalProfile,
  next: ProfessionalCoreUpdateRequest,
): SavedChange {
  const linkedin =
    !sameJson(prev.i18n_strings?.tagline, next.i18n_strings.tagline) ||
    !sameJson(prev.i18n_strings?.about, next.i18n_strings.about) ||
    (prev.contact?.email ?? '') !== next.contact.email ||
    (prev.contact?.website ?? '') !== next.contact.website ||
    (prev.contact?.github ?? '') !== next.contact.github;
  return {
    subject: 'core',
    action: 'updated',
    createdSkillsCount: 0,
    rebuild: evaluateCoreBaselineImpact(prev, next),
    linkedin,
    github: false,
  };
}

/** The tagline and about rewritten by the Career Intake. */
export function taglineAboutChange(rebuild: BaselineRebuildRecommendation | null): SavedChange {
  return {
    subject: 'taglineAbout',
    action: 'updated',
    createdSkillsCount: 0,
    rebuild,
    linkedin: true,
    github: false,
  };
}

/** A new profile photo, which Continental resumes and the Master CV embed. */
export const PHOTO_CHANGE: SavedChange = {
  subject: 'photo',
  action: 'updated',
  createdSkillsCount: 0,
  rebuild: { affectGeneralist: true, affectMasterCv: true },
  linkedin: false,
  github: false,
};

/** The Career Database view that shows a change. */
export function changeLocation(change: SavedChange): DatabaseNavKey {
  switch (change.subject) {
    case 'core':
    case 'taglineAbout':
      return 'core';
    case 'photo':
      return 'media';
    default:
      return change.subject;
  }
}

const SINGLE_VERB: Record<ChangeAction, string> = {
  added: 'Saved a new entry to',
  updated: 'Updated an entry in',
  removed: 'Deleted an entry from',
};

const LIST_VERB: Record<ChangeAction, string> = {
  added: 'New entry in',
  updated: 'Updated an entry in',
  removed: 'Deleted an entry from',
};

const OWN_FIELDS: Partial<Record<ChangeSubject, string>> = {
  core: 'Updated your Profile Core',
  taglineAbout: 'Updated your tagline and about',
  photo: 'Updated your profile photo',
};

/** How a change reads: its verb and, for a section, the section's name. */
export function describeChange(
  change: SavedChange,
  single: boolean,
): { verb: string; section: string | null } {
  const own = OWN_FIELDS[change.subject];
  if (own) {
    return { verb: own, section: null };
  }
  return {
    verb: (single ? SINGLE_VERB : LIST_VERB)[change.action],
    section: getSectionLabel(change.subject as ProfileSectionName),
  };
}

/** What screen readers hear when changes are saved. */
export function savedText(changes: readonly SavedChange[]): string {
  if (changes.length !== 1) {
    return `Saved ${changes.length} changes to your Career Database.`;
  }
  const { verb, section } = describeChange(changes[0], true);
  return section ? `${verb} ${section}.` : `${verb}.`;
}

export interface NextSteps {
  generalist: boolean;
  masterCv: boolean;
  linkedin: boolean;
  github: boolean;
  /** One sentence on the baseline documents, or null when none is affected. */
  rebuildText: string | null;
  /** A reminder that LinkedIn keeps deleted entries, or null. */
  linkedinText: string | null;
}

/** Where the saved changes can be carried next, said once for all of them. */
export function nextSteps(changes: readonly SavedChange[]): NextSteps {
  const rebuild = mergeBaselineImpacts(changes.map((change) => change.rebuild));
  const generalist = Boolean(rebuild?.affectGeneralist);
  const masterCv = Boolean(rebuild?.affectMasterCv);
  const these = changes.length > 1 ? 'these changes' : 'this change';
  let rebuildText: string | null = null;
  if (generalist && masterCv) {
    rebuildText = `Your Generalist Online Resume and Master CV can be recreated with ${these}.`;
  } else if (masterCv) {
    rebuildText = `Your Master CV can be recreated with ${these}; the one-page Generalist Online Resume leaves ${
      changes.length > 1 ? 'them' : 'it'
    } out.`;
  } else if (generalist) {
    rebuildText = `Your Generalist Online Resume can be recreated with ${these}.`;
  }
  const linkedin = changes.some((change) => change.linkedin);
  return {
    generalist,
    masterCv,
    linkedin,
    github: changes.some((change) => change.github),
    rebuildText,
    linkedinText: changes.some((change) => change.linkedin && change.action === 'removed')
      ? 'LinkedIn keeps deleted entries until you remove them there.'
      : null,
  };
}
