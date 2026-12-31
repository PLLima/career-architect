import { describe, expect, it } from 'vitest';
import type { ProfileSectionName, ProjectItem } from '../../api/profileTypes';
import {
  availableFilters,
  browseItems,
  defaultState,
  hasActiveFilters,
  type BrowseState,
} from '../../utils/browse';
import { SECTION_BROWSE_CONFIG, type BrowseContext } from './sectionBrowse';

type Item = Record<string, unknown>;

const ctx: BrowseContext = {
  locale: 'fr',
  skillNameById: new Map([
    ['py', 'Python'],
    ['rs', 'Rust'],
  ]),
  record: {
    languages: ['en', 'fr'],
    usesOfSkill: new Map([['s-py', [{ section: 'projects', item: {} as ProjectItem }]]]),
  },
};

const ids = (items: Item[]) => items.map((item) => item._id);

function browse(
  section: ProfileSectionName,
  items: Item[],
  patch: Partial<BrowseState> = {},
) {
  return ids(browseItems(SECTION_BROWSE_CONFIG[section], items, { ...defaultState(SECTION_BROWSE_CONFIG[section]), ...patch }, ctx));
}

function filterOptions(section: ProfileSectionName, items: Item[], key: string) {
  const state = defaultState(SECTION_BROWSE_CONFIG[section]);
  return availableFilters(SECTION_BROWSE_CONFIG[section], items, state, ctx)
    .find(({ def }) => def.key === key)
    ?.options?.map((option) => option.label);
}

const experiences: Item[] = [
  {
    _id: 'old',
    title: { en: 'Tutor' },
    company: { en: 'Acme' },
    timeline: { startDate: '2021-01', endDate: '2022-06' },
    metadata: { showOnWebsite: false },
    techStackRefs: ['py'],
  },
  {
    _id: 'now',
    title: { en: 'Quant Intern', fr: 'Stagiaire Quant' },
    company: { en: 'Squarepoint' },
    timeline: { startDate: '2025-09', endDate: null },
    metadata: { showOnWebsite: true },
    techStackRefs: ['py', 'rs'],
  },
  {
    _id: 'mid',
    title: { en: 'Analyst' },
    company: { en: 'acme' },
    timeline: { startDate: '2023-01', endDate: '2024-01' },
    metadata: { showOnWebsite: true },
    techStackRefs: [],
  },
];

