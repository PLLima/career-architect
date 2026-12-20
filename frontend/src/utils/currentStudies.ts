import type { EducationItem, ProfessionalProfile, ProfileLocale } from '../api/profileTypes';
import { byRecency, localized } from './profileExport';

/** What the person does now, for the introductions of their public profiles. */

const DOUBLE_DEGREE_RE = /double degree|dual degree|double diplôme|duplo diploma|dupla diplomação/i;

const STUDENT: Record<ProfileLocale, (degree: string) => string> = {
  en: (degree) => `${degree} Student`,
  fr: (degree) => degree,
  'pt-br': (degree) => degree,
};

const DOUBLE_DEGREE: Record<ProfileLocale, (degrees: string[]) => string> = {
  en: (degrees) =>
    `${degrees.map((d) => d.replace(/^Bachelor of (?!Science|Arts)/i, '')).join(' & ')} Double Degree Student`,
  fr: (degrees) => `Double diplôme : ${degrees.join(' & ')}`,
  'pt-br': (degrees) => `Duplo diploma: ${degrees.join(' & ')}`,
};

/** Degrees in progress, the one started first leading. */
export function ongoingDegrees(profile: ProfessionalProfile): EducationItem[] {
  return byRecency(profile.education ?? [])
    .filter((item) => item.metadata?.ongoing && item.metadata.type === 'degree')
    .reverse();
}

/** True when the profile itself says the two ongoing degrees form a double degree. */
export function isDoubleDegree(
  profile: ProfessionalProfile,
  degrees: EducationItem[],
  locale: ProfileLocale,
): boolean {
  return (
    degrees.length === 2 &&
    [profile.i18n_strings?.about, ...degrees.map((degree) => degree.briefDescription)].some(
      (text) => DOUBLE_DEGREE_RE.test(localized(text, locale)),
    )
  );
}

/** "Federal University of X (UFX)" → "UFX"; a name without an acronym stays whole. */
export function shortInstitution(name: string): string {
  return /\(([A-Z][A-Za-z.&-]{1,11})\)/.exec(name)?.[1] ?? name;
}

/** The current studies, or the latest position when there are none, and where. */
export function currentRole(
  profile: ProfessionalProfile,
  locale: ProfileLocale,
): { role: string; places: string[] } {
  const degrees = ongoingDegrees(profile);
  const names = degrees.map((item) => localized(item.degree, locale)).filter(Boolean);
  if (names.length > 0) {
    return {
      role: isDoubleDegree(profile, degrees, locale)
        ? DOUBLE_DEGREE[locale](names)
        : STUDENT[locale](names.join(' & ')),
      // The current school leads, as it does on a CV.
      places: [...degrees]
        .reverse()
        .map((item) => shortInstitution(localized(item.institution, locale)))
        .filter(Boolean),
    };
  }
  const [job] = byRecency(profile.experiences ?? []);
  const company = localized(job?.company, locale);
  return { role: localized(job?.title, locale), places: company ? [company] : [] };
}
