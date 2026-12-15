import type {
  AchievementItem,
  EducationItem,
  ExperienceItem,
  FocusAreaItem,
  InterestItem,
  LanguageItem,
  LocalizedString,
  ProfileSectionName,
  ProjectItem,
  SkillItem,
  VolunteeringItem,
} from '../../api/profileTypes';

export type DatabaseNavKey = 'core' | ProfileSectionName | 'documents';

export interface SectionConfig {
  key: ProfileSectionName;
  label: string;
  singular: string;
  description: string;
}

export const PROFILE_SECTIONS: SectionConfig[] = [
  {
    key: 'experiences',
    label: 'Experiences',
    singular: 'Experience',
    description: 'Work history, internships, tutoring roles, and linked technical skills.',
  },
  {
    key: 'projects',
    label: 'Projects',
    singular: 'Project',
    description: 'Engineering projects, hackathon builds, priority scores, and tech stack links.',
  },
  {
    key: 'education',
    label: 'Education',
    singular: 'Education Entry',
    description: 'Degrees, coursework timelines, academic highlights, and resume summaries.',
  },
  {
    key: 'skills',
    label: 'Skills',
    singular: 'Skill',
    description: 'Hard and soft skills referenced by experiences and projects.',
  },
  {
    key: 'languages',
    label: 'Languages',
    singular: 'Language',
    description: 'Spoken languages, proficiency levels, and certification frameworks (e.g., CEFR).',
  },
  {
    key: 'focusAreas',
    label: 'Focus Areas',
    singular: 'Focus Area',
    description: 'Portfolio specialty pillars displayed on pllima.com with Lucide icons.',
  },
  {
    key: 'volunteering',
    label: 'Volunteering',
    singular: 'Volunteering Entry',
    description: 'Civic outreach, student associations, and community leadership roles.',
  },
  {
    key: 'achievements',
    label: 'Achievements',
    singular: 'Achievement',
    description: 'Hackathon awards, scholarships, olympiads, and multi-year recognitions.',
  },
  {
    key: 'interests',
    label: 'Interests',
    singular: 'Interest',
    description: 'Personal interests included on Master and Continental CVs.',
  },
];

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

export function emptyLocalizedString(): LocalizedString {
  return { en: '', fr: '', 'pt-br': '' };
}

export function emptyLocalizedArray(): Record<string, string[]> {
  return { en: [], fr: [], 'pt-br': [] };
}

