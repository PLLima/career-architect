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
import { countOf } from '../../utils/countOf';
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
    (prev.contact?.website ?? '').trim() !== (next.contact.website ?? '').trim() ||
    (prev.contact?.github ?? '').trim() !== (next.contact.github ?? '').trim();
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

/** A deleted profile photo, which Continental resumes and the Master CV embed. */
export const PHOTO_REMOVED: SavedChange = {
  subject: 'photo',
  action: 'removed',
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

const entries = (count: number) => (count === 1 ? 'an entry' : countOf(count, 'entry', 'entries'));
const newEntries = (count: number) =>
  count === 1 ? 'a new entry' : countOf(count, 'new entry', 'new entries');

const SINGLE_VERB: Record<ChangeAction, (count: number) => string> = {
  added: (count) => `Saved ${newEntries(count)} to`,
  updated: (count) => `Updated ${entries(count)} in`,
  removed: (count) => `Deleted ${entries(count)} from`,
};

const LIST_VERB: Record<ChangeAction, (count: number) => string> = {
  added: (count) => (count === 1 ? 'New entry in' : `${countOf(count, 'new entry', 'new entries')} in`),
  updated: (count) => `Updated ${entries(count)} in`,
  removed: (count) => `Deleted ${entries(count)} from`,
};

const OWN_FIELDS: Partial<Record<ChangeSubject, string>> = {
  core: 'Updated your Profile Core',
  taglineAbout: 'Updated your tagline and about',
  photo: 'Updated your profile photo',
};

/** Changes of one kind, said once ("Updated 34 entries in Skills"). */
export interface ChangeGroup {
  /** The first change of the kind, which the others repeat. */
  change: SavedChange;
  count: number;
  /** New skills created and linked along with all of them. */
  createdSkillsCount: number;
}

/**
 * The changes grouped by what they did where, in the order they were first
 * made. A change with a note of its own stays alone, so the note is still said.
 */
export function groupChanges(changes: readonly SavedChange[]): ChangeGroup[] {
  const groups: ChangeGroup[] = [];
  const byKind = new Map<string, ChangeGroup>();
  for (const change of changes) {
    const kind = `${change.subject}:${change.action}`;
    const group = change.note ? undefined : byKind.get(kind);
    if (group) {
      group.count += 1;
      group.createdSkillsCount += change.createdSkillsCount;
      continue;
    }
    const fresh = { change, count: 1, createdSkillsCount: change.createdSkillsCount };
    groups.push(fresh);
    if (!change.note) {
      byKind.set(kind, fresh);
    }
  }
  return groups;
}

/** How a change, or `count` changes of its kind, reads: the verb and the section's name. */
export function describeChange(
  change: SavedChange,
  single: boolean,
  count = 1,
): { verb: string; section: string | null } {
  if (change.subject === 'photo' && change.action === 'removed') {
    return { verb: 'Removed your profile photo', section: null };
  }
  const own = OWN_FIELDS[change.subject];
  if (own) {
    return { verb: own, section: null };
  }
  return {
    verb: (single ? SINGLE_VERB : LIST_VERB)[change.action](count),
    section: getSectionLabel(change.subject as ProfileSectionName),
  };
}

/** What screen readers hear when changes are saved. */
export function savedText(changes: readonly SavedChange[]): string {
  const groups = groupChanges(changes);
  if (groups.length !== 1) {
    return `Saved ${changes.length} changes to your Career Database.`;
  }
  const { verb, section } = describeChange(groups[0].change, true, groups[0].count);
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
