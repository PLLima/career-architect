import type {
  ProfessionalCoreUpdateRequest,
  ProfessionalProfile,
} from '../api/profileTypes';
import { getWebsiteMaxProjects } from './websiteSlots';

/**
 * The Profile Core update request that saves `profile` unchanged: the base
 * for editing it in the Career Database or replacing only its tagline and
 * about from the Career Intake.
 */
export function buildCoreDraft(
  profile: ProfessionalProfile,
): ProfessionalCoreUpdateRequest {
  return {
    name: profile.name ?? '',
    contact: {
      email: profile.contact?.email ?? '',
      phone: profile.contact?.phone ?? '',
      website: profile.contact?.website ?? '',
      linkedin: profile.contact?.linkedin ?? '',
      github: profile.contact?.github ?? '',
    },
    location: { ...(profile.location ?? {}) },
    metadata: {
      ...(profile.metadata ?? {}),
      profilePicturePath: profile.metadata?.profilePicturePath ?? '',
      defaultLanguage: profile.metadata?.defaultLanguage ?? 'en',
      resumeMaxPages: profile.metadata?.resumeMaxPages ?? null,
      websiteMaxProjects: getWebsiteMaxProjects(profile),
    },
    i18n_strings: {
      tagline: { ...(profile.i18n_strings?.tagline ?? {}) },
      about: { ...(profile.i18n_strings?.about ?? {}) },
    },
  };
}
