import type {
  ProfessionalCoreUpdateRequest,
  ProfessionalProfile,
  ProfileSectionName,
} from '../../api/profileTypes';
import { isSoftSkillCategory } from '../../utils/careerRichText';

export type BaselineRebuildStrategy = 'generalist_online_resume' | 'master_cv';

export interface BaselineRebuildRecommendation {
  affectGeneralist: boolean;
  affectMasterCv: boolean;
  sourceLabel: string;
  reason: string;
}

const GENERALIST_SECTIONS = new Set<ProfileSectionName>([
  'experiences',
  'projects',
  'education',
  'languages',
  'achievements',
  'interests',
]);

/**
 * Determine whether adding or modifying an embedded Career Database entry
 * impacts the Generalist Online Resume and/or Master CV.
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
  action: 'added' | 'updated' | 'removed',
): BaselineRebuildRecommendation | null {
  if (section === 'focusAreas') {
    return null;
  }

  if (section === 'volunteering') {
    return {
      affectGeneralist: false,
      affectMasterCv: true,
      sourceLabel: 'Volunteering',
      reason: `Volunteering entry ${action}. Volunteering is included in your Master CV.`,
    };
  }

  if (section === 'skills') {
    const isSoft = isSoftSkillCategory(String(payload.category ?? ''));
    if (isSoft) {
      return {
        affectGeneralist: false,
        affectMasterCv: true,
        sourceLabel: 'Soft Skill',
        reason: `Soft skill ${action}. Soft skills are included in your Master CV (omitted from 1-page resumes).`,
      };
    }
    return {
      affectGeneralist: true,
      affectMasterCv: true,
      sourceLabel: 'Hard Skill',
      reason: `Hard skill ${action}. This skill is includable in your Generalist Online Resume and Master CV.`,
    };
  }

  if (GENERALIST_SECTIONS.has(section)) {
    const label = section.charAt(0).toUpperCase() + section.slice(1);
    return {
      affectGeneralist: true,
      affectMasterCv: true,
      sourceLabel: label,
      reason: `${label} entry ${action}. This update is includable in your Generalist Online Resume and Master CV.`,
    };
  }

  return null;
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
    (prev.contact?.website ?? '') !== next.contact.website ||
    (prev.contact?.linkedin ?? '') !== next.contact.linkedin ||
    (prev.contact?.github ?? '') !== next.contact.github ||
    stableJson(prev.location) !== stableJson(next.location) ||
    stableJson(prev.i18n_strings?.about) !== stableJson(next.i18n_strings.about) ||
    (prev.metadata?.profilePicturePath ?? '') !==
      next.metadata.profilePicturePath;

  const phoneChanged =
    (prev.contact?.phone ?? '').trim() !== (next.contact.phone ?? '').trim();

  if (sharedChanged) {
    return {
      affectGeneralist: true,
      affectMasterCv: true,
      sourceLabel: 'Profile Core',
      reason:
        'Profile Core identity, bio, or public contact details changed. Both your Generalist Online Resume and Master CV can be updated.',
    };
  }

  if (phoneChanged) {
    return {
      affectGeneralist: false,
      affectMasterCv: true,
      sourceLabel: 'Phone Number',
      reason:
        'Phone number changed. Phone numbers are included in your Master CV (stripped from Generalist Online Resumes).',
    };
  }

  return null;
}

/**
 * One recommendation covering several saved changes: each baseline any of
 * them affects, with every distinct reason once.
 */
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
    sourceLabel: [...new Set(present.map((rec) => rec.sourceLabel))].join(', '),
    reason: [...new Set(present.map((rec) => rec.reason))].join(' '),
  };
}
