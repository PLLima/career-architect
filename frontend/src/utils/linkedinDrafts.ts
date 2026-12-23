import type { LinkedInTextDraft, LinkedInTextSection } from '../api/linkedinTypes';
import {
  PROFILE_LOCALES,
  type ProfessionalProfile,
  type ProfileLocale,
} from '../api/profileTypes';
import type { LinkedInField, LinkedInGroup } from './linkedinExport';
import { snapshotKey } from './linkedinSnapshot';
import { LINKEDIN_LIMITS, assembleAbouts, assembleStar, storedAbout } from './linkedinStyle';
import { loadStoredRecord, saveStoredRecord } from './storedRecord';

/**
 * LinkedIn texts the model wrote, kept on this computer until the user goes
 * back to the text taken from the Career Database. A text is written, replaced
 * and dropped in every language at once: its versions translate one another.
 */
export interface FieldDraft {
  text: string;
  /** The Career Database text it replaced, to tell when the profile moved on. */
  base: string;
  warnings: string[];
}

export type FieldDrafts = Readonly<Record<string, FieldDraft>>;

/** The Career Database version of every block, in each language. */
export type LocalizedGroups = Readonly<Record<ProfileLocale, LinkedInGroup[]>>;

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

/** One value per language. */
export const byLocale = <T>(value: (locale: ProfileLocale) => T): Record<ProfileLocale, T> =>
  Object.fromEntries(PROFILE_LOCALES.map((locale) => [locale, value(locale)])) as Record<
    ProfileLocale,
    T
  >;

/** The written parts laid out in the user's style, by field, in every language. */
export function writtenFields(
  section: LinkedInTextSection,
  { languages }: LinkedInTextDraft,
  profile: ProfessionalProfile,
): Record<ProfileLocale, Record<string, string>> {
  const abouts = assembleAbouts(
    new Map(
      PROFILE_LOCALES.map((locale) => {
        const { tech_stack: chosen, ...text } = languages[locale];
        const techStack = chosen.length > 0 ? chosen : storedAbout(profile, locale).techStack;
        return [locale, { ...text, techStack }];
      }),
    ),
    profile,
  );
  const fields = (locale: ProfileLocale): Record<string, string> => {
    const text = languages[locale];
    if (section === 'profileCore') {
      return { headline: text.headline, about: text.intro ? (abouts.get(locale) ?? '') : '' };
    }
    return { description: section === 'projects' ? assembleStar(text, locale) : text.description };
  };
  return byLocale((locale) =>
    Object.fromEntries(Object.entries(fields(locale)).filter(([, text]) => text.trim())),
  );
}

const storedText = (groups: readonly LinkedInGroup[], blockId: string, fieldKey: string): string =>
  groups
    .flatMap((group) => group.blocks)
    .find((block) => block.id === blockId)
    ?.fields.find((field) => field.key === fieldKey)?.text ?? '';

/** The drafts with a block's text replaced in every language by what the model wrote. */
export function rememberWritten(
  drafts: FieldDrafts,
  blockId: string,
  written: Record<ProfileLocale, Record<string, string>>,
  stored: LocalizedGroups,
  warnings: string[],
): FieldDrafts {
  const added = PROFILE_LOCALES.flatMap((locale) => {
    const fields = Object.entries(written[locale]);
    return fields.map(([key, text], index): [string, FieldDraft] => [
      snapshotKey(locale, blockId, key),
      {
        text,
        base: storedText(stored[locale], blockId, key),
        // They are about the whole block: once, under its last text.
        warnings: index === fields.length - 1 ? warnings : [],
      },
    ]);
  });
  return { ...drafts, ...Object.fromEntries(added) };
}

/** The drafts without one field's text, in any language. */
export function withoutDraft(drafts: FieldDrafts, blockId: string, fieldKey: string): FieldDrafts {
  const dropped = new Set(PROFILE_LOCALES.map((code) => snapshotKey(code, blockId, fieldKey)));
  return Object.fromEntries(Object.entries(drafts).filter(([key]) => !dropped.has(key)));
}

/** How many texts the model wrote in each language, for the entries that still exist. */
export function countWritten(
  stored: LocalizedGroups,
  drafts: FieldDrafts,
): Record<ProfileLocale, number> {
  return byLocale(
    (locale) =>
      stored[locale]
        .flatMap((group) => group.blocks)
        .flatMap((block) =>
          WRITTEN_FIELDS.filter(({ key }) => drafts[snapshotKey(locale, block.id, key)]),
        ).length,
  );
}

/** The groups in `locale`, with each written text in place of the Career Database one. */
export function withDrafts(
  stored: LocalizedGroups,
  drafts: FieldDrafts,
  locale: ProfileLocale,
): LinkedInGroup[] {
  // A change in one language leaves the others behind too: they say the same thing.
  const outdated = (blockId: string, fieldKey: string) =>
    PROFILE_LOCALES.some((code) => {
      const draft = drafts[snapshotKey(code, blockId, fieldKey)];
      return draft !== undefined && draft.base !== storedText(stored[code], blockId, fieldKey);
    });
  return stored[locale].map((group) => ({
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
                draft: { warnings: draft.warnings, outdated: outdated(block.id, field.key) },
              }
            : field;
        }),
      };
    }),
  }));
}
