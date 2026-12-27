import { describe, expect, it } from 'vitest';
import {
  ALL_BASELINE_LANGUAGES,
  type StudioFormState,
  getMissingRequiredFields,
  isContextOptional,
  isNetworkingMode,
} from './formValidation';

function makeForm(patch: Partial<StudioFormState> = {}): StudioFormState {
  return {
    workflowMode: 'application',
    includeResume: true,
    includeCoverLetter: false,
    networkingHandout: false,
    baselineStrategy: 'generalist_online_resume',
    baselineLanguages: [...ALL_BASELINE_LANGUAGES],
    role: '',
    company: '',
    country: '',
    eventName: '',
    jobDescription: '',
    ...patch,
  };
}

describe('formValidation', () => {
  it('requires only Company and Event Country in Networking Handout mode', () => {
    const networkingEmpty = makeForm({
      networkingHandout: true,
      includeCoverLetter: true,
    });
    expect(isNetworkingMode(networkingEmpty)).toBe(true);
    expect(isContextOptional(networkingEmpty)).toBe(true);
    expect(getMissingRequiredFields(networkingEmpty)).toEqual([
      'Company',
      'Event Country',
    ]);

    const networkingReady = makeForm({
      networkingHandout: true,
      company: 'Thales',
      country: 'France',
    });
    expect(getMissingRequiredFields(networkingReady)).toEqual([]);
  });

  it('validates baseline and standard application fields', () => {
    expect(
      getMissingRequiredFields(
        makeForm({ workflowMode: 'baseline', baselineLanguages: [] }),
      ),
    ).toEqual(['Target Languages']);
    expect(
      getMissingRequiredFields(
        makeForm({ workflowMode: 'baseline', baselineLanguages: ['en'] }),
      ),
    ).toEqual([]);
    expect(getMissingRequiredFields(makeForm())).toEqual([
      'Job Title',
      'Company',
      'Country',
      'Job Description & Context',
    ]);
  });
});
