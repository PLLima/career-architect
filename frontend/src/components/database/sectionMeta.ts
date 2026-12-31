import type { LocalizedString, ProfileSectionName } from '../../api/profileTypes';

/** Career Database views: Profile Core, media, each section, documents and external profiles. */
export type DatabaseNavKey =
  | 'core'
  | 'media'
  | ProfileSectionName
  | 'documents'
  | 'github'
  | 'linkedin';

export interface SectionConfig {
  key: ProfileSectionName;
  label: string;
  singular: string;
  description: string;
}

/** The field with an entry's web address, in the sections that have one. */
export const LINK_FIELDS: Partial<Record<ProfileSectionName, string>> = {
  experiences: 'companyUrl',
  education: 'institutionUrl',
  projects: 'url',
  volunteering: 'organizationUrl',
  achievements: 'link',
};

export const PROFILE_SECTIONS: SectionConfig[] = [
  {
    key: 'experiences',
    label: 'Experiences',
    singular: 'Experience',
    description:
      'Work history, internships, tutoring roles, and linked technical skills.',
  },
  {
    key: 'projects',
    label: 'Projects',
    singular: 'Project',
    description:
      'Engineering projects, hackathon builds, priority scores, and tech stack links.',
  },
  {
    key: 'education',
    label: 'Education',
    singular: 'Education Entry',
    description:
      'Degrees, coursework timelines, academic highlights, and resume summaries.',
  },
  {
    key: 'skills',
    label: 'Skills',
    singular: 'Skill',
    description:
      'Hard and soft skills referenced by experiences and projects. Create new skills inside an Experience or Project to keep links intact.',
  },
  {
    key: 'languages',
    label: 'Languages',
    singular: 'Language',
    description:
      'Spoken languages, proficiency levels, and certification frameworks (e.g., CEFR).',
  },
  {
    key: 'focusAreas',
    label: 'Focus Areas',
    singular: 'Focus Area',
    description:
      'The work you look for: shown on your portfolio website and compared with job postings.',
  },
  {
    key: 'volunteering',
    label: 'Volunteering',
    singular: 'Volunteering Entry',
    description:
      'Civic outreach, student associations, and community leadership roles.',
  },
  {
    key: 'achievements',
    label: 'Achievements',
    singular: 'Achievement',
    description:
      'Hackathon awards, scholarships, olympiads, and multi-year recognitions.',
  },
  {
    key: 'interests',
    label: 'Interests',
    singular: 'Interest',
    description: 'Personal interests included in Master and Continental CVs.',
  },
];

const OTHER_LABELS: Partial<Record<DatabaseNavKey, string>> = {
  core: 'Profile Core',
  media: 'Visual Media',
  documents: 'Saved Documents',
  github: 'GitHub',
  linkedin: 'LinkedIn',
};

/** Display name of a Career Database section ("projects" -> "Projects"). */
export function getSectionLabel(section: string): string {
  return PROFILE_SECTIONS.find((item) => item.key === section)?.label ?? section;
}

/** What the sidebar calls a part of the Career Database. */
export function databaseNavLabel(key: DatabaseNavKey): string {
  return OTHER_LABELS[key] ?? getSectionLabel(key);
}

/** A text in the language asked for, or else in one that it has, and which one that is. */
export function localizedIn(
  value: LocalizedString | undefined,
  preferred: string = 'en',
): { text: string; lang: string } {
  const languages = [preferred, 'en', 'fr', 'pt-br', ...Object.keys(value ?? {})];
  const lang = languages.find((own) => value?.[own]?.trim());
  return lang ? { text: value?.[lang].trim() ?? '', lang } : { text: '', lang: preferred };
}

export const pickLocalized = (value: LocalizedString | undefined, preferred?: string): string =>
  localizedIn(value, preferred).text;

function emptyLocalizedString(): LocalizedString {
  return { en: '', fr: '', 'pt-br': '' };
}

function emptyLocalizedArray(): Record<string, string[]> {
  return { en: [], fr: [], 'pt-br': [] };
}

export function createEmptySectionItem(
  section: ProfileSectionName,
): Record<string, unknown> {
  switch (section) {
    case 'focusAreas':
      return {
        icon: 'code',
        title: emptyLocalizedString(),
        description: emptyLocalizedString(),
        metadata: { displayOrder: 0, isActive: true },
      };
    case 'skills':
      return {
        category: 'hard_skill',
        subCategory: 'Languages',
        name: emptyLocalizedString(),
        proficiencyLevel: null,
        metadata: { displayOrder: 0 },
      };
    case 'languages':
      return {
        language: emptyLocalizedString(),
        level: emptyLocalizedString(),
        frameworkOrStandard: 'CEFR',
        metadata: { displayOrder: 0 },
      };
    case 'experiences':
      return {
        companyUrl: '',
        timeline: { startDate: '', endDate: null },
        metadata: { showOnWebsite: true },
        title: emptyLocalizedString(),
        company: emptyLocalizedString(),
        location: emptyLocalizedString(),
        briefDescription: emptyLocalizedString(),
        detailedDescription: emptyLocalizedArray(),
        techStackRefs: [],
      };
    case 'education':
      return {
        institutionUrl: '',
        timeline: { startDate: '', courseworkEndDate: null, endDate: null },
        metadata: { ongoing: true, showOnWebsite: true, type: 'degree' },
        degree: emptyLocalizedString(),
        institution: emptyLocalizedString(),
        country: emptyLocalizedString(),
        briefDescription: emptyLocalizedString(),
        highlights: emptyLocalizedArray(),
        detailedDescription: emptyLocalizedArray(),
        resumeDescription: emptyLocalizedString(),
      };
    case 'projects':
      return {
        url: '',
        timeline: { startDate: '', endDate: '' },
        metadata: { showOnWebsite: true, priorityScore: 5 },
        name: emptyLocalizedString(),
        briefDescription: emptyLocalizedString(),
        detailedDescription: emptyLocalizedArray(),
        techStackRefs: [],
      };
    case 'volunteering':
      return {
        organizationUrl: '',
        timeline: { startDate: '', endDate: '' },
        metadata: { showOnWebsite: true },
        roleTitle: emptyLocalizedString(),
        organization: emptyLocalizedString(),
        location: emptyLocalizedString(),
        briefDescription: emptyLocalizedString(),
        detailedDescription: emptyLocalizedArray(),
      };
    case 'achievements':
      return {
        link: '',
        dateIssued: [],
        metadata: {
          displayTitle: emptyLocalizedString(),
          linkText: emptyLocalizedString(),
          showOnWebsite: true,
          outcome: '',
        },
        event: emptyLocalizedString(),
        eventType: emptyLocalizedString(),
        awardOrRole: emptyLocalizedString(),
        issuer: emptyLocalizedString(),
      };
    case 'interests':
      return {
        title: emptyLocalizedString(),
        description: emptyLocalizedString(),
        metadata: { showOnWebsite: true, displayOrder: 0 },
      };
  }
}

/** What the website setting of an interest does, said wherever it is shown. */
export const INTEREST_WEBSITE_NOTE =
  'Interests are not shown on the website, so this changes nothing there.';

export function itemMatchesSearch(
  rawItem: Record<string, unknown>,
  query: string,
  skillNameById: Map<string, string>,
): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  const refs = Array.isArray(rawItem.techStackRefs)
    ? rawItem.techStackRefs
        .map((id) => skillNameById.get(String(id)) ?? '')
        .join(' ')
    : '';
  const haystack = `${JSON.stringify(rawItem)} ${refs}`.toLowerCase();
  return haystack.includes(normalized);
}
