import { describe, expect, it } from 'vitest';
import type { SkillItem } from '../api/profileTypes';
import { choiceLabel, choiceOptions, levelLabel, skillGroupOptions } from './entryChoices';

const skill = (subCategory: string): SkillItem => ({
  _id: subCategory,
  category: 'hard_skill',
  subCategory,
  name: { en: 'Go' },
  metadata: { displayOrder: 1 },
});

describe('entryChoices', () => {
  it('names a choice in each language, and keeps what is stored', () => {
    expect(choiceLabel('educationType', 'high_school', 'fr')).toBe('Lycée');
    expect(choiceLabel('educationType', 'high_school', 'pt-br')).toBe('Ensino médio');
    expect(levelLabel(4, 'fr')).toBe('Niveau 4/5');
    const types = (['en', 'fr', 'pt-br'] as const).map((locale) =>
      choiceOptions('educationType', locale).map(({ value }) => value),
    );
    expect(types[1]).toEqual(types[0]);
    expect(types[2]).toEqual(types[0]);
  });

  it('makes a value readable that is none of the choices', () => {
    expect(choiceLabel('educationType', 'summer_school', 'fr')).toBe('Summer School');
    // A group keeps the name somebody gave it.
    expect(choiceLabel('skillGroup', 'CI/CD e-tools', 'pt-br')).toBe('CI/CD e-tools');
  });

  it('lists the usual groups first, then each added one once', () => {
    const groups = skillGroupOptions(
      [skill('Robotics'), skill('Languages'), skill('Data Tools'), skill('Robotics'), skill(' ')],
      'fr',
    );
    expect(groups.map(({ label }) => label)).toEqual([
      'Langages de programmation',
      'Frameworks et bibliothèques',
      'Outils et environnements',
      'Compétences clés',
      'Savoir-être',
      'Data Tools',
      'Robotics',
    ]);
    expect(groups[0]).toMatchObject({ value: 'Languages', lang: 'fr' });
  });
});
