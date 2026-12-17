import { describe, expect, it } from 'vitest';
import type { ProfessionalProfile, ProjectItem } from '../api/profileTypes';
import {
  DEFAULT_WEBSITE_MAX_PROJECTS,
  findWebsiteSlotConflict,
  getShownWebsiteProjects,
  getWebsiteMaxProjects,
  isShownOnWebsite,
  withoutWebsite,
} from './websiteSlots';

const project = (id: string, shown = true): ProjectItem => ({
  _id: id,
  url: '',
  timeline: { startDate: '2025-01', endDate: null },
  metadata: { showOnWebsite: shown, priorityScore: 1 },
  name: { en: id },
  briefDescription: {},
  detailedDescription: {},
  techStackRefs: [],
});

const profileWith = (projects: ProjectItem[], websiteMaxProjects?: unknown) =>
  ({
    metadata: { profilePicturePath: '', defaultLanguage: 'en', websiteMaxProjects },
    projects,
  }) as unknown as ProfessionalProfile;

describe('websiteSlots', () => {
  it('resolves the cap and the website flag', () => {
    expect(getWebsiteMaxProjects(null)).toBe(DEFAULT_WEBSITE_MAX_PROJECTS);
    expect(getWebsiteMaxProjects(profileWith([], 2.5))).toBe(6);
    expect(getWebsiteMaxProjects(profileWith([], '3'))).toBe(6);
    expect(getWebsiteMaxProjects(profileWith([], 0))).toBe(1);
    expect(getWebsiteMaxProjects(profileWith([], 80))).toBe(50);
    expect(getWebsiteMaxProjects(profileWith([], 3))).toBe(3);

    expect(isShownOnWebsite(null)).toBe(false);
    expect(isShownOnWebsite({ metadata: null })).toBe(false);
    expect(isShownOnWebsite({ metadata: { showOnWebsite: 'yes' } })).toBe(false);
    expect(isShownOnWebsite(project('a'))).toBe(true);
    expect(getShownWebsiteProjects(profileWith([project('a'), project('b', false)]))).toEqual([
      project('a'),
    ]);
    expect(getShownWebsiteProjects(undefined)).toEqual([]);
  });

  it('finds the projects to hide only when a save adds one beyond the cap', () => {
    const full = profileWith([project('a'), project('b'), project('c', false)], 2);
    const shownPayload = { metadata: { showOnWebsite: true } };

    expect(findWebsiteSlotConflict(null, shownPayload)).toBeNull();
    expect(findWebsiteSlotConflict(full, { metadata: { showOnWebsite: false } })).toBeNull();
    // Editing a project that is already shown never conflicts.
    expect(findWebsiteSlotConflict(full, shownPayload, 'a')).toBeNull();
    expect(findWebsiteSlotConflict(profileWith([project('a')], 2), shownPayload)).toBeNull();

    expect(findWebsiteSlotConflict(full, shownPayload)).toEqual({
      limit: 2,
      shown: [project('a'), project('b')],
      required: 1,
    });
    expect(findWebsiteSlotConflict(full, shownPayload, 'c')?.required).toBe(1);
    expect(findWebsiteSlotConflict(profileWith(full.projects, 1), shownPayload)?.required).toBe(2);
  });

  it('turns the website flag off', () => {
    expect(withoutWebsite({ name: 'x', metadata: { showOnWebsite: true, priorityScore: 3 } })).toEqual({
      name: 'x',
      metadata: { showOnWebsite: false, priorityScore: 3 },
    });
    expect(withoutWebsite({ metadata: 'broken' })).toEqual({ metadata: { showOnWebsite: false } });
  });
});
