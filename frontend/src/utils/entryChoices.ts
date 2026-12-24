/**
 * The fixed choices of the entries, named in the language an entry is shown in. What is
 * stored is the same in every language.
 */
import type { ProfileLocale, SkillItem } from '../api/profileTypes';
import type { SelectOption } from '../components/ui/SelectMenu';
import { formatEnumLabel } from './careerRichText';

type Names = Record<ProfileLocale, string>;

const names = (en: string, fr: string, portuguese: string): Names => ({
  en,
  fr,
  'pt-br': portuguese,
});

const CHOICES = {
  educationType: new Map([
    ['degree', names('Degree', 'Diplôme', 'Curso superior')],
    ['language_course', names('Language Course', 'Cours de langue', 'Curso de idiomas')],
    ['technical_course', names('Technical Course', 'Formation technique', 'Curso técnico')],
    ['high_school', names('High School', 'Lycée', 'Ensino médio')],
    ['middle_school', names('Middle School', 'Collège', 'Ensino fundamental')],
    ['certification', names('Certification', 'Certification', 'Certificação')],
  ]),
  outcome: new Map([
    [
      '',
      names(
        'Decided from the award or role',
        'Déduit du prix ou du rôle',
        'Definido pelo prêmio ou pela função',
      ),
    ],
    [
      'result',
      names(
        'Prize, medal, ranking or selection',
        'Prix, médaille, classement ou sélection',
        'Prêmio, medalha, classificação ou seleção',
      ),
    ],
    ['participation', names('Took part only', 'Participation seulement', 'Apenas participação')],
  ]),
  skillCategory: new Map([
    ['hard_skill', names('Hard Skill', 'Compétence technique', 'Competência técnica')],
    [
      'soft_skill',
      names('Soft Skill', 'Compétence comportementale', 'Competência comportamental'),
    ],
  ]),
  // Named like the headings of the documents. A group that somebody added has one name.
  skillGroup: new Map([
    ['Languages', names('Languages', 'Langages de programmation', 'Linguagens')],
    [
      'Frameworks & Libraries',
      names('Frameworks & Libraries', 'Frameworks et bibliothèques', 'Frameworks e bibliotecas'),
    ],
    [
      'Tools & Environments',
      names('Tools & Environments', 'Outils et environnements', 'Ferramentas e ambientes'),
    ],
    ['Core Competencies', names('Core Competencies', 'Compétences clés', 'Competências-chave')],
    ['Soft Skills', names('Soft Skills', 'Savoir-être', 'Competências comportamentais')],
  ]),
  proficiency: new Map([
    ['', names('Not set', 'Non précisé', 'Não informado')],
    ['1', names('1 (lowest)', '1 (le plus bas)', '1 (mais baixo)')],
    ['2', names('2', '2', '2')],
    ['3', names('3', '3', '3')],
    ['4', names('4', '4', '4')],
    ['5', names('5 (highest)', '5 (le plus élevé)', '5 (mais alto)')],
  ]),
  status: new Map([
    ['ongoing', names('Ongoing', 'En cours', 'Em andamento')],
    ['completed', names('Completed', 'Terminé', 'Concluído')],
  ]),
} satisfies Record<string, Map<string, Names>>;

type ChoiceKind = keyof typeof CHOICES;

/** What `value` is called; one that is no choice, as older entries have, is made readable. */
export function choiceLabel(kind: ChoiceKind, value: string, locale: ProfileLocale): string {
  const known = CHOICES[kind].get(value);
  return known?.[locale] ?? (kind === 'skillGroup' ? value : formatEnumLabel(value));
}

/** The choices to offer; one found by its name in another language, too. */
export function choiceOptions(
  kind: ChoiceKind,
  locale: ProfileLocale,
  values: Iterable<string> = CHOICES[kind].keys(),
): SelectOption[] {
  return [...values].map((value) => ({
    value,
    label: choiceLabel(kind, value, locale),
    lang: locale,
    keywords: Object.values(CHOICES[kind].get(value) ?? {}),
  }));
}

/** The groups a skill can be in: the usual ones, then those that somebody added. */
export function skillGroupOptions(
  skills: readonly SkillItem[],
  locale: ProfileLocale,
): SelectOption[] {
  const added = skills.map((skill) => skill.subCategory.trim()).filter(Boolean);
  return choiceOptions(
    'skillGroup',
    locale,
    new Set([...CHOICES.skillGroup.keys(), ...added.sort((a, b) => a.localeCompare(b))]),
  );
}

// An award or role that is only one of these words names no result.
const TOOK_PART = new Set([
  'participant',
  'participante',
  'participation',
  'participacao',
  'attendee',
  'contestant',
]);

/**
 * What an achievement counts as where a one-page resume has to choose: what somebody said, or
 * else what its award or role says. The service has the same rule (`_only_took_part`).
 */
export function outcomeOf(said: unknown, awardOrRole: string): 'result' | 'participation' {
  const words = awardOrRole
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+|&/gu);
  const tookPart = said ? said === 'participation' : TOOK_PART.has(words?.join(' ') ?? '');
  return tookPart ? 'participation' : 'result';
}

/** A skill's level, as its card shows it. */
export const levelLabel = (level: number, locale: ProfileLocale): string =>
  `${names('Level', 'Niveau', 'Nível')[locale]} ${level}/5`;
