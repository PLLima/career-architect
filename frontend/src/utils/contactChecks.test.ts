import { describe, expect, it } from 'vitest';
import examples from '../../../tests/contact_examples.json';
import {
  type Check,
  checkEmail,
  checkGitHub,
  checkLink,
  checkLinkedIn,
  checkName,
  checkPictureLink,
  checkWebsite,
} from './contactChecks';

const CHECKS: Record<keyof typeof examples, Check> = {
  email: checkEmail,
  link: checkLink,
  picture: checkPictureLink,
  website: checkWebsite,
  linkedin: checkLinkedIn,
  github: checkGitHub,
};
const KINDS = Object.keys(CHECKS) as (keyof typeof examples)[];

describe('contact checks', () => {
  it('has a check for every kind the service checks', () => {
    expect(Object.keys(examples).sort()).toEqual([...KINDS].sort());
  });

  it.each(KINDS)('stores a valid %s as the service does', (kind) => {
    for (const [typed, stored] of examples[kind].valid) {
      if (kind === 'email' && !stored) {
        continue;
      }
      expect(CHECKS[kind](typed), typed).toEqual({ value: stored });
      expect(CHECKS[kind](stored), stored).toEqual({ value: stored });
    }
  });

  it.each(KINDS)('refuses any other %s and says what to do', (kind) => {
    for (const typed of examples[kind].invalid) {
      const { value, error } = CHECKS[kind](typed);
      expect(value, typed).toBeUndefined();
      expect(error, typed).toMatch(/^Enter .+, such as .+\.$/);
    }
  });

  it('needs a name and an email address', () => {
    expect(checkName('  ')).toEqual({ error: 'Enter your name.' });
    expect(checkName(' Ada ')).toEqual({ value: 'Ada' });
    expect(checkEmail(' ')).toEqual({ error: 'Enter your email address.' });
  });

  it('refuses long texts at once', () => {
    const started = performance.now();
    for (const kind of KINDS) {
      for (const text of ['a'.repeat(50_000), 'a.'.repeat(25_000), 'a-'.repeat(25_000)]) {
        expect(CHECKS[kind](text).error).toBeTruthy();
      }
    }
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});
