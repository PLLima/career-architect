/** What the card of an entry shows, for every section of the Career Database. */
import {
  Award,
  Building2,
  CalendarDays,
  CircleCheck,
  CircleSlash,
  EyeOff,
  Flag,
  Globe,
  Hourglass,
  type LucideIcon,
  MapPin,
  SignalHigh,
  Tag,
  UserCheck,
  Users,
} from 'lucide-react';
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
import { formatEnumLabel, isSoftSkillCategory } from '../../utils/careerRichText';
import { choiceLabel, levelLabel, outcomeOf } from '../../utils/entryChoices';
import { initialsOf } from '../../utils/initials';
import { DATABASE_NAV_ICONS } from './databaseNavIcons';
import { resolveLucideIcon } from './lucideIconRegistry';
import { INTEREST_WEBSITE_NOTE, localizedIn } from './sectionMeta';

export interface EntryFact {
  text: string;
  /** The first fact, such as the employer, has none. */
  icon?: LucideIcon;
  /** Its language, when it is a text of the entry. */
  lang?: string;
}

export type EntryState = EntryFact & { icon: LucideIcon };

export interface WebsiteSetting {
  label: string;
  value: string;
  /** Language of the value, when it is a text of the entry. */
  lang?: string;
  /** A sentence about the value, read as part of it. */
  note?: string;
}

export interface EntrySummary {
  title: string;
  titleLang?: string;
  /** Initials or an icon, in front of the title. */
  mark: string | LucideIcon;
  facts: EntryFact[];
  states: EntryState[];
  skillIds: string[];
  linkUrl: string;
  websiteSettings: WebsiteSetting[];
}

/** What most entries do not have. */
const NOTHING_ELSE = { facts: [], states: [], skillIds: [], linkUrl: '', websiteSettings: [] };

/** A text of the entry as a fact; none when it is empty. */
function textFact(
  value: LocalizedString | undefined,
  locale: ProfileLocale,
  icon?: LucideIcon,
): EntryFact[] {
  const { text, lang } = localizedIn(value, locale);
  return text ? [{ text, lang, icon }] : [];
}

function titleOf(value: LocalizedString | undefined, locale: ProfileLocale, untitled: string) {
  const { text, lang } = localizedIn(value, locale);
  return text ? { title: text, titleLang: lang } : { title: untitled };
}

/** The initials of a name, or the icon of its section when it has no letters. */
const initialsMark = (value: LocalizedString | undefined, section: ProfileSectionName) =>
  initialsOf(localizedIn(value).text) || DATABASE_NAV_ICONS[section];

function periodFact(timeline?: { startDate?: string; endDate?: string | null }): EntryFact[] {
  const { startDate: start, endDate: end } = timeline ?? {};
  if (!start && !end) {
    return [];
  }
  const text = start && start === end ? start : `${start || '?'} – ${end || 'Present'}`;
  return [{ text, icon: CalendarDays }];
}

const websiteState = (isShown: boolean | undefined): EntryState =>
  isShown
    ? { text: 'Shown on website', icon: Globe }
    : { text: 'Hidden from website', icon: EyeOff };

const visibility = (isShown: boolean | undefined): WebsiteSetting => ({
  label: 'Website Visibility',
  value: isShown ? 'Visible' : 'Hidden',
});

const orderSetting = (metadata?: { displayOrder?: number }): WebsiteSetting => ({
  label: 'Display Order',
  value: `#${metadata?.displayOrder ?? 0}`,
});

type Describe<Item> = (item: Item, locale: ProfileLocale) => EntrySummary;

interface Describers {
  experiences: Describe<ExperienceItem>;
  projects: Describe<ProjectItem>;
  education: Describe<EducationItem>;
  skills: Describe<SkillItem>;
  languages: Describe<LanguageItem>;
  focusAreas: Describe<FocusAreaItem>;
  volunteering: Describe<VolunteeringItem>;
  achievements: Describe<AchievementItem>;
  interests: Describe<InterestItem>;
}

