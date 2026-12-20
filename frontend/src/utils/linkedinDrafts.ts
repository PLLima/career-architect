import type { LinkedInTextDraft, LinkedInTextSection } from '../api/linkedinTypes';
import type { ProfessionalProfile, ProfileLocale } from '../api/profileTypes';
import type { LinkedInField, LinkedInGroup } from './linkedinExport';
import { snapshotKey } from './linkedinSnapshot';
import { LINKEDIN_LIMITS, assembleAbout, assembleStar, storedAbout } from './linkedinStyle';
import { loadStoredRecord, saveStoredRecord } from './storedRecord';

/**
 * LinkedIn texts the model wrote, kept on this computer until the user goes
 * back to the text taken from the Career Database.
 */
export interface FieldDraft {
  text: string;
  /** The Career Database text it replaced, to tell when the profile moved on. */
  base: string;
  warnings: string[];
}

export type FieldDrafts = Readonly<Record<string, FieldDraft>>;

const STORAGE_KEY = 'career-architect:linkedin-drafts:v1';

const isDraft = (value: unknown): value is FieldDraft =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as FieldDraft).text === 'string' &&
  typeof (value as FieldDraft).base === 'string' &&
  Array.isArray((value as FieldDraft).warnings);

export const loadFieldDrafts = (): FieldDrafts => loadStoredRecord(STORAGE_KEY, isDraft);
export const saveFieldDrafts = (drafts: FieldDrafts): void => saveStoredRecord(STORAGE_KEY, drafts);

/** The fields a model can write, for blocks that do not have them yet. */
const WRITTEN_FIELDS: readonly Pick<LinkedInField, 'key' | 'label' | 'limit'>[] = [
  { key: 'headline', label: 'Headline', limit: LINKEDIN_LIMITS.headline },
  { key: 'about', label: 'About', limit: LINKEDIN_LIMITS.about },
  { key: 'description', label: 'Description', limit: LINKEDIN_LIMITS.projectDescription },
];

const WRITABLE_SECTIONS: Partial<Record<string, LinkedInTextSection>> = {
  intro: 'profileCore',
  projects: 'projects',
  achievements: 'achievements',
};

/**
 * What to ask the model for a block, or null when its Career Database text
 * already has LinkedIn's shape (positions, schools, volunteering, lists).
 */
export function writableText(
  blockId: string,
): { section: LinkedInTextSection; item_id: string } | null {
  const separator = blockId.indexOf(':');
  const section = WRITABLE_SECTIONS[blockId.slice(0, separator)];
  return section
    ? { section, item_id: section === 'profileCore' ? '' : blockId.slice(separator + 1) }
    : null;
}

/** The written parts laid out in the user's style, by field. */
export function writtenFields(
  section: LinkedInTextSection,
  draft: LinkedInTextDraft,
  profile: ProfessionalProfile,
  locale: ProfileLocale,
): Record<string, string> {
  const fields =
    section === 'profileCore'
      ? {
          headline: draft.headline,
          about: draft.intro
            ? assembleAbout(
                {
                  ...draft,
                  techStack:
                    draft.tech_stack.length > 0
                      ? draft.tech_stack
                      : storedAbout(profile, locale).techStack,
                },
                profile,
                locale,
              )
            : '',
        }
      : { description: section === 'projects' ? assembleStar(draft, locale) : draft.description };
  return Object.fromEntries(Object.entries(fields).filter(([, text]) => text.trim()));
}

/** The groups with each written text in place of the Career Database one. */
export function withDrafts(
  groups: LinkedInGroup[],
  drafts: FieldDrafts,
  locale: ProfileLocale,
): LinkedInGroup[] {
  return groups.map((group) => ({
    ...group,
    blocks: group.blocks.map((block) => {
      const written = WRITTEN_FIELDS.flatMap((field) => {
        const draft = drafts[snapshotKey(locale, block.id, field.key)];
        return draft ? [{ field, draft }] : [];
      });
      if (written.length === 0) {
        return block;
      }
      const missing = written
        .filter(({ field }) => !block.fields.some(({ key }) => key === field.key))
        .map(({ field }) => ({ ...field, text: '' }));
      return {
        ...block,
        fields: [...block.fields, ...missing].map((field) => {
          const draft = written.find((entry) => entry.field.key === field.key)?.draft;
          return draft
            ? {
                ...field,
                text: draft.text,
                draft: { warnings: draft.warnings, outdated: draft.base !== field.text },
              }
            : field;
        }),
      };
    }),
  }));
}
