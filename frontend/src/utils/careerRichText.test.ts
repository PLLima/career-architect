import { describe, expect, it } from 'vitest';
import {
  autoFormatRunsAtCaret,
  careerRichTextToHtml,
  clearRunFormatInRange,
  domToCareerRichText,
  domToRichRuns,
  formatEnumLabel,
  getSelectionFormat,
  getSkillBadgeClasses,
  isSoftSkillCategory,
  normalizeTemplateKey,
  parseCareerRichText,
  serializeRichRuns,
  toRichRuns,
  toggleRunFormat,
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
    expect(normalizeTemplateKey('networking_resume_2026')).toBe(
      'networking_resume',
    );
    expect(normalizeTemplateKey('online_ats')).toBe('targeted_resume');
    expect(normalizeTemplateKey('targeted_resume_2026')).toBe(
      'targeted_resume',
    );
    expect(normalizeTemplateKey('general')).toBe('targeted_resume');
    expect(normalizeTemplateKey('cover_letter_signature_2026')).toBe(
      'cover_letter',
    );
    expect(normalizeTemplateKey('custom_tpl')).toBe('custom_tpl');
    expect(normalizeTemplateKey(undefined)).toBe('');
  });

  it('toggles, switches, and auto-formats flat mutually-exclusive runs without bold+italic nesting', () => {
    const runs = toRichRuns('Engineered *Python* and **C++** systems');
    expect(getSelectionFormat(runs, 11, 17)).toBe('bold');
    expect(getSelectionFormat(runs, 22, 25)).toBe('italic');
    expect(getSelectionFormat(runs, 0, 10)).toBe('none');

    // Undo bold -> plain
    const unbolded = toggleRunFormat(runs, 11, 17, 'bold');
    expect(serializeRichRuns(unbolded)).toBe(
      'Engineered Python and **C++** systems',
    );

    // Switch bold -> italic directly (never bold+italic)
    const switchedToItalic = toggleRunFormat(runs, 11, 17, 'italic');
    expect(serializeRichRuns(switchedToItalic)).toBe(
      'Engineered **Python** and **C++** systems',
    );

    // Switch italic -> bold directly
    const switchedToBold = toggleRunFormat(runs, 22, 25, 'bold');
    expect(serializeRichRuns(switchedToBold)).toBe(
      'Engineered *Python* and *C++* systems',
    );

    // Clear range back to plain
    const cleared = clearRunFormatInRange(runs, 14, 17);
    expect(serializeRichRuns(cleared)).toBe(
      'Engineered *Pyt*hon and **C++** systems',
    );

    // Nested <strong><em> in DOM flattens cleanly to single style (never bold+italic)
    const el = document.createElement('div');
    el.innerHTML = '<strong>outer <em>inner</em> tail</strong>';
    const flat = domToRichRuns(el);
    expect(serializeRichRuns(flat)).toBe('*outer ***inner*** tail*');

    // Auto-format *bold* and **italic** at caret
    const autoBold = autoFormatRunsAtCaret(
      [{ text: 'hi *dada*', style: 'plain' }],
      9,
    );
    expect(autoBold.changed).toBe(true);
    expect(autoBold.caret).toBe(7);
    expect(serializeRichRuns(autoBold.runs)).toBe('hi *dada*');

    const autoItalic = autoFormatRunsAtCaret(
      [{ text: 'hi **dada**', style: 'plain' }],
      11,
    );
    expect(autoItalic.changed).toBe(true);
    expect(autoItalic.caret).toBe(7);
    expect(serializeRichRuns(autoItalic.runs)).toBe('hi **dada**');
  });

  it('formats the selected text after an emoji, not the letters next to it', () => {
    // As the browser measures them: "🛠️ " is four units long.
    const text = '🛠️ Shipped it';
    const start = text.indexOf('Shipped');
    const bold = toggleRunFormat(toRichRuns(text), start, start + 'Shipped'.length, 'bold');
    expect(serializeRichRuns(bold)).toBe('🛠️ *Shipped* it');
    expect(getSelectionFormat(bold, start, start + 'Shipped'.length)).toBe('bold');

    const typed = '🚀 *🎉 won*';
    const formatted = autoFormatRunsAtCaret([{ text: typed, style: 'plain' }], typed.length);
    expect(serializeRichRuns(formatted.runs)).toBe(typed);
    expect(formatted.caret).toBe('🚀 🎉 won'.length);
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
