import {
  PROFILE_LOCALES,
  type EducationItem,
  type ProfessionalProfile,
  type ProfileLocale,
} from '../api/profileTypes';
import { byRecency, localized } from './profileExport';

/** What the person does now, for the introductions of their public profiles. */

/** "Étudiant" or "Étudiante", as the French texts of the profile say it; "" when they do not. */
function frenchStudent(profile: ProfessionalProfile): string {
  const [word = ''] = /étudiante?(?=\s+en\b)/i.exec(profile.i18n_strings?.about?.fr ?? '') ?? [];
  return word.toLowerCase().replace(/^é/, 'É');
}

const DOUBLE_DEGREE_RE = /double degree|dual degree|double diplôme|duplo diploma|dupla diplomação/i;

// Every language says that the degree is in progress, never that the person holds it.
const STUDENT: Record<ProfileLocale, (degree: string) => string> = {
  en: (degree) => `${degree} Student`,
  fr: (degree) => `${degree} (en cours)`,
  'pt-br': (degree) => `Estudante de ${degree}`,
};

const DOUBLE_DEGREE: Record<
  ProfileLocale,
  (degrees: string[], profile: ProfessionalProfile) => string
> = {
  en: (degrees) =>
    `${degrees.map((d) => d.replace(/^Bachelor of (?!Science|Arts)/i, '')).join(' & ')} Double Degree Student`,
  fr: (degrees, profile) => {
    const student = frenchStudent(profile);
    const title = student ? `${student} en double diplôme` : 'Double diplôme en cours';
    return `${title}\u00a0: ${degrees.join(' & ')}`;
  },
  'pt-br': (degrees) => `Estudante de duplo diploma: ${degrees.join(' & ')}`,
};

/** Degrees in progress, the one started first leading. */
export function ongoingDegrees(profile: ProfessionalProfile): EducationItem[] {
  return byRecency(profile.education ?? [])
    .filter((item) => item.metadata?.ongoing && item.metadata.type === 'degree')
    .reverse();
}

/**
 * True when the profile itself says, in any language, that the two ongoing degrees form a
 * double degree, so that every language says the same.
 */
export function isDoubleDegree(profile: ProfessionalProfile, degrees: EducationItem[]): boolean {
  return (
    degrees.length === 2 &&
    [profile.i18n_strings?.about, ...degrees.map((degree) => degree.briefDescription)].some(
      (text) => PROFILE_LOCALES.some((locale) => DOUBLE_DEGREE_RE.test(localized(text, locale))),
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
      role: isDoubleDegree(profile, degrees)
        ? DOUBLE_DEGREE[locale](names, profile)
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
