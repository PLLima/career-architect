import { describe, expect, it } from 'vitest';
import type { ProfessionalProfile } from '../api/profileTypes';
import { EXPORT_PROFILE } from '../test/exportProfile';
import {
  GITHUB_DESCRIPTION_MAX,
  README_MARKER_END,
  README_MARKER_START,
  README_SECTIONS,
  buildProfileReadme,
  mergeProfileReadme,
  repositoryDescription,
} from './githubReadme';


const ALL = new Set(README_SECTIONS.map(({ key }) => key));

describe('buildProfileReadme', () => {
  it('builds every section in Markdown between the markers', () => {
    const readme = buildProfileReadme(EXPORT_PROFILE, 'en', ALL);
    expect(readme).toBe(
      [
        README_MARKER_START,
        '# Ada Lovelace',
        '',
        '**Analytical engine programmer**',
        '',
        '📍 London, UK',
        '',
        'First paragraph with **impact**.',
        '',
        'Second one.',
        '',
        '## What I focus on',
        '',
        '- **Algorithms**: Notes on the **engine**',
        '- **Compilers**',
        '',
        '## Featured projects',
        '',
        '- **[Engine (v2)](https://github.com/ada/engine)** (2025): Computes **Bernoulli** numbers. *Python*',
        '- **Notes**',
        '',
        '## Experience',
        '',
        '- **Engineer** · [Acme](https://acme.example) (2024–Present)',
        '- **Tutor**',
        '',
        '## Skills',
        '',
        '- **Languages:** Python',
        '- **Soft skills:** Leadership',
        '',
        '## Languages',
        '',
        'English (Native) · French',
        '',
        '## Contact',
        '',
        '[Website](https://ada.dev) · [LinkedIn](https://linkedin.com/in/ada)',
        '',
        README_MARKER_END,
        '',
      ].join('\n'),
    );
  });

  it('localizes headings and leaves out empty or unselected sections', () => {
    const profile = {
      ...EXPORT_PROFILE,
      name: '',
      contact: { email: '', website: '', linkedin: '', github: '' },
      skills: [],
      languages: [],
    } as ProfessionalProfile;
    const readme = buildProfileReadme(profile, 'fr', new Set(['about', 'skills', 'languages', 'contact', 'projects']));
    expect(readme).toContain('# Hello');
    expect(readme).toContain('**Programmeuse**');
    expect(readme).toContain('📍 Londres, R.-U.');
    expect(readme).toContain('## Projets phares');
    expect(readme).not.toContain('## Compétences');
    expect(readme).not.toContain('## Langues');
    expect(readme).not.toContain('## Contact');
    expect(readme).not.toContain('Expérience');

    const bare = buildProfileReadme(
      { ...profile, i18n_strings: { tagline: {}, about: {} }, location: {} } as ProfessionalProfile,
      'pt-br',
      new Set(['about']),
    );
    expect(bare).toBe(`${README_MARKER_START}\n# Hello\n\n${README_MARKER_END}\n`);
  });

  it('uses Portuguese headings and escapes parentheses in links', () => {
    const profile = {
      ...EXPORT_PROFILE,
      contact: { ...EXPORT_PROFILE.contact, website: 'https://ada.dev/a(b)' },
    } as ProfessionalProfile;
    const readme = buildProfileReadme(profile, 'pt-br', new Set(['contact', 'skills']));
    expect(readme).toContain('## Contato');
    expect(readme).toContain('[Site](https://ada.dev/a%28b%29)');
    expect(readme).toContain('- **Competências comportamentais:** Leadership');
  });
});

describe('mergeProfileReadme', () => {
  const block = buildProfileReadme(EXPORT_PROFILE, 'en', new Set(['about']));

  it('creates, replaces everything, or replaces only the marked block', () => {
    expect(mergeProfileReadme('  ', block)).toEqual({ content: block, mode: 'create' });
    expect(mergeProfileReadme('# Mine', block)).toEqual({ content: block, mode: 'replace-all' });
    expect(mergeProfileReadme(`${README_MARKER_END}\n${README_MARKER_START}`, block).mode).toBe(
      'replace-all',
    );

    const current = `Intro\n${README_MARKER_START}\nold\n${README_MARKER_END}\nOutro\n`;
    expect(mergeProfileReadme(current, block)).toEqual({
      content: `Intro\n${block}Outro\n`,
      mode: 'replace-block',
    });
  });
});

describe('repositoryDescription', () => {
  it('is plain, single-line and within GitHub’s limit', () => {
    expect(repositoryDescription('Computes *Bernoulli*\nnumbers.')).toBe('Computes Bernoulli numbers.');
    const long = repositoryDescription('word '.repeat(100));
    expect(long.length).toBeLessThanOrEqual(GITHUB_DESCRIPTION_MAX);
    expect(long.endsWith('…')).toBe(true);
  });
});
