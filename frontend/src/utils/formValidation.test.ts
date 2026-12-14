import { describe, expect, it } from 'vitest';
import {
  ALL_BASELINE_LANGUAGES,
  type StudioFormState,
  extractUrlsFromText,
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
  it('extracts explicit http/https/www URLs from unified context text without false positives', () => {
    const raw =
      'Booth B12 (https://www.squarepoint-capital.com/careers). ' +
      'Also see www.forum-cs.fr/companies/squarepoint, http://example.org/jobs; ' +
      'Stack: Node.js, Next.js, and brochure.pdf.';
    expect(extractUrlsFromText(raw)).toEqual([
      'https://www.squarepoint-capital.com/careers',
      'https://www.forum-cs.fr/companies/squarepoint',
      'http://example.org/jobs',
    ]);
  });

  it('requires only Company and Event Location / Country in Networking Handout mode', () => {
    const networkingEmpty = makeForm({
      networkingHandout: true,
      includeCoverLetter: true,
    });
    expect(isNetworkingMode(networkingEmpty)).toBe(true);
    expect(isContextOptional(networkingEmpty)).toBe(true);
    expect(getMissingRequiredFields(networkingEmpty)).toEqual([
      'Company',
      'Event Location / Country',
    ]);

    const networkingReady = makeForm({
      networkingHandout: true,
      company: 'Thales',
      country: 'France',
    });
    expect(getMissingRequiredFields(networkingReady)).toEqual([]);
  });

  it('validates baseline, standard application fields, empty URLs, and 5-URL cap', () => {
    expect(extractUrlsFromText('   ')).toEqual([]);
    expect(
      extractUrlsFromText(
        'https://a.com https://b.com https://c.com https://d.com https://e.com https://f.com',
      ),
    ).toHaveLength(5);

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
