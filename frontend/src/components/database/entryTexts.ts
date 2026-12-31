import { PROFILE_LOCALES, type ProfileLocale, type ProfileSectionName } from '../../api/profileTypes';

/** A text as it is shown, and the language it is really in. */
export interface EntryText {
  /** The name of its field in the form. */
  label: string;
  /** One line, or every bullet. */
  lines: string[];
  lang: string;
}

/** Texts written as sentences, by the field they are in. The first one stands on the card. */
export const ENTRY_TEXTS: Partial<Record<ProfileSectionName, readonly (readonly [string, string])[]>> = {
  experiences: [
    ['briefDescription', 'Brief description'],
    ['detailedDescription', 'Detailed bullets'],
  ],
  projects: [
    ['briefDescription', 'Brief description'],
    ['detailedDescription', 'Detailed bullets'],
  ],
  education: [
    ['resumeDescription', 'Resume summary description'],
    ['highlights', 'Highlights'],
    ['detailedDescription', 'Detailed coursework and projects'],
    ['briefDescription', 'Brief website description'],
  ],
  volunteering: [
    ['briefDescription', 'Brief description'],
    ['detailedDescription', 'Detailed bullets'],
  ],
  focusAreas: [['description', 'Description']],
  interests: [['description', 'Description']],
};

/** The lines of a stored text in one language: a text is one line, a list has several. */
export function linesIn(value: unknown, locale: string): string[] {
  const own = (value as Record<string, unknown> | null | undefined)?.[locale];
  return (Array.isArray(own) ? own : [own]).flatMap((line) =>
    typeof line === 'string' && line.trim() ? [line.trim()] : [],
  );
}

/** What an entry says, in the language it is shown in or else in one that it has. */
export function textsOf(
  section: ProfileSectionName,
  item: Readonly<Record<string, unknown>>,
  locale: ProfileLocale,
): EntryText[] {
  return (ENTRY_TEXTS[section] ?? []).flatMap(([key, label]) => {
    const lang = [locale, ...PROFILE_LOCALES].find((own) => linesIn(item[key], own).length > 0);
    return lang ? [{ label, lines: linesIn(item[key], lang), lang }] : [];
  });
}
