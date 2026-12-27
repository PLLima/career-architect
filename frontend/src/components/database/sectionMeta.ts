import type {
  AchievementItem,
  EducationItem,
  ExperienceItem,
  FocusAreaItem,
  InterestItem,
  LanguageItem,
  LocalizedString,
  ProfileLocale,
  ProfileSectionName,
  ProjectItem,
  SkillItem,
  VolunteeringItem,
} from '../../api/profileTypes';
import {
  formatEnumLabel,
  isSoftSkillCategory,
} from '../../utils/careerRichText';
import { choiceLabel, levelLabel, outcomeOf } from '../../utils/entryChoices';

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

export function pickLocalized(
  value: LocalizedString | undefined,
  preferred: string = 'en',
): string {
  if (!value) {
    return '';
  }
  const direct = value[preferred]?.trim();
  if (direct) {
    return direct;
  }
  for (const fallback of ['en', 'fr', 'pt-br']) {
    const candidate = value[fallback]?.trim();
    if (candidate) {
      return candidate;
    }
  }
  const first = Object.values(value).find((item) => item.trim());
  return first?.trim() ?? '';
}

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

export interface CardBadge {
  label: string;
  tone?: 'default' | 'hard-skill' | 'soft-skill';
}

/** What the website setting of an interest does, said wherever it is shown. */
export const INTEREST_WEBSITE_NOTE =
  'Interests are not shown on the website, so this changes nothing there.';

interface WebsiteMetadataEntry {
  label: string;
  value: string;
  /** A sentence about the value, read as part of it. */
  note?: string;
}

export interface ItemCardSummary {
  title: string;
  subtitle: string;
  period: string;
  description: string;
  badges: CardBadge[];
  techStackRefs: string[];
  linkUrl: string;
  iconName?: string;
  websiteSettings: WebsiteMetadataEntry[];
}

function formatPeriod(start?: string, end?: string | null): string {
  if (!start && !end) {
    return '';
  }
  if (start && end && start === end) {
    return start;
  }
  return `${start || '?'} – ${end || 'Present'}`;
}

function yesNo(value: boolean | undefined): string {
  return value ? 'Visible' : 'Hidden';
}

