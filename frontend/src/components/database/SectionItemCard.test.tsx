import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ProfileSectionName, SkillItem } from '../../api/profileTypes';
import type { RecordFacts, SkillUse } from './entryGaps';
import { SectionItemCard } from './SectionItemCard';
import { INTEREST_WEBSITE_NOTE, createEmptySectionItem } from './sectionMeta';

const EVERY_LANGUAGE: RecordFacts = { languages: ['en', 'fr', 'pt-br'], usesOfSkill: new Map() };

function renderCard(
  section: ProfileSectionName,
  item: Record<string, unknown>,
  {
    isExpanded = false,
    record = EVERY_LANGUAGE,
    skills = [],
  }: { isExpanded?: boolean; record?: RecordFacts; skills?: SkillItem[] } = {},
) {
  render(
    <SectionItemCard
      section={section}
      item={{ ...createEmptySectionItem(section), ...item }}
      locale="fr"
      record={record}
      skillById={new Map(skills.map((skill) => [skill._id, skill]))}
      isExpanded={isExpanded}
      onToggle={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
    />,
  );
  return within(screen.getByRole('article'));
}

const settingOf = (label: string) => screen.getByText(label).nextElementSibling?.textContent;

const skill = (_id: string, category = 'hard_skill'): SkillItem => ({
  _id,
  category,
  subCategory: '',
  name: { en: _id },
  metadata: { displayOrder: 0 },
});

describe('SectionItemCard', () => {
  it.each([
    [true, 'Visible'],
    [false, 'Hidden'],
  ])('says in the website field of an interest that it changes nothing (%s)', (shown, answer) => {
    renderCard(
      'interests',
      { metadata: { showOnWebsite: shown, displayOrder: 2 } },
      { isExpanded: true },
    );
    expect(settingOf('Website Visibility')).toBe(`${answer}. ${INTEREST_WEBSITE_NOTE}`);
    expect(settingOf('Display Order')).toBe('#2');
    // The website does not show it, so nothing on the card claims that it does.
    expect(screen.queryByText(/^(Shown on|Hidden from) website$/)).not.toBeInTheDocument();
  });

  it.each<ProfileSectionName>([
    'experiences',
    'education',
    'projects',
    'volunteering',
    'achievements',
  ])('shows the website field of %s without a note', (section) => {
    renderCard(section, { metadata: { showOnWebsite: true } }, { isExpanded: true });
    expect(screen.getByText('Shown on website')).toBeInTheDocument();
    expect(settingOf('Website Visibility')).toBe('Visible');
    expect(screen.queryByText(/not shown on the website/)).not.toBeInTheDocument();
  });

  it('shows the start of an entry, and all of it on request', () => {
    const item = {
      title: { en: 'Intern', fr: 'Stagiaire' },
      company: { en: 'Acme' },
      companyUrl: 'www.acme.example/',
      briefDescription: { en: 'Built *APIs*.' },
      detailedDescription: { en: ['One.', 'Two.'] },
      techStackRefs: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'gone'],
    };
    const skills = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => skill(id));
    const card = renderCard('experiences', item, { skills: [...skills, skill('g', 'soft_skill')] });
    // Each text says which language it is in, also when that is not the one asked for.
    expect(card.getByRole('heading', { name: 'Stagiaire' })).toHaveAttribute('lang', 'fr');
    expect(card.getByText('Acme')).toHaveAttribute('lang', 'en');
    expect(card.getByText('APIs').closest('p')).toHaveAttribute('lang', 'en');
    const link = card.getByRole('link', { name: 'acme.example' });
    expect(link).toHaveAttribute('href', 'https://www.acme.example/');
    expect(link).toHaveAccessibleDescription('Stagiaire');
    expect(card.getByText(/^\+2 more/)).toBeInTheDocument();
    expect(card.queryByText('Two.')).not.toBeInTheDocument();
    expect(card.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument();
  });

  it('names every text, skill and setting in the details', () => {
    const item = {
      title: { en: 'Intern' },
      detailedDescription: { en: ['One.', 'Two.'] },
      techStackRefs: ['a', 'g', 'gone'],
    };
    const card = renderCard('experiences', item, {
      isExpanded: true,
      skills: [skill('a'), skill('g', 'soft_skill')],
    });
    expect(card.getAllByRole('heading').map(({ textContent }) => textContent)).toEqual([
      'Intern',
      'Still to complete',
      'Detailed bullets',
      'Linked skills',
      'Website settings',
    ]);
    expect(card.getByText(/^Text missing in French and Portuguese \(Brazil\)\. /)).toHaveTextContent(
      'French: Detailed bullets. Portuguese (Brazil): Detailed bullets.',
    );
    expect(card.getByText('g').querySelector('svg')).toBeInTheDocument();
    expect(card.getByText('a').querySelector('svg')).not.toBeInTheDocument();
    expect(card.getByText('gone')).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Details' })).toHaveAttribute('aria-expanded', 'true');
    expect(card.getByRole('button', { name: 'Delete' })).toHaveAccessibleDescription('Intern');
  });

  it('lists what uses a skill', () => {
    const uses = [
      {
        section: 'experiences' as const,
        item: { _id: 'e', title: { en: 'Intern' }, company: { en: 'Acme' } },
      },
      { section: 'projects' as const, item: { _id: 'p', name: { fr: 'Moteur' } } },
    ] as unknown as SkillUse[];
    const card = renderCard(
      'skills',
      { _id: 's', name: { en: 'Python' } },
      { isExpanded: true, record: { languages: [], usesOfSkill: new Map([['s', uses]]) } },
    );
    expect(card.getByText('Used in 2 entries')).toBeInTheDocument();
    expect(card.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([
      'Intern, Acme',
      'Moteur',
    ]);
    expect(card.queryByText('Still to complete')).not.toBeInTheDocument();
  });
});
