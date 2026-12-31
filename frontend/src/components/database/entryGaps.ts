/** What an entry still needs before a document or a reader can use all of it. */
import { Languages, Link2Off, type LucideIcon, PencilLine } from 'lucide-react';
import {
  type ExperienceItem,
  PROFILE_LOCALES,
  type ProfessionalProfile,
  type ProfileLocale,
  type ProfileSectionName,
  type ProjectItem,
} from '../../api/profileTypes';
import { isSoftSkillCategory } from '../../utils/careerRichText';
import { languageName } from '../../utils/languageNames';
import { listOf } from '../../utils/listOf';
import { ENTRY_TEXTS, linesIn } from './entryTexts';
import { PROFILE_SECTIONS } from './sectionMeta';

type Item = Readonly<Record<string, unknown>>;

/** An entry that a skill is linked to. */
export type SkillUse =
  | { section: 'experiences'; item: ExperienceItem }
  | { section: 'projects'; item: ProjectItem };

/** What only the whole record knows about one of its entries. */
export interface RecordFacts {
  /** The languages that the record is written in. */
  languages: readonly ProfileLocale[];
  /** By the ID of a skill. */
  usesOfSkill: ReadonlyMap<string, readonly SkillUse[]>;
}

export interface EntryGap {
  icon: LucideIcon;
  /** In a few words, for a pill. */
  name: string;
  /** What is missing exactly, and what it changes. */
  advice: string;
}

/** A document prints at least one sentence about each of these. */
const TOLD_IN_DOCUMENTS: ReadonlySet<ProfileSectionName> = new Set([
  'experiences',
  'projects',
  'volunteering',
]);

const NO_DESCRIPTION: EntryGap = {
  icon: PencilLine,
  name: 'No description yet',
  advice: 'A document can only name it. Add a brief description or a bullet.',
};
const NOT_LINKED: EntryGap = {
  icon: Link2Off,
  name: 'Not linked yet',
  advice:
    'No experience or project is linked to it. A one-page resume lists the skills that its own entries use.',
};

const itemsOf = (profile: ProfessionalProfile | null, section: ProfileSectionName) =>
  (profile?.[section] ?? []) as unknown as Item[];

/** The languages of each text that an entry has. */
const languagesOfTexts = (section: ProfileSectionName, item: Item) =>
  (ENTRY_TEXTS[section] ?? [])
    .map(([key, label]) => ({
      label,
      languages: PROFILE_LOCALES.filter((locale) => linesIn(item[key], locale).length > 0),
    }))
    .filter(({ languages }) => languages.length > 0);

/**
 * What the whole record says. It is written in a language once at least half of its texts are,
 * so that nobody is told about a language that they do not write in.
 */
export function readRecord(profile: ProfessionalProfile | null): RecordFacts {
  const texts = PROFILE_SECTIONS.flatMap(({ key }) =>
    itemsOf(profile, key).flatMap((item) => languagesOfTexts(key, item)),
  );
  const languages = PROFILE_LOCALES.filter((locale) => {
    const count = texts.filter((text) => text.languages.includes(locale)).length;
    return count > 0 && count * 2 >= texts.length;
  });

  const usesOfSkill = new Map<string, SkillUse[]>();
  const uses: SkillUse[] = [
    ...(profile?.experiences ?? []).map((item) => ({ section: 'experiences' as const, item })),
    ...(profile?.projects ?? []).map((item) => ({ section: 'projects' as const, item })),
  ];
  for (const use of uses) {
    for (const id of use.item.techStackRefs ?? []) {
      usesOfSkill.set(id, [...(usesOfSkill.get(id) ?? []), use]);
    }
  }
  return { languages, usesOfSkill };
}

/** What an entry still needs; nothing for a complete one. */
export function gapsOf(section: ProfileSectionName, item: Item, record: RecordFacts): EntryGap[] {
  if (section === 'skills') {
    const isLinked = record.usesOfSkill.has(String(item._id));
    // Soft skills are only in a Master CV, which lists all of them.
    return isLinked || isSoftSkillCategory(String(item.category ?? '')) ? [] : [NOT_LINKED];
  }
  const texts = languagesOfTexts(section, item);
  if (texts.length === 0) {
    return TOLD_IN_DOCUMENTS.has(section) ? [NO_DESCRIPTION] : [];
  }
  const missing = record.languages.flatMap((locale) => {
    const labels = texts
      .filter(({ languages }) => !languages.includes(locale))
      .map(({ label }) => label);
    return labels.length > 0 ? [{ language: languageName(locale), labels }] : [];
  });
  if (missing.length === 0) {
    return [];
  }
  const parts = missing.map(({ language, labels }) => `${language}: ${labels.join(', ')}.`);
  return [
    {
      icon: Languages,
      name: `Text missing in ${listOf(missing.map(({ language }) => language))}`,
      advice: `${parts.join(' ')} Another language is shown there instead.`,
    },
  ];
}

/** How many entries of each section still need something. */
export function countGaps(profile: ProfessionalProfile): Record<ProfileSectionName, number> {
  const record = readRecord(profile);
  return Object.fromEntries(
    PROFILE_SECTIONS.map(({ key }) => [
      key,
      itemsOf(profile, key).filter((item) => gapsOf(key, item, record).length > 0).length,
    ]),
  ) as Record<ProfileSectionName, number>;
}
