export type LocalizedString = Record<string, string>;
export type LocalizedArray = Record<string, string[]>;

export type ProfileSectionName =
  | 'focusAreas'
  | 'skills'
  | 'languages'
  | 'experiences'
  | 'education'
  | 'projects'
  | 'volunteering'
  | 'achievements'
  | 'interests';

export type DocumentArchiveCollection = 'resumes' | 'coverLetters';

export const PROFILE_LOCALES = ['en', 'fr', 'pt-br'] as const;
export type ProfileLocale = (typeof PROFILE_LOCALES)[number];

export interface ProfessionalContact {
  email: string;
  phone?: string | null;
  website: string;
  linkedin: string;
  github: string;
}

export interface ProfessionalMetadata {
  profilePicturePath: string;
  defaultLanguage: string;
  resumeMaxPages?: number | null;
  [key: string]: unknown;
}

export interface ProfessionalI18nStrings {
  tagline: LocalizedString;
  about: LocalizedString;
}

export interface FocusAreaItem {
  _id: string;
  icon: string;
  title: LocalizedString;
  description: LocalizedString;
  metadata: { displayOrder: number; isActive: boolean };
}

export interface SkillItem {
  _id: string;
  category: string;
  subCategory: string;
  name: LocalizedString;
  proficiencyLevel?: number | null;
  metadata: { displayOrder: number };
}

export interface LanguageItem {
  _id: string;
  language: LocalizedString;
  level: LocalizedString;
  frameworkOrStandard: string;
  metadata: { displayOrder: number };
}

export interface ExperienceItem {
  _id: string;
  companyUrl: string;
  timeline: { startDate: string; endDate: string | null };
  metadata: { showOnWebsite: boolean };
  title: LocalizedString;
  company: LocalizedString;
  location: LocalizedString;
  briefDescription: LocalizedString;
  detailedDescription: LocalizedArray;
  techStackRefs: string[];
}

export interface EducationItem {
  _id: string;
  institutionUrl: string;
  timeline: {
    startDate: string;
    courseworkEndDate?: string | null;
    endDate: string | null;
  };
  metadata: { ongoing: boolean; showOnWebsite: boolean; type: string };
  degree: LocalizedString;
  institution: LocalizedString;
  country: LocalizedString;
  briefDescription: LocalizedString;
  highlights: LocalizedArray;
  detailedDescription: LocalizedArray;
  resumeDescription: LocalizedString;
}

export interface ProjectItem {
  _id: string;
  url: string;
  timeline: { startDate: string; endDate: string | null };
  metadata: { showOnWebsite: boolean; priorityScore: number };
  name: LocalizedString;
  briefDescription: LocalizedString;
  detailedDescription: LocalizedArray;
  techStackRefs: string[];
}

export interface VolunteeringItem {
  _id: string;
  organizationUrl: string;
  timeline: { startDate: string; endDate: string | null };
  metadata: { showOnWebsite: boolean };
  roleTitle: LocalizedString;
  organization: LocalizedString;
  location: LocalizedString;
  briefDescription: LocalizedString;
  detailedDescription: LocalizedArray;
}

export interface AchievementItem {
  _id: string;
  link: string;
  dateIssued: string[];
  metadata: {
    displayTitle: LocalizedString;
    linkText: LocalizedString;
    showOnWebsite: boolean;
  };
  event: LocalizedString;
  eventType: LocalizedString;
  awardOrRole: LocalizedString;
  issuer: LocalizedString;
}

export interface InterestItem {
  _id: string;
  title: LocalizedString;
  description: LocalizedString;
  metadata: { showOnWebsite: boolean; displayOrder: number };
}

export type AnySectionItem =
  | FocusAreaItem
  | SkillItem
  | LanguageItem
  | ExperienceItem
  | EducationItem
  | ProjectItem
  | VolunteeringItem
  | AchievementItem
  | InterestItem;

export interface ProfessionalProfile {
  _id: string;
  name: string;
  contact: ProfessionalContact;
  location: LocalizedString;
  metadata: ProfessionalMetadata;
  i18n_strings: ProfessionalI18nStrings;
  focusAreas: FocusAreaItem[];
  skills: SkillItem[];
  languages: LanguageItem[];
  experiences: ExperienceItem[];
  education: EducationItem[];
  projects: ProjectItem[];
  volunteering: VolunteeringItem[];
  achievements: AchievementItem[];
  interests: InterestItem[];
}

export interface ProfileSectionCounts {
  focusAreas: number;
  skills: number;
  languages: number;
  experiences: number;
  education: number;
  projects: number;
  volunteering: number;
  achievements: number;
  interests: number;
  resumes: number;
  coverLetters: number;
}

export interface ProfessionalCoreUpdateRequest {
  name: string;
  contact: ProfessionalContact;
  location: LocalizedString;
  metadata: ProfessionalMetadata;
  i18n_strings: ProfessionalI18nStrings;
}

export interface ProfessionalProfileResponse {
  profile: ProfessionalProfile;
  counts: ProfileSectionCounts;
}

export interface EmbeddedItemMutationResponse {
  section: ProfileSectionName;
  item_id: string;
  item: Record<string, unknown>;
  profile: ProfessionalProfile;
  counts: ProfileSectionCounts;
}

export interface EmbeddedItemDeleteResponse {
  section: ProfileSectionName;
  item_id: string;
  deleted: boolean;
  cleaned_skill_refs: number;
  profile: ProfessionalProfile;
  counts: ProfileSectionCounts;
}

export interface ArchivedDocument {
  id: string;
  collection: DocumentArchiveCollection;
  target_language: string;
  target_role: string;
  target_company: string;
  target_country: string;
  template_used: string;
  generated_at: string;
  pdf_url: string;
  has_latex: boolean;
}

export interface ArchivedDocumentsResponse {
  resumes: ArchivedDocument[];
  cover_letters: ArchivedDocument[];
}

export interface DeleteArchivedDocumentResponse {
  collection: DocumentArchiveCollection;
  doc_id: string;
  deleted: boolean;
  cloudinary_deleted: boolean;
}

export interface DeployPortfolioResponse {
  triggered: boolean;
  detail: string;
}
