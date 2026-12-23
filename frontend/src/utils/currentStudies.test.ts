import { describe, expect, it } from 'vitest';
import { PROFILE_LOCALES, type ProfessionalProfile } from '../api/profileTypes';
import { EXPORT_PROFILE } from '../test/exportProfile';
import { currentRole, shortInstitution } from './currentStudies';

const withProfile = (overrides: object) =>
  ({ ...EXPORT_PROFILE, ...overrides }) as unknown as ProfessionalProfile;

describe('Current studies', () => {
  it('says in every language that a double degree is in progress', () => {
    const degree = (name: string, startDate: string) => ({
      ...EXPORT_PROFILE.education[0],
      metadata: { ongoing: true, type: 'degree' },
      timeline: { startDate, endDate: null },
      degree: { en: name },
    });
    const studying = (fr: string) =>
      withProfile({
        i18n_strings: { tagline: {}, about: { en: 'A double degree student.', fr } },
        education: [degree('Algebra', '2022-09'), degree('Looms', '2025-09')],
      });
    const roles = (fr: string) =>
      PROFILE_LOCALES.map((locale) => currentRole(studying(fr), locale).role);
    expect(roles('*Étudiante* en génie.')[1]).toBe('Double diplôme en cours\u00a0: Algebra & Looms');
    expect(roles('Étudiante en *génie*, tutrice d’étudiants.')).toEqual([
      'Algebra & Looms Double Degree Student',
      'Étudiante en double diplôme\u00a0: Algebra & Looms',
      'Estudante de duplo diploma: Algebra & Looms',
    ]);
  });

  it('shortens schools to their acronym', () => {
    expect(shortInstitution('University of London (UoL)')).toBe('UoL');
    expect(shortInstitution('Night School (evenings)')).toBe('Night School (evenings)');
    const studying = withProfile({
      education: [
        {
          ...EXPORT_PROFILE.education[0],
          metadata: { ongoing: true, type: 'degree' },
          institution: { en: 'University of London (UoL)' },
        },
      ],
    });
    expect(currentRole(studying, 'en')).toEqual({
      role: 'BSc Mathematics Student',
      places: ['UoL'],
    });
  });
});