const DESCRIBERS: Describers = {
  experiences: (item, locale) => ({
    ...titleOf(item.title, locale, 'Untitled Role'),
    mark: initialsMark(item.company, 'experiences'),
    facts: [
      ...textFact(item.company, locale),
      ...textFact(item.location, locale, MapPin),
      ...periodFact(item.timeline),
    ],
    states: [websiteState(item.metadata?.showOnWebsite)],
    skillIds: item.techStackRefs ?? [],
    linkUrl: item.companyUrl || '',
    websiteSettings: [visibility(item.metadata?.showOnWebsite)],
  }),

  projects: (item, locale) => ({
    ...titleOf(item.name, locale, 'Untitled Project'),
    mark: initialsMark(item.name, 'projects'),
    facts: [
      ...periodFact(item.timeline),
      { text: `Priority ${item.metadata?.priorityScore ?? 0}`, icon: Flag },
    ],
    states: [websiteState(item.metadata?.showOnWebsite)],
    skillIds: item.techStackRefs ?? [],
    linkUrl: item.url || '',
    websiteSettings: [
      visibility(item.metadata?.showOnWebsite),
      { label: 'Priority Score', value: String(item.metadata?.priorityScore ?? 0) },
    ],
  }),

  education: (item, locale) => ({
    ...titleOf(item.institution, locale, 'Untitled Institution'),
    mark: initialsMark(item.institution, 'education'),
    facts: [
      ...textFact(item.degree, locale),
      ...textFact(item.country, locale, MapPin),
      ...periodFact(item.timeline),
      ...(item.timeline?.courseworkEndDate
        ? [{ text: `Coursework until ${item.timeline.courseworkEndDate}`, icon: CalendarDays }]
        : []),
      ...(item.metadata?.type
        ? [
            {
              text: choiceLabel('educationType', item.metadata.type, locale),
              icon: Tag,
              lang: locale,
            },
          ]
        : []),
    ],
    states: [
      ...(item.metadata?.ongoing
        ? [{ text: choiceLabel('status', 'ongoing', locale), icon: Hourglass, lang: locale }]
        : []),
      websiteState(item.metadata?.showOnWebsite),
    ],
    skillIds: [],
    linkUrl: item.institutionUrl || '',
    websiteSettings: [visibility(item.metadata?.showOnWebsite)],
  }),

  skills: (item, locale) => {
    const isSoft = isSoftSkillCategory(item.category);
    const group = item.subCategory?.trim();
    return {
      ...NOTHING_ELSE,
      ...titleOf(item.name, locale, 'Untitled Skill'),
      mark: isSoft ? Users : DATABASE_NAV_ICONS.skills,
      facts: [
        { text: choiceLabel('skillCategory', item.category, locale), lang: locale },
        // The usual group of the soft skills has the name of their category.
        ...(group && !(isSoft && group === 'Soft Skills')
          ? [{ text: choiceLabel('skillGroup', group, locale), icon: Tag, lang: locale }]
          : []),
        ...(item.proficiencyLevel
          ? [{ text: levelLabel(item.proficiencyLevel, locale), icon: SignalHigh, lang: locale }]
          : []),
      ],
      websiteSettings: [orderSetting(item.metadata)],
    };
  },

  languages: (item, locale) => ({
    ...NOTHING_ELSE,
    ...titleOf(item.language, locale, 'Untitled Language'),
    mark: DATABASE_NAV_ICONS.languages,
    facts: [
      ...textFact(item.level, locale),
      ...(item.frameworkOrStandard ? [{ text: item.frameworkOrStandard, icon: Award }] : []),
    ],
    websiteSettings: [orderSetting(item.metadata)],
  }),

  focusAreas: (item, locale) => ({
    ...NOTHING_ELSE,
    ...titleOf(item.title, locale, 'Untitled Focus Area'),
    mark: resolveLucideIcon(item.icon || 'code'),
    states: [
      item.metadata?.isActive
        ? { text: 'Active', icon: CircleCheck }
        : { text: 'Inactive', icon: CircleSlash },
    ],
    websiteSettings: [
      { label: 'Active on Website', value: item.metadata?.isActive ? 'Active' : 'Inactive' },
      orderSetting(item.metadata),
      { label: 'Lucide Icon', value: item.icon || 'code' },
    ],
  }),

  volunteering: (item, locale) => ({
    ...titleOf(item.roleTitle, locale, 'Untitled Volunteering'),
    mark: initialsMark(item.organization, 'volunteering'),
    facts: [
      ...textFact(item.organization, locale),
      ...textFact(item.location, locale, MapPin),
      ...periodFact(item.timeline),
    ],
    states: [websiteState(item.metadata?.showOnWebsite)],
    skillIds: [],
    linkUrl: item.organizationUrl || '',
    websiteSettings: [visibility(item.metadata?.showOnWebsite)],
  }),

  achievements: (item, locale) => {
    const award = localizedIn(item.awardOrRole, locale);
    const eventType = localizedIn(item.eventType, locale);
    const outcome = outcomeOf(item.metadata?.outcome, award.text);
    const dates = (item.dateIssued ?? []).join(', ');
    return {
      ...titleOf(item.event, locale, 'Untitled Achievement'),
      mark: DATABASE_NAV_ICONS.achievements,
      facts: [
        ...textFact(item.awardOrRole, locale),
        ...textFact(item.issuer, locale, Building2),
        ...(dates ? [{ text: dates, icon: CalendarDays }] : []),
        ...(eventType.text
          ? [{ text: formatEnumLabel(eventType.text), icon: Tag, lang: eventType.lang }]
          : []),
      ],
      states: [
        ...(outcome === 'participation'
          ? [{ text: choiceLabel('outcome', outcome, locale), icon: UserCheck, lang: locale }]
          : []),
        websiteState(item.metadata?.showOnWebsite),
      ],
      skillIds: [],
      linkUrl: item.link || '',
      websiteSettings: [
        visibility(item.metadata?.showOnWebsite),
        ...textFact(item.metadata?.displayTitle, locale).map(({ text, lang }) => ({
          label: 'Display Title',
          value: text,
          lang,
        })),
        ...textFact(item.metadata?.linkText, locale).map(({ text, lang }) => ({
          label: 'Link Text',
          value: text,
          lang,
        })),
      ],
    };
  },

  // The website does not show them, so no pill says that it does.
  interests: (item, locale) => ({
    ...NOTHING_ELSE,
    ...titleOf(item.title, locale, 'Untitled Interest'),
    mark: DATABASE_NAV_ICONS.interests,
    websiteSettings: [
      { ...visibility(item.metadata?.showOnWebsite), note: INTEREST_WEBSITE_NOTE },
      orderSetting(item.metadata),
    ],
  }),
};

/** What a stored entry, or a draft of one, is shown as. */
export function summarizeEntry(
  section: ProfileSectionName,
  item: Readonly<Record<string, unknown>>,
  locale: ProfileLocale = 'en',
): EntrySummary {
  // Each section has the describer of its own type, which the compiler cannot follow here.
  const describe = DESCRIBERS[section] as unknown as Describe<typeof item>;
  return describe(item, locale);
}
