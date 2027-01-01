import type {
  ProfessionalCoreUpdateRequest,
  ProfessionalProfile,
  ProfileSectionName,
} from '../../api/profileTypes';
import { isSoftSkillCategory } from '../../utils/careerRichText';

export type BaselineRebuildStrategy = 'generalist_online_resume' | 'master_cv';

/** Which baseline documents a saved change can be carried into. */
export interface BaselineRebuildRecommendation {
  affectGeneralist: boolean;
  affectMasterCv: boolean;
}

const BOTH: BaselineRebuildRecommendation = { affectGeneralist: true, affectMasterCv: true };
const MASTER_CV_ONLY: BaselineRebuildRecommendation = {
  affectGeneralist: false,
  affectMasterCv: true,
};

const GENERALIST_SECTIONS = new Set<ProfileSectionName>([
  'experiences',
  'projects',
  'education',
  'languages',
  'achievements',
  'interests',
]);

/**
 * Whether adding, changing or deleting an entry of `section` affects the
 * Generalist Online Resume and/or the Master CV.
 *
 * Strictly mirrors `src/utils/data_sanitizer.py` and `strategy_rules.py`:
 * - `focusAreas` are website-only (stripped from all CVs) -> no prompt.
 * - `volunteering` and `soft_skill` entries affect Master CV only.
 * - `experiences`, `projects`, `education`, hard `skills`, `languages`,
 *   `achievements`, and `interests` (Continental FR/PT-BR) affect both.
 */
export function evaluateSectionBaselineImpact(
  section: ProfileSectionName,
  payload: Record<string, unknown>,
): BaselineRebuildRecommendation | null {
  if (section === 'volunteering') {
    return MASTER_CV_ONLY;
  }
  if (section === 'skills') {
    return isSoftSkillCategory(String(payload.category ?? '')) ? MASTER_CV_ONLY : BOTH;
  }
  return GENERALIST_SECTIONS.has(section) ? BOTH : null;
}

function stableJson(value: unknown): string {
  return JSON.stringify(value ?? '');
}

/**
 * Determine whether a Profile Core save modified CV-relevant fields.
 * - `i18n_strings.tagline` and `metadata.resumeMaxPages` do not affect baselines.
 * - `contact.phone` affects Master CV only (stripped from Generalist Online Resume).
 * - Identity, public contacts, location, about, and profile photo affect both.
 */
export function evaluateCoreBaselineImpact(
  prev: ProfessionalProfile,
  next: ProfessionalCoreUpdateRequest,
): BaselineRebuildRecommendation | null {
  const sharedChanged =
    prev.name !== next.name ||
    (prev.contact?.email ?? '') !== next.contact.email ||
    (prev.contact?.website ?? '').trim() !== (next.contact.website ?? '').trim() ||
    (prev.contact?.linkedin ?? '').trim() !== (next.contact.linkedin ?? '').trim() ||
    (prev.contact?.github ?? '').trim() !== (next.contact.github ?? '').trim() ||
    stableJson(prev.location) !== stableJson(next.location) ||
    stableJson(prev.i18n_strings?.about) !== stableJson(next.i18n_strings.about) ||
    (prev.metadata?.profilePicturePath ?? '') !==
      next.metadata.profilePicturePath;

  const phoneChanged =
    (prev.contact?.phone ?? '').trim() !== (next.contact.phone ?? '').trim();

  if (sharedChanged) {
    return BOTH;
  }
  return phoneChanged ? MASTER_CV_ONLY : null;
}

/** One recommendation covering several saved changes: each baseline any of them affects. */
export function mergeBaselineImpacts(
  recommendations: readonly (BaselineRebuildRecommendation | null)[],
): BaselineRebuildRecommendation | null {
  const present = recommendations.filter(
    (rec): rec is BaselineRebuildRecommendation => rec !== null,
  );
  if (present.length === 0) {
    return null;
  }
  return {
    affectGeneralist: present.some((rec) => rec.affectGeneralist),
    affectMasterCv: present.some((rec) => rec.affectMasterCv),
  };
}