describe('sectionBrowse', () => {
  it('declares at least one sort for every section and starts from it', () => {
    for (const [section, config] of Object.entries(SECTION_BROWSE_CONFIG)) {
      const state = defaultState(SECTION_BROWSE_CONFIG[section as ProfileSectionName]);
      expect(state.sortBy).toBe(config.sorts[0].key);
      expect(state.filters).toEqual({});
      expect(hasActiveFilters(state)).toBe(false);
    }
    expect(hasActiveFilters({ filters: { a: '', b: 'x' }, sortBy: '', sortDir: 'asc' })).toBe(
      true,
    );
  });

  it('filters and sorts experiences, keeping the stored order for ties', () => {
    expect(browse('experiences', experiences)).toEqual(['now', 'mid', 'old']);
    expect(browse('experiences', experiences, { sortDir: 'asc' })).toEqual(['old', 'mid', 'now']);
    expect(browse('experiences', experiences, { sortBy: 'start' })).toEqual(['now', 'mid', 'old']);
    expect(browse('experiences', experiences, { sortBy: 'title', sortDir: 'asc' })).toEqual([
      'mid',
      'now',
      'old',
    ]);
    // Company sort is case-insensitive and stable: both Acme entries keep their order.
    expect(browse('experiences', experiences, { sortBy: 'company', sortDir: 'asc' })).toEqual([
      'old',
      'mid',
      'now',
    ]);
    expect(browse('experiences', experiences, { sortBy: 'skills' })).toEqual(['now', 'old', 'mid']);
    expect(browse('experiences', experiences, { sortBy: 'unknown' })).toEqual(['now', 'mid', 'old']);

    expect(browse('experiences', experiences, { filters: { status: 'ongoing' } })).toEqual(['now']);
    expect(browse('experiences', experiences, { filters: { status: 'completed' } })).toEqual([
      'mid',
      'old',
    ]);
    expect(browse('experiences', experiences, { filters: { website: 'no' } })).toEqual(['old']);
    expect(browse('experiences', experiences, { filters: { company: 'acme' } })).toEqual([
      'mid',
      'old',
    ]);
    expect(browse('experiences', experiences, { filters: { skill: 'rs' } })).toEqual(['now']);

    expect(filterOptions('experiences', experiences, 'company')).toEqual(['Acme', 'Squarepoint']);
    expect(filterOptions('experiences', experiences, 'skill')).toEqual(['Python', 'Rust']);
  });

  it('finds the entries that lack a text', () => {
    const items = experiences.map((item, index) => ({
      ...item,
      briefDescription: [{}, { en: 'Models.' }, { en: 'Models.', fr: 'Modèles.' }][index],
    }));
    expect(browse('experiences', items, { filters: { gaps: 'yes' } })).toEqual(['now', 'old']);
    expect(browse('experiences', items, { filters: { gaps: 'no' } })).toEqual(['mid']);
    expect(browse('experiences', items, { sortBy: 'gaps', sortDir: 'asc' })).toEqual([
      'old',
      'now',
      'mid',
    ]);
    expect(filterOptions('experiences', items, 'gaps')).toEqual([
      'Something is missing',
      'Nothing is missing',
    ]);
  });

  it('hides filters that cannot narrow the list unless they are in use', () => {
    const allShown = experiences.map((item) => ({ ...item, metadata: { showOnWebsite: true } }));
    const keys = (state: BrowseState) =>
      availableFilters(SECTION_BROWSE_CONFIG['experiences'], allShown, state, ctx).map(({ def }) => def.key);
    expect(keys(defaultState(SECTION_BROWSE_CONFIG['experiences']))).toEqual(['status', 'company', 'skill']);
    expect(
      keys({ ...defaultState(SECTION_BROWSE_CONFIG['experiences']), filters: { website: 'no' } }),
    ).toContain('website');
  });

  it('puts missing values last in both directions', () => {
    const items: Item[] = [
      { _id: 'blank', name: {}, timeline: {}, metadata: {} },
      { _id: 'b', name: { en: 'Beta' }, timeline: { startDate: '2024-02' }, metadata: {} },
      { _id: 'a', name: { en: 'alpha' }, timeline: { startDate: '2024-01' }, metadata: {} },
    ];
    expect(browse('projects', items, { sortBy: 'name', sortDir: 'asc' })).toEqual(['a', 'b', 'blank']);
    expect(browse('projects', items, { sortBy: 'name', sortDir: 'desc' })).toEqual(['b', 'a', 'blank']);
    expect(browse('projects', items, { sortBy: 'start', sortDir: 'asc' })).toEqual(['a', 'b', 'blank']);
  });

  it('ranks projects by priority, years and links', () => {
    const projects: Item[] = [
      {
        _id: 'p1',
        name: { en: 'Engine' },
        timeline: { startDate: '2023-03', endDate: '2023-09' },
        metadata: { priorityScore: 4, showOnWebsite: true },
        techStackRefs: ['rs'],
      },
      {
        _id: 'p2',
        name: { en: 'Bot' },
        timeline: { startDate: '2025-01', endDate: null },
        metadata: { priorityScore: 9, showOnWebsite: false },
        techStackRefs: [],
      },
    ];
    expect(browse('projects', projects)).toEqual(['p2', 'p1']);
    expect(browse('projects', projects, { filters: { year: '2023' } })).toEqual(['p1']);
    expect(filterOptions('projects', projects, 'year')).toEqual(['2025', '2023']);
    expect(browse('projects', projects, { sortBy: 'recent' })).toEqual(['p2', 'p1']);
    expect(browse('projects', [{ _id: 'x', metadata: {} }])).toEqual(['x']);
  });

  it('uses the ongoing flag, type and country for education', () => {
    const education: Item[] = [
      {
        _id: 'msc',
        institution: { en: 'Polytechnique' },
        degree: { en: 'MSc' },
        country: { en: 'France', fr: 'France' },
        timeline: { startDate: '2024-09', endDate: '2026-06' },
        metadata: { ongoing: true, type: 'degree', showOnWebsite: true },
      },
      {
        _id: 'mooc',
        institution: { en: 'Coursera' },
        degree: { en: 'ML' },
        country: { en: 'Online', fr: 'En ligne' },
        timeline: { startDate: '2022-01', endDate: '2022-03' },
        metadata: { ongoing: false, type: 'online_course', showOnWebsite: true },
      },
    ];
    expect(browse('education', education)).toEqual(['msc', 'mooc']);
    expect(browse('education', education, { filters: { status: 'ongoing' } })).toEqual(['msc']);
    expect(browse('education', education, { filters: { type: 'online_course' } })).toEqual(['mooc']);
    expect(filterOptions('education', education, 'type')).toEqual(['Diplôme', 'Online Course']);
    // Labels follow the preview language; values stay stable.
    expect(filterOptions('education', education, 'country')).toEqual(['En ligne', 'France']);
    expect(browse('education', education, { filters: { country: 'online' } })).toEqual(['mooc']);
    expect(browse('education', education, { sortBy: 'institution', sortDir: 'asc' })).toEqual([
      'mooc',
      'msc',
    ]);
    expect(browse('education', education, { sortBy: 'degree', sortDir: 'asc' })).toEqual([
      'mooc',
      'msc',
    ]);
  });

  it('groups skills by category, level and usage', () => {
    const skills: Item[] = [
      {
        _id: 's-py',
        name: { en: 'Python' },
        category: 'hard_skill',
        subCategory: 'Languages',
        proficiencyLevel: 5,
        metadata: { displayOrder: 2 },
      },
      {
        _id: 's-team',
        name: { en: 'Teamwork' },
        category: 'soft_skill',
        subCategory: 'Collaboration',
        proficiencyLevel: null,
        metadata: { displayOrder: 1 },
      },
    ];
    expect(browse('skills', skills)).toEqual(['s-team', 's-py']);
    expect(browse('skills', skills, { filters: { category: 'soft_skill' } })).toEqual(['s-team']);
    expect(browse('skills', skills, { filters: { subCategory: 'languages' } })).toEqual(['s-py']);
    expect(browse('skills', skills, { filters: { proficiency: 'none' } })).toEqual(['s-team']);
    expect(browse('skills', skills, { filters: { proficiency: '5' } })).toEqual(['s-py']);
    expect(browse('skills', skills, { filters: { usage: 'unused' } })).toEqual(['s-team']);
    expect(filterOptions('skills', skills, 'proficiency')).toEqual(['Niveau 5/5', 'Non précisé']);
    // What the entries say is named as on their cards; the words of the app are not.
    expect(filterOptions('skills', skills, 'category')).toEqual([
      'Compétence comportementale',
      'Compétence technique',
    ]);
    expect(filterOptions('skills', skills, 'usage')).toEqual(['Linked to entries', 'Not linked yet']);
    expect(browse('skills', skills, { sortBy: 'proficiency', sortDir: 'desc' })).toEqual([
      's-py',
      's-team',
    ]);
    expect(browse('skills', skills, { sortBy: 'usage', sortDir: 'desc' })).toEqual(['s-py', 's-team']);
    expect(browse('skills', skills, { sortBy: 'category', sortDir: 'asc' })).toEqual(['s-team', 's-py']);
    expect(browse('skills', skills, { sortBy: 'name', sortDir: 'desc' })).toEqual(['s-team', 's-py']);
  });

  it('orders languages from native down through each standard', () => {
    const languages: Item[] = [
      {
        _id: 'ja',
        language: { en: 'Japanese' },
        level: { en: 'Upper Intermediate – JLPT N2' },
        frameworkOrStandard: 'JLPT',
        metadata: { displayOrder: 3 },
      },
      {
        _id: 'pt',
        language: { en: 'Portuguese' },
        level: { en: 'Native' },
        frameworkOrStandard: '',
        metadata: { displayOrder: 1 },
      },
      {
        _id: 'en',
        language: { en: 'English' },
        level: { en: 'Proficient – C2' },
        frameworkOrStandard: 'cefr',
        metadata: { displayOrder: 2 },
      },
      {
        _id: 'xx',
        language: { en: 'Esperanto' },
        level: { en: 'Conversational' },
        frameworkOrStandard: '',
        metadata: { displayOrder: 4 },
      },
    ];
    expect(browse('languages', languages)).toEqual(['pt', 'en', 'ja', 'xx']);
    expect(browse('languages', languages, { sortBy: 'level', sortDir: 'desc' })).toEqual([
      'pt',
      'en',
      'ja',
      'xx',
    ]);
    expect(browse('languages', languages, { sortBy: 'level', sortDir: 'asc' })).toEqual([
      'ja',
      'en',
      'pt',
      'xx',
    ]);
    expect(filterOptions('languages', languages, 'standard')).toEqual([
      'CEFR (Common European Framework)',
      'JLPT (Japanese)',
      'Native',
      'No standard',
    ]);
    expect(browse('languages', languages, { filters: { standard: '__native__' } })).toEqual(['pt']);
    expect(browse('languages', languages, { filters: { standard: 'none' } })).toEqual(['xx']);
    expect(browse('languages', languages, { filters: { standard: 'CEFR' } })).toEqual(['en']);
  });

  it('covers focus areas, volunteering, achievements and interests', () => {
    const focus: Item[] = [
      { _id: 'f1', title: { en: 'Quant' }, metadata: { displayOrder: 2, isActive: false } },
      { _id: 'f2', title: { en: 'AI' }, metadata: { displayOrder: 1, isActive: true } },
    ];
    expect(browse('focusAreas', focus)).toEqual(['f2', 'f1']);
    expect(browse('focusAreas', focus, { filters: { active: 'no' } })).toEqual(['f1']);

    const volunteering: Item[] = [
      {
        _id: 'v1',
        roleTitle: { en: 'Mentor' },
        organization: { en: 'Code Club' },
        timeline: { startDate: '2020-01', endDate: '2020-12' },
        metadata: { showOnWebsite: true },
      },
      {
        _id: 'v2',
        roleTitle: { en: 'Coach' },
        organization: { en: 'BDE' },
        timeline: { startDate: '2024-01', endDate: null },
        metadata: { showOnWebsite: true },
      },
    ];
    expect(browse('volunteering', volunteering)).toEqual(['v2', 'v1']);
    expect(browse('volunteering', volunteering, { filters: { organization: 'code club' } })).toEqual([
      'v1',
    ]);
    expect(browse('volunteering', volunteering, { sortBy: 'roleTitle', sortDir: 'asc' })).toEqual([
      'v2',
      'v1',
    ]);

    const achievements: Item[] = [
      {
        _id: 'a1',
        event: { en: 'Hackathon' },
        eventType: { en: 'Competition' },
        issuer: { en: 'BNP' },
        dateIssued: ['2023-05', '2025-02'],
        metadata: { showOnWebsite: true },
      },
      {
        _id: 'a2',
        event: { en: 'Award' },
        eventType: { en: 'Scholarship' },
        issuer: { en: 'Ecole' },
        dateIssued: ['2024-09'],
        metadata: { showOnWebsite: false },
      },
      { _id: 'a3', event: { en: 'Undated' }, metadata: {} },
    ];
    expect(browse('achievements', achievements)).toEqual(['a1', 'a2', 'a3']);
    expect(browse('achievements', achievements, { sortDir: 'asc' })).toEqual(['a2', 'a1', 'a3']);
    expect(browse('achievements', achievements, { filters: { year: '2023' } })).toEqual(['a1']);
    expect(filterOptions('achievements', achievements, 'year')).toEqual(['2025', '2024', '2023']);
    expect(browse('achievements', achievements, { filters: { eventType: 'scholarship' } })).toEqual([
      'a2',
    ]);
    expect(browse('achievements', achievements, { sortBy: 'event', sortDir: 'asc' })).toEqual([
      'a2',
      'a1',
      'a3',
    ]);

    // Said by the entry, or read in its award; results first, the latest before the others.
    const outcomes: Item[] = [
      { _id: 'old', awardOrRole: { fr: 'Médaille' }, dateIssued: ['2018-11'] },
      { _id: 'auto', awardOrRole: { fr: 'Participant' }, dateIssued: ['2026-01'] },
      {
        _id: 'said',
        awardOrRole: { fr: 'Participant sélectionné' },
        dateIssued: ['2026-12'],
        metadata: { outcome: 'participation' },
      },
      { _id: 'new', awardOrRole: { fr: '1re place' }, dateIssued: ['2025-10'] },
    ];
    expect(filterOptions('achievements', outcomes, 'outcome')).toEqual([
      'Prix, médaille, classement ou sélection',
      'Participation seulement',
    ]);
    expect(browse('achievements', outcomes, { filters: { outcome: 'participation' } })).toEqual([
      'said',
      'auto',
    ]);
    expect(browse('achievements', outcomes, { sortBy: 'outcome', sortDir: 'desc' })).toEqual([
      'new',
      'old',
      'said',
      'auto',
    ]);

    const interests: Item[] = [
      { _id: 'i1', title: { en: 'Chess' }, metadata: { displayOrder: 0, showOnWebsite: true } },
      { _id: 'i2', title: { en: 'Alpinism' }, metadata: { displayOrder: 0, showOnWebsite: false } },
    ];
    expect(browse('interests', interests)).toEqual(['i1', 'i2']);
    expect(browse('interests', interests, { sortBy: 'title', sortDir: 'asc' })).toEqual(['i2', 'i1']);
    expect(browse('interests', interests, { filters: { website: 'yes' } })).toEqual(['i1']);
  });
});
