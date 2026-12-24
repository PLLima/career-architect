/** The languages documents are written in. */
const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  fr: 'French',
  'pt-br': 'Portuguese (Brazil)',
};

/** The name of a language, or its code when the app does not write in it. */
export const languageName = (code: string): string =>
  LANGUAGE_NAMES[code.trim().toLowerCase()] ?? code.trim().toUpperCase();
