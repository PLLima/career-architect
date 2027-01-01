import type { Stage, State } from './applicationTypes';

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
  website?: string | null;
  linkedin?: string | null;
  github?: string | null;
}

export interface ProfessionalMetadata {
  profilePicturePath: string;
  defaultLanguage: string;
  resumeMaxPages?: number | null;
  /** Most projects the portfolio website shows (default 6). */
  websiteMaxProjects?: number;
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

export type AchievementOutcome = '' | 'result' | 'participation';

export interface AchievementItem {
  _id: string;
  link: string;
  dateIssued: string[];
  metadata: {
    displayTitle: LocalizedString;
    linkText: LocalizedString;
    showOnWebsite: boolean;
    /** Whether it shows a result; "" or missing lets the app tell from the award or role. */
    outcome?: AchievementOutcome;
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
  applications: number;
}

/** What the Main Menu says besides the numbers of the profile. */
export interface Overview {
  /** Applications with something to do. */
  your_turn: number;
  /** Applications that wait for an answer. */
  waiting: number;
  /** When the last look for new jobs was done, or "". */
  last_look_at: string;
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
  /** The applications it belongs to, and where they stand. */
  applications: DocumentApplication[];
}

export interface DocumentApplication {
  id: string;
  stage: Stage;
  state: State;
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

export interface ManagedMediaAsset {
  local_filename: string;
  cloudinary_name: string;
  asset_format: string;
  cached_locally: boolean;
  local_bytes: number | null;
  /** Authoritative byte size of the Cloudinary original (null when unknown). */
  cloudinary_bytes?: number | null;
  cloudinary_url: string;
  /** Pixel size and upload time of the Cloudinary original, when known. */
  width?: number | null;
  height?: number | null;
  uploaded_at?: string;
}

export interface MediaAssetsResponse {
  cloudinary_configured: boolean;
  assets: ManagedMediaAsset[];
}

export interface MediaUploadRequest {
  filename: string;
  content_base64: string;
  sync_to_cloudinary?: boolean;
}

export interface ProfilePhotoUploadResponse {
  uploaded_to_cloudinary: boolean;
  original_bytes: number;
  default_bytes: number;
  light_bytes: number;
  profile_picture_url: string;
  assets: ManagedMediaAsset[];
}

export interface SignatureUploadResponse {
  uploaded_to_cloudinary: boolean;
  bytes_written: number;
  signature_url: string;
  assets: ManagedMediaAsset[];
}

export interface MediaSyncResponse {
  synced_files: string[];
  assets: ManagedMediaAsset[];
}

export interface MediaDeleteResponse {
  filename: string;
  deleted_local: boolean;
  deleted_cloud: boolean;
  assets: ManagedMediaAsset[];
}

export interface IntakeUploadedFile {
  filename: string;
  content_base64: string;
}

export interface SuggestedSkillDraft {
  category: string;
  subCategory: string;
  name: LocalizedString;
  proficiencyLevel?: number | null;
  metadata?: { displayOrder: number };
}

/** What the Career Intake can draft: a section, or the profile's tagline and about. */
export type IntakeTarget = ProfileSectionName | 'profileCore';

export interface IntakeDraftRequest {
  notes: string;
  /** Draft one entry for each of these targets; empty lets the assistant choose. */
  target_sections?: IntakeTarget[];
  images?: string[];
  files?: IntakeUploadedFile[];
  provider?: 'gemini' | 'ollama';
  gemini_tier?: 'paid' | 'free';
}

/** One drafted entry, reviewed and committed on its own. */
export interface IntakeEntryDraft {
  section: ProfileSectionName;
  item: Record<string, unknown>;
  matched_skill_ids: string[];
  suggested_new_skills: SuggestedSkillDraft[];
  rationale: string;
  /** STAR follow-up questions about missing details (usually measurable results). */
  star_gaps?: string[];
  /**
   * "update"/"delete" change the stored entry `item_id` (labelled `item_label`);
   * an update's `item` is that entry with the requested changes. Default "create".
   */
  action?: 'create' | 'update' | 'delete';
  item_id?: string | null;
  item_label?: string;
  /** Suggested by the assistant on its own, e.g. the award a project implies. */
  implied?: boolean;
  /** A link it wrote that neither the notes and files nor the profile hold; not in `item`. */
  left_out_link?: string;
}

/** A rewrite of the profile's tagline and about/summary seed. */
export interface IntakeCoreDraft {
  section: 'profileCore';
  action?: 'update';
  item: { tagline: LocalizedString; about: LocalizedString };
  matched_skill_ids: string[];
  suggested_new_skills: SuggestedSkillDraft[];
  rationale: string;
  star_gaps?: string[];
  item_id?: null;
  item_label?: string;
  implied?: boolean;
}

export type IntakeDraft = IntakeEntryDraft | IntakeCoreDraft;

export interface IntakeDraftResponse {
  /** Usually one entry; e.g. an award-winning project drafts a project and an achievement. */
  drafts: IntakeDraft[];
  /** The assistant's reply; with no drafts it says why nothing needs changing. */
  message?: string;
  provider_used: string;
  model_used: string;
  extracted_attachments_count: number;
}

export interface IntakeCommitRequest {
  section: ProfileSectionName;
  item: Record<string, unknown>;
  new_skills?: SuggestedSkillDraft[];
  /** Shown projects to hide when this one would exceed the website's cap. */
  hide_on_website?: string[];
  /** Update this existing entry instead of adding a new one. */
  item_id?: string;
}

/** A stored entry resembling one being added. */
export interface SimilarEntry {
  item_id: string;
  /** e.g. "Software Engineer · Acme". */
  label: string;
  /** 0-1 label similarity (1 when identical). */
  score: number;
  /** Same content, ignoring display-only metadata. */
  identical: boolean;
}

export interface SimilarEntriesResponse {
  section: ProfileSectionName;
  matches: SimilarEntry[];
}

export interface IntakeCommitResponse {
  section: ProfileSectionName;
  item_id: string;
  item: Record<string, unknown>;
  created_skill_ids: string[];
  profile: ProfessionalProfile;
  counts: ProfileSectionCounts;
  /** True when an existing entry was updated instead of added. */
  updated?: boolean;
}
