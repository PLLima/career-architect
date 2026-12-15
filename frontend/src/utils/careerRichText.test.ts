import { describe, expect, it } from 'vitest';
import {
  careerRichTextToHtml,
  domToCareerRichText,
  formatEnumLabel,
  getSkillBadgeClasses,
  isSoftSkillCategory,
  normalizeTemplateKey,
  parseCareerRichText,
} from './careerRichText';

describe('careerRichText utilities', () => {
  it('parses *bold* and **italic** notation without confusion', () => {
    expect(parseCareerRichText('')).toEqual([]);
    expect(
      parseCareerRichText('Built *Next.js* and **low-latency** systems.'),
    ).toEqual([
      { text: 'Built ' },
      { text: 'Next.js', bold: true },
      { text: ' and ' },
      { text: 'low-latency', italic: true },
      { text: ' systems.' },
    ]);
  });

  it('converts stored notation to escaped HTML and serializes DOM back', () => {
    expect(careerRichTextToHtml('')).toBe('');
    const html = careerRichTextToHtml('A & *B < C*\n**D > E**');
    expect(html).toBe('A &amp; <strong>B &lt; C</strong><br><em>D &gt; E</em>');

    const div = document.createElement('div');
    div.innerHTML = html;
    expect(domToCareerRichText(div)).toBe('A & *B < C*\n**D > E**');
  });

  it('handles b, i, div, p, empty wrappers, and non-breaking spaces during DOM serialization', () => {
    const div = document.createElement('div');
    div.innerHTML =
      '<div><b>Bold&nbsp;Text</b> and <i>Italic</i></div><p><strong>   </strong><em> </em><span>Plain</span></p>';
    const comment = document.createComment('ignored');
    div.appendChild(comment);
    expect(domToCareerRichText(div)).toBe('*Bold Text* and **Italic**\n    Plain');
  });

  it('formats internal enum keys into human-readable labels', () => {
    expect(formatEnumLabel('')).toBe('');
    expect(formatEnumLabel(null)).toBe('');
    expect(formatEnumLabel('language_course')).toBe('Language Course');
    expect(formatEnumLabel('degree')).toBe('Degree');
    expect(formatEnumLabel('hard_skill')).toBe('Hard Skill');
    expect(formatEnumLabel('soft_skill')).toBe('Soft Skill');
    expect(formatEnumLabel('master_cv')).toBe('Master CV');
    expect(formatEnumLabel('generalist_online_resume')).toBe(
      'Generalist Online Resume',
    );
    expect(formatEnumLabel('targeted_resume')).toBe('Targeted ATS Resume');
    expect(formatEnumLabel('networking_resume')).toBe('Networking Handout');
    expect(formatEnumLabel('cover_letter')).toBe('Cover Letter');
    expect(formatEnumLabel('custom_entry-type')).toBe('Custom Entry Type');
    expect(formatEnumLabel('workshop')).toBe('Workshop');
  });

  it('normalizes template keys across legacy and modern variants', () => {
    expect(normalizeTemplateKey('master_cv_v2')).toBe('master_cv');
    expect(normalizeTemplateKey('generalist_online_resume_en')).toBe(
      'generalist_online_resume',
    );
    expect(normalizeTemplateKey('in_person')).toBe('networking_resume');
    expect(normalizeTemplateKey('networking_resume')).toBe('networking_resume');
    expect(normalizeTemplateKey('online_ats')).toBe('targeted_resume');
    expect(normalizeTemplateKey('general')).toBe('targeted_resume');
    expect(normalizeTemplateKey('cover_letter')).toBe('cover_letter');
    expect(normalizeTemplateKey('custom_tpl')).toBe('custom_tpl');
    expect(normalizeTemplateKey(undefined)).toBe('');
  });

  it('distinguishes soft skills from hard skills and returns distinct pill styles', () => {
    expect(isSoftSkillCategory('soft_skill')).toBe(true);
    expect(isSoftSkillCategory('Soft Skill')).toBe(true);
    expect(isSoftSkillCategory('hard_skill')).toBe(false);
    expect(isSoftSkillCategory(undefined)).toBe(false);

    expect(getSkillBadgeClasses(false)).toContain('bg-accent/10');
    expect(getSkillBadgeClasses(true)).toContain('bg-surface-elevated');
  });
});