export function summarizeSectionItem(
  section: ProfileSectionName,
  rawItem: Record<string, unknown>,
  locale: ProfileLocale = 'en',
): ItemCardSummary {
  switch (section) {
    case 'experiences': {
      const it = rawItem as unknown as ExperienceItem;
      return {
        title: pickLocalized(it.title, locale) || 'Untitled Role',
        subtitle: [
          pickLocalized(it.company, locale),
          pickLocalized(it.location, locale),
        ]
          .filter(Boolean)
          .join(' • '),
        period: formatPeriod(it.timeline?.startDate, it.timeline?.endDate),
        description: pickLocalized(it.briefDescription, locale),
        badges: [],
        techStackRefs: it.techStackRefs ?? [],
        linkUrl: it.companyUrl || '',
        websiteSettings: [
          {
            label: 'Website Visibility',
            value: yesNo(it.metadata?.showOnWebsite),
          },
        ],
      };
    }
    case 'projects': {
      const it = rawItem as unknown as ProjectItem;
      return {
        title: pickLocalized(it.name, locale) || 'Untitled Project',
        subtitle: '',
        period: formatPeriod(it.timeline?.startDate, it.timeline?.endDate),
        description: pickLocalized(it.briefDescription, locale),
        badges: [],
        techStackRefs: it.techStackRefs ?? [],
        linkUrl: it.url || '',
        websiteSettings: [
          {
            label: 'Website Visibility',
            value: yesNo(it.metadata?.showOnWebsite),
          },
          {
            label: 'Priority Score',
            value: String(it.metadata?.priorityScore ?? 0),
          },
        ],
      };
    }
    case 'education': {
      const it = rawItem as unknown as EducationItem;
      const cw = it.timeline?.courseworkEndDate
        ? ` (CW ${it.timeline.courseworkEndDate})`
        : '';
      const badges: CardBadge[] = [
        { label: choiceLabel('status', it.metadata?.ongoing ? 'ongoing' : 'completed', locale) },
      ];
      if (it.metadata?.type) {
        badges.push({ label: choiceLabel('educationType', it.metadata.type, locale) });
      }
      return {
        title: pickLocalized(it.institution, locale) || 'Untitled Institution',
        subtitle: [
          pickLocalized(it.degree, locale),
          pickLocalized(it.country, locale),
        ]
          .filter(Boolean)
          .join(' • '),
        period: `${formatPeriod(it.timeline?.startDate, it.timeline?.endDate)}${cw}`,
        description:
          pickLocalized(it.resumeDescription, locale) ||
          pickLocalized(it.briefDescription, locale),
        badges,
        techStackRefs: [],
        linkUrl: it.institutionUrl || '',
        websiteSettings: [
          {
            label: 'Website Visibility',
            value: yesNo(it.metadata?.showOnWebsite),
          },
        ],
      };
    }
    case 'skills': {
      const it = rawItem as unknown as SkillItem;
      const isSoft = isSoftSkillCategory(it.category);
      const badges: CardBadge[] = [
        {
          label: choiceLabel('skillCategory', it.category, locale),
          tone: isSoft ? 'soft-skill' : 'hard-skill',
        },
      ];
      if (it.subCategory?.trim()) {
        badges.push({ label: choiceLabel('skillGroup', it.subCategory.trim(), locale) });
      }
      if (it.proficiencyLevel) {
        badges.push({ label: levelLabel(it.proficiencyLevel, locale) });
      }
      return {
        title: pickLocalized(it.name, locale) || 'Untitled Skill',
        subtitle: '',
        period: '',
        description: '',
        badges,
        techStackRefs: [],
        linkUrl: '',
        websiteSettings: [
          {
            label: 'Display Order',
            value: `#${it.metadata?.displayOrder ?? 0}`,
          },
        ],
      };
    }
    case 'languages': {
      const it = rawItem as unknown as LanguageItem;
      return {
        title: pickLocalized(it.language, locale) || 'Untitled Language',
        subtitle: pickLocalized(it.level, locale),
        period: '',
        description: '',
        badges: it.frameworkOrStandard
          ? [{ label: it.frameworkOrStandard }]
          : [],
        techStackRefs: [],
        linkUrl: '',
        websiteSettings: [
          {
            label: 'Display Order',
            value: `#${it.metadata?.displayOrder ?? 0}`,
          },
        ],
      };
    }
    case 'focusAreas': {
      const it = rawItem as unknown as FocusAreaItem;
      return {
        title: pickLocalized(it.title, locale) || 'Untitled Focus Area',
        subtitle: '',
        period: '',
        description: pickLocalized(it.description, locale),
        badges: [],
        techStackRefs: [],
        linkUrl: '',
        iconName: it.icon || 'code',
        websiteSettings: [
          {
            label: 'Active on Website',
            value: it.metadata?.isActive ? 'Active' : 'Inactive',
          },
          {
            label: 'Display Order',
            value: `#${it.metadata?.displayOrder ?? 0}`,
          },
          {
            label: 'Lucide Icon',
            value: it.icon || 'code',
          },
        ],
      };
    }
    case 'volunteering': {
      const it = rawItem as unknown as VolunteeringItem;
      return {
        title: pickLocalized(it.roleTitle, locale) || 'Untitled Volunteering',
        subtitle: [
          pickLocalized(it.organization, locale),
          pickLocalized(it.location, locale),
        ]
          .filter(Boolean)
          .join(' • '),
        period: formatPeriod(it.timeline?.startDate, it.timeline?.endDate),
        description: pickLocalized(it.briefDescription, locale),
        badges: [],
        techStackRefs: [],
        linkUrl: it.organizationUrl || '',
        websiteSettings: [
          {
            label: 'Website Visibility',
            value: yesNo(it.metadata?.showOnWebsite),
          },
        ],
      };
    }
    case 'achievements': {
      const it = rawItem as unknown as AchievementItem;
      const eventTypeLabel = pickLocalized(it.eventType, locale);
      const awardOrRole = pickLocalized(it.awardOrRole, locale);
      const outcome = outcomeOf(it.metadata?.outcome, awardOrRole);
      const displayTitle = pickLocalized(it.metadata?.displayTitle, locale);
      const linkText = pickLocalized(it.metadata?.linkText, locale);
      const websiteSettings: WebsiteMetadataEntry[] = [
        {
          label: 'Website Visibility',
          value: yesNo(it.metadata?.showOnWebsite),
        },
      ];
      if (displayTitle) {
        websiteSettings.push({ label: 'Display Title', value: displayTitle });
      }
      if (linkText) {
        websiteSettings.push({ label: 'Link Text', value: linkText });
      }
      return {
        title: pickLocalized(it.event, locale) || 'Untitled Achievement',
        subtitle: [
          awardOrRole,
          pickLocalized(it.issuer, locale),
        ]
          .filter(Boolean)
          .join(' • '),
        period: (it.dateIssued ?? []).join(', '),
        description: '',
        badges: [
          ...(eventTypeLabel ? [{ label: formatEnumLabel(eventTypeLabel) }] : []),
          ...(outcome === 'participation'
            ? [{ label: choiceLabel('outcome', outcome, locale) }]
            : []),
        ],
        techStackRefs: [],
        linkUrl: it.link || '',
        websiteSettings,
      };
    }
    case 'interests': {
      const it = rawItem as unknown as InterestItem;
      return {
        title: pickLocalized(it.title, locale) || 'Untitled Interest',
        subtitle: '',
        period: '',
        description: pickLocalized(it.description, locale),
        badges: [],
        techStackRefs: [],
        linkUrl: '',
        websiteSettings: [
          {
            label: 'Website Visibility',
            value: yesNo(it.metadata?.showOnWebsite),
            note: INTEREST_WEBSITE_NOTE,
          },
          {
            label: 'Display Order',
            value: `#${it.metadata?.displayOrder ?? 0}`,
          },
        ],
      };
    }
  }
}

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
