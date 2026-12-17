/**
 * Cap on how many projects the portfolio website shows (mirrors the backend's
 * `src/db/website_slots.py`). Saving a project that would be shown beyond the
 * cap must first hide other shown projects, or keep the new one off the site.
 */
import type { ProfessionalProfile, ProjectItem } from '../api/profileTypes';

export const DEFAULT_WEBSITE_MAX_PROJECTS = 6;
export const WEBSITE_MAX_PROJECTS_LIMIT = 50;

export interface WebsiteSlotConflict {
  limit: number;
  /** Shown projects, other than the one being saved, that could be hidden. */
  shown: ProjectItem[];
  /** How many of them must be hidden. */
  required: number;
}

/** The profile's cap, or the default when it is missing or invalid. */
export function getWebsiteMaxProjects(profile: ProfessionalProfile | null | undefined): number {
  const raw = profile?.metadata?.websiteMaxProjects;
  if (typeof raw !== 'number' || !Number.isInteger(raw)) {
    return DEFAULT_WEBSITE_MAX_PROJECTS;
  }
  return Math.min(Math.max(raw, 1), WEBSITE_MAX_PROJECTS_LIMIT);
}

/** Whether an entry is flagged for the website (a missing flag means hidden). */
export function isShownOnWebsite(item: unknown): boolean {
  if (!item || typeof item !== 'object') {
    return false;
  }
  const metadata = (item as { metadata?: unknown }).metadata;
  return (
    Boolean(metadata) &&
    typeof metadata === 'object' &&
    (metadata as { showOnWebsite?: unknown }).showOnWebsite === true
  );
}

/** Projects currently shown on the website. */
export function getShownWebsiteProjects(
  profile: ProfessionalProfile | null | undefined,
): ProjectItem[] {
  return (profile?.projects ?? []).filter(isShownOnWebsite);
}

/**
 * The conflict to resolve before saving `payload` as a project (`itemId` when
 * editing), or `null` when the save does not add a shown project beyond the cap.
 */
export function findWebsiteSlotConflict(
  profile: ProfessionalProfile | null | undefined,
  payload: Record<string, unknown>,
  itemId?: string | null,
): WebsiteSlotConflict | null {
  if (!profile || !isShownOnWebsite(payload)) {
    return null;
  }
  const current = itemId ? profile.projects.find((project) => project._id === itemId) : undefined;
  if (isShownOnWebsite(current)) {
    return null;
  }
  const shown = profile.projects.filter(
    (project) => project._id !== itemId && isShownOnWebsite(project),
  );
  const limit = getWebsiteMaxProjects(profile);
  const required = shown.length + 1 - limit;
  return required > 0 ? { limit, shown, required } : null;
}

/** The payload with its "Show on website" flag turned off. */
export function withoutWebsite(payload: Record<string, unknown>): Record<string, unknown> {
  const metadata =
    payload.metadata && typeof payload.metadata === 'object' ? payload.metadata : {};
  return { ...payload, metadata: { ...metadata, showOnWebsite: false } };
}
