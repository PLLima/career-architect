import type { LocalizedString } from '../../api/profileTypes';

interface ProficiencyOption {
  code: string;
  labels: LocalizedString;
}

export interface LanguageFrameworkSpec {
  id: string;
  label: string;
  /** Its name in the other languages, where it has one. */
  labels?: LocalizedString;
  levels: ProficiencyOption[];
}

export const NATIVE_LEVEL_LABELS: LocalizedString = {
  en: 'Native',
  fr: 'Natif',
  'pt-br': 'Nativo',
};

export const LANGUAGE_FRAMEWORKS: LanguageFrameworkSpec[] = [
  {
    id: 'CEFR',
    label: 'CEFR (Common European Framework)',
    labels: { fr: 'CEFR (Cadre européen commun)', 'pt-br': 'CEFR (Quadro Europeu Comum)' },
    levels: [
      { code: 'C2', labels: { en: 'Proficient – C2', fr: 'Maîtrise – C2', 'pt-br': 'Proficiente – C2' } },
      { code: 'C1', labels: { en: 'Fluent – C1', fr: 'Courant – C1', 'pt-br': 'Fluente – C1' } },
      { code: 'B2', labels: { en: 'Upper Intermediate – B2', fr: 'Intermédiaire avancé – B2', 'pt-br': 'Intermediário Avançado – B2' } },
      { code: 'B1', labels: { en: 'Intermediate – B1', fr: 'Intermédiaire – B1', 'pt-br': 'Intermediário – B1' } },
      { code: 'A2', labels: { en: 'Elementary – A2', fr: 'Élémentaire – A2', 'pt-br': 'Básico – A2' } },
      { code: 'A1', labels: { en: 'Beginner – A1', fr: 'Débutant – A1', 'pt-br': 'Iniciante – A1' } },
    ],
  },
  {
    id: 'ILR',
    label: 'ILR (Interagency Language Roundtable)',
    levels: [
      { code: 'ILR 5', labels: { en: 'Functionally Native – ILR 5', fr: 'Bilingue natif – ILR 5', 'pt-br': 'Nativo Funcional – ILR 5' } },
      { code: 'ILR 4', labels: { en: 'Full Professional – ILR 4', fr: 'Professionnel complet – ILR 4', 'pt-br': 'Profissional Completo – ILR 4' } },
      { code: 'ILR 3', labels: { en: 'Professional Working – ILR 3', fr: 'Professionnel courant – ILR 3', 'pt-br': 'Profissional – ILR 3' } },
      { code: 'ILR 2', labels: { en: 'Limited Working – ILR 2', fr: 'Professionnel limité – ILR 2', 'pt-br': 'Profissional Limitado – ILR 2' } },
      { code: 'ILR 1', labels: { en: 'Elementary – ILR 1', fr: 'Élémentaire – ILR 1', 'pt-br': 'Elementar – ILR 1' } },
    ],
  },
  {
    id: 'ACTFL',
    label: 'ACTFL Proficiency Guidelines',
    levels: [
      { code: 'Distinguished', labels: { en: 'Distinguished', fr: 'Distingué', 'pt-br': 'Distinto' } },
      { code: 'Superior', labels: { en: 'Superior', fr: 'Supérieur', 'pt-br': 'Superior' } },
      { code: 'Advanced', labels: { en: 'Advanced', fr: 'Avancé', 'pt-br': 'Avançado' } },
      { code: 'Intermediate', labels: { en: 'Intermediate', fr: 'Intermédiaire', 'pt-br': 'Intermediário' } },
      { code: 'Novice', labels: { en: 'Novice', fr: 'Débutant', 'pt-br': 'Iniciante' } },
    ],
  },
  {
    id: 'JLPT',
    label: 'JLPT (Japanese)',
    labels: { fr: 'JLPT (japonais)', 'pt-br': 'JLPT (japonês)' },
    levels: [
      { code: 'N1', labels: { en: 'Advanced – JLPT N1', fr: 'Avancé – JLPT N1', 'pt-br': 'Avançado – JLPT N1' } },
      { code: 'N2', labels: { en: 'Upper Intermediate – JLPT N2', fr: 'Intermédiaire avancé – JLPT N2', 'pt-br': 'Intermediário Avançado – JLPT N2' } },
      { code: 'N3', labels: { en: 'Intermediate – JLPT N3', fr: 'Intermédiaire – JLPT N3', 'pt-br': 'Intermediário – JLPT N3' } },
      { code: 'N4', labels: { en: 'Basic – JLPT N4', fr: 'Élémentaire – JLPT N4', 'pt-br': 'Básico – JLPT N4' } },
      { code: 'N5', labels: { en: 'Beginner – JLPT N5', fr: 'Débutant – JLPT N5', 'pt-br': 'Iniciante – JLPT N5' } },
    ],
  },
  {
    id: 'HSK',
    label: 'HSK (Chinese)',
    labels: { fr: 'HSK (chinois)', 'pt-br': 'HSK (chinês)' },
    levels: [
      { code: 'HSK 6', labels: { en: 'Proficient – HSK 6', fr: 'Maîtrise – HSK 6', 'pt-br': 'Proficiente – HSK 6' } },
      { code: 'HSK 5', labels: { en: 'Fluent – HSK 5', fr: 'Courant – HSK 5', 'pt-br': 'Fluente – HSK 5' } },
      { code: 'HSK 4', labels: { en: 'Upper Intermediate – HSK 4', fr: 'Intermédiaire avancé – HSK 4', 'pt-br': 'Intermediário Avançado – HSK 4' } },
      { code: 'HSK 3', labels: { en: 'Intermediate – HSK 3', fr: 'Intermédiaire – HSK 3', 'pt-br': 'Intermediário – HSK 3' } },
      { code: 'HSK 2', labels: { en: 'Elementary – HSK 2', fr: 'Élémentaire – HSK 2', 'pt-br': 'Básico – HSK 2' } },
      { code: 'HSK 1', labels: { en: 'Beginner – HSK 1', fr: 'Débutant – HSK 1', 'pt-br': 'Iniciante – HSK 1' } },
    ],
  },
  {
    id: 'TOPIK',
    label: 'TOPIK (Korean)',
    labels: { fr: 'TOPIK (coréen)', 'pt-br': 'TOPIK (coreano)' },
    levels: [
      { code: 'TOPIK 6', labels: { en: 'Proficient – TOPIK 6', fr: 'Maîtrise – TOPIK 6', 'pt-br': 'Proficiente – TOPIK 6' } },
      { code: 'TOPIK 5', labels: { en: 'Fluent – TOPIK 5', fr: 'Courant – TOPIK 5', 'pt-br': 'Fluente – TOPIK 5' } },
      { code: 'TOPIK 4', labels: { en: 'Upper Intermediate – TOPIK 4', fr: 'Intermédiaire avancé – TOPIK 4', 'pt-br': 'Intermediário Avançado – TOPIK 4' } },
      { code: 'TOPIK 3', labels: { en: 'Intermediate – TOPIK 3', fr: 'Intermédiaire – TOPIK 3', 'pt-br': 'Intermediário – TOPIK 3' } },
      { code: 'TOPIK 2', labels: { en: 'Elementary – TOPIK 2', fr: 'Élémentaire – TOPIK 2', 'pt-br': 'Básico – TOPIK 2' } },
      { code: 'TOPIK 1', labels: { en: 'Beginner – TOPIK 1', fr: 'Débutant – TOPIK 1', 'pt-br': 'Iniciante – TOPIK 1' } },
    ],
  },
];

export function isNativeLanguageLevel(level: LocalizedString | undefined): boolean {
  if (!level) {
    return false;
  }
  return Object.values(level).some((val) =>
    /^(native|natif|native speaker|langue maternelle|maternelle|nativo|nativa|língua materna)$/i.test(
      val.trim(),
    ),
  );
}

export function findFrameworkSpec(
  framework: string | null | undefined,
): LanguageFrameworkSpec | undefined {
  const norm = (framework ?? '').trim().toUpperCase();
  return LANGUAGE_FRAMEWORKS.find((fw) => fw.id.toUpperCase() === norm);
}

export function matchFrameworkLevelCode(
  framework: string | null | undefined,
  level: LocalizedString | undefined,
): string {
  const spec = findFrameworkSpec(framework);
  if (!spec || !level) {
    return '';
  }
  const combined = Object.values(level).join(' ').toLowerCase();
  for (const opt of spec.levels) {
    if (combined.includes(opt.code.toLowerCase())) {
      return opt.code;
    }
  }
  return '';
}
