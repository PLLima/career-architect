import { describe, expect, it } from 'vitest';
import type { ProfessionalProfile } from '../../api/profileTypes';
import {
  evaluateCoreBaselineImpact,
  evaluateSectionBaselineImpact,
  mergeBaselineImpacts,
} from './baselineImpact';

const BASE_PROFILE: ProfessionalProfile = {
  _id: 'p1',
  name: 'Ada Lovelace',
  contact: {
    email: 'ada@example.com',
    phone: '+33 6 00 00 00 00',
    website: 'ada.dev',
    linkedin: 'linkedin.com/in/ada',
    github: 'github.com/ada',
  },
  location: { en: 'Paris Area, France' },
  metadata: {
    profilePicturePath: 'profile-photo-default.jpg',
    defaultLanguage: 'en',
    resumeMaxPages: 1,
  },
  i18n_strings: {
    tagline: { en: 'Systems Engineer' },
    about: { en: 'Builder.' },
  },
  focusAreas: [],
  skills: [],
  languages: [],
  experiences: [],
  education: [],
  projects: [],
  volunteering: [],
  achievements: [],
  interests: [],
};

describe('baselineImpact rules', () => {
  it('excludes website-only focusAreas, scopes volunteering/soft skills to Master CV, and flags includable sections for both', () => {
    expect(
      evaluateSectionBaselineImpact('focusAreas', { icon: 'cpu' }),
    ).toBeNull();

    expect(
      evaluateSectionBaselineImpact('volunteering', {}),
    ).toMatchObject({ affectGeneralist: false, affectMasterCv: true });

    expect(
      evaluateSectionBaselineImpact(
        'skills',
        { category: 'soft_skill' }),
    ).toMatchObject({ affectGeneralist: false, affectMasterCv: true });

    expect(
      evaluateSectionBaselineImpact(
        'skills',
        { category: 'hard_skill' }),
    ).toMatchObject({ affectGeneralist: true, affectMasterCv: true });

    for (const sec of [
      'experiences',
      'projects',
      'education',
      'languages',
      'achievements',
      'interests',
    ] as const) {
      expect(evaluateSectionBaselineImpact(sec, {})).toMatchObject({
        affectGeneralist: true,
        affectMasterCv: true,
      });
    }
  });

  it('evaluates Profile Core changes precisely (tagline/pageCap ignored, phone Master-only, bio/identity both)', () => {
    const unchanged = {
      name: BASE_PROFILE.name,
      contact: { ...BASE_PROFILE.contact },
      location: { ...BASE_PROFILE.location },
      metadata: { ...BASE_PROFILE.metadata },
      i18n_strings: {
        tagline: { en: 'New Website Tagline Only' },
        about: { ...BASE_PROFILE.i18n_strings.about },
      },
    };
    expect(evaluateCoreBaselineImpact(BASE_PROFILE, unchanged)).toBeNull();

    const phoneOnly = {
      ...unchanged,
      contact: { ...unchanged.contact, phone: '+33 6 11 11 11 11' },
    };
    expect(evaluateCoreBaselineImpact(BASE_PROFILE, phoneOnly)).toMatchObject({
      affectGeneralist: false,
      affectMasterCv: true,
    });

    const bioChanged = {
      ...unchanged,
      i18n_strings: {
        ...unchanged.i18n_strings,
        about: { en: 'Updated summary seed.' },
      },
    };
    expect(evaluateCoreBaselineImpact(BASE_PROFILE, bioChanged)).toMatchObject({
      affectGeneralist: true,
      affectMasterCv: true,
    });

    const withoutLinks: ProfessionalProfile = {
      ...BASE_PROFILE,
      contact: { email: 'ada@example.com' },
    };
    expect(
      evaluateCoreBaselineImpact(withoutLinks, {
        ...unchanged,
        contact: { email: 'ada@example.com', phone: '', website: '', linkedin: '', github: '' },
      }),
    ).toBeNull();
    expect(
      evaluateCoreBaselineImpact(BASE_PROFILE, {
        ...unchanged,
        contact: { ...unchanged.contact, website: null, linkedin: null, github: undefined },
      }),
    ).toMatchObject({ affectGeneralist: true, affectMasterCv: true });
  });
});

describe('mergeBaselineImpacts', () => {
  it('covers every baseline any change affects', () => {
    const volunteering = evaluateSectionBaselineImpact('volunteering', {});
    const project = evaluateSectionBaselineImpact('projects', {});
    expect(mergeBaselineImpacts([null])).toBeNull();
    expect(mergeBaselineImpacts([volunteering, null])).toEqual(volunteering);
    expect(mergeBaselineImpacts([volunteering, project, volunteering])).toEqual({
      affectGeneralist: true,
      affectMasterCv: true,
    });
  });
});