export function createEmptySectionItem(
  section: ProfileSectionName,
): Record<string, unknown> {
  const ym = new Date().toISOString().slice(0, 7);
  switch (section) {
    case 'focusAreas':
      return {
        icon: 'Code',
        title: emptyLocalizedString(),
        description: emptyLocalizedString(),
        metadata: { displayOrder: 0, isActive: true },
      };
    case 'skills':
      return {
        category: 'Hard Skill',
        subCategory: 'Languages',
        name: emptyLocalizedString(),
        proficiencyLevel: 4,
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
        timeline: { startDate: ym, endDate: null },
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
        timeline: { startDate: ym, courseworkEndDate: null, endDate: null },
        metadata: { ongoing: true, showOnWebsite: true, type: 'Degree' },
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
        timeline: { startDate: ym, endDate: ym },
        metadata: { showOnWebsite: true, priorityScore: 5 },
        name: emptyLocalizedString(),
        briefDescription: emptyLocalizedString(),
        detailedDescription: emptyLocalizedArray(),
        techStackRefs: [],
      };
    case 'volunteering':
      return {
        organizationUrl: '',
        timeline: { startDate: ym, endDate: ym },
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
        dateIssued: [ym],
        metadata: {
          displayTitle: emptyLocalizedString(),
          linkText: emptyLocalizedString(),
          showOnWebsite: true,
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

export interface ItemCardSummary {
  title: string;
  subtitle: string;
  period: string;
  description: string;
  badges: string[];
  techStackRefs: string[];
  linkUrl: string;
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

export function summarizeSectionItem(
  section: ProfileSectionName,
  rawItem: Record<string, unknown>,
  locale: string = 'en',
): ItemCardSummary {
  switch (section) {
    case 'experiences': {
      const it = rawItem as unknown as ExperienceItem;
      return {
        title: pickLocalized(it.title, locale) || 'Untitled Role',
        subtitle: [pickLocalized(it.company, locale), pickLocalized(it.location, locale)]
          .filter(Boolean)
          .join(' • '),
        period: formatPeriod(it.timeline?.startDate, it.timeline?.endDate),
        description: pickLocalized(it.briefDescription, locale),
        badges: [it.metadata?.showOnWebsite ? 'Website' : 'Hidden'],
        techStackRefs: it.techStackRefs ?? [],
        linkUrl: it.companyUrl || '',
      };
    }
    case 'projects': {
      const it = rawItem as unknown as ProjectItem;
      return {
        title: pickLocalized(it.name, locale) || 'Untitled Project',
        subtitle: `Priority ${it.metadata?.priorityScore ?? 0}`,
        period: formatPeriod(it.timeline?.startDate, it.timeline?.endDate),
        description: pickLocalized(it.briefDescription, locale),
        badges: [it.metadata?.showOnWebsite ? 'Website' : 'Hidden'],
        techStackRefs: it.techStackRefs ?? [],
        linkUrl: it.url || '',
      };
    }
    case 'education': {
      const it = rawItem as unknown as EducationItem;
      const cw = it.timeline?.courseworkEndDate
        ? ` (CW ${it.timeline.courseworkEndDate})`
        : '';
      return {
        title: pickLocalized(it.institution, locale) || 'Untitled Institution',
        subtitle: [pickLocalized(it.degree, locale), pickLocalized(it.country, locale)]
          .filter(Boolean)
          .join(' • '),
        period: `${formatPeriod(it.timeline?.startDate, it.timeline?.endDate)}${cw}`,
        description:
          pickLocalized(it.resumeDescription, locale) ||
          pickLocalized(it.briefDescription, locale),
        badges: [
          it.metadata?.ongoing ? 'Ongoing' : 'Completed',
          it.metadata?.showOnWebsite ? 'Website' : 'Hidden',
          ...(it.metadata?.type ? [it.metadata.type] : []),
        ],
        techStackRefs: [],
        linkUrl: it.institutionUrl || '',
      };
    }
    case 'skills': {
      const it = rawItem as unknown as SkillItem;
      return {
        title: pickLocalized(it.name, locale) || 'Untitled Skill',
        subtitle: `${it.category} • ${it.subCategory}`,
        period: `Order #${it.metadata?.displayOrder ?? 0}`,
        description: '',
        badges: [
          it.subCategory,
          ...(it.proficiencyLevel ? [`Level ${it.proficiencyLevel}/5`] : []),
        ],
        techStackRefs: [],
        linkUrl: '',
      };
    }
    case 'languages': {
      const it = rawItem as unknown as LanguageItem;
      return {
        title: pickLocalized(it.language, locale) || 'Untitled Language',
        subtitle: pickLocalized(it.level, locale),
        period: `Order #${it.metadata?.displayOrder ?? 0}`,
        description: '',
        badges: it.frameworkOrStandard ? [it.frameworkOrStandard] : [],
        techStackRefs: [],
        linkUrl: '',
      };
    }
    case 'focusAreas': {
      const it = rawItem as unknown as FocusAreaItem;
      return {
        title: pickLocalized(it.title, locale) || 'Untitled Focus Area',
        subtitle: `Icon: ${it.icon}`,
        period: `Order #${it.metadata?.displayOrder ?? 0}`,
        description: pickLocalized(it.description, locale),
        badges: [it.metadata?.isActive ? 'Active' : 'Inactive'],
        techStackRefs: [],
        linkUrl: '',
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
        badges: [it.metadata?.showOnWebsite ? 'Website' : 'Hidden'],
        techStackRefs: [],
        linkUrl: it.organizationUrl || '',
      };
    }
    case 'achievements': {
      const it = rawItem as unknown as AchievementItem;
      return {
        title: pickLocalized(it.event, locale) || 'Untitled Achievement',
        subtitle: [
          pickLocalized(it.awardOrRole, locale),
          pickLocalized(it.issuer, locale),
        ]
          .filter(Boolean)
          .join(' • '),
        period: (it.dateIssued ?? []).join(', '),
        description: pickLocalized(it.metadata?.displayTitle, locale),
        badges: [
          ...(pickLocalized(it.eventType, locale)
            ? [pickLocalized(it.eventType, locale)]
            : []),
          it.metadata?.showOnWebsite ? 'Website' : 'Hidden',
        ],
        techStackRefs: [],
        linkUrl: it.link || '',
      };
    }
    case 'interests': {
      const it = rawItem as unknown as InterestItem;
      return {
        title: pickLocalized(it.title, locale) || 'Untitled Interest',
        subtitle: `Order #${it.metadata?.displayOrder ?? 0}`,
        period: '',
        description: pickLocalized(it.description, locale),
        badges: [it.metadata?.showOnWebsite ? 'Website' : 'Hidden'],
        techStackRefs: [],
        linkUrl: '',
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
