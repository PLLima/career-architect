import { describe, expect, it } from 'vitest';
import type { ProfessionalProfile } from '../api/profileTypes';
import { EXPORT_PROFILE } from '../test/exportProfile';
import {
  GITHUB_DESCRIPTION_MAX,
  README_MARKER_END,
  README_MARKER_START,
  README_SECTIONS,
  README_STYLE,
  buildProfileReadme,
  defaultReadmeProjectIds,
  mergeProfileReadme,
  repositoryDescription,
} from './githubReadme';


const ALL = new Set(README_SECTIONS.map(({ key }) => key));

function withProfile(overrides: Record<string, unknown>): ProfessionalProfile {
  return { ...EXPORT_PROFILE, ...overrides } as ProfessionalProfile;
}

function degree(id: string, name: string, institution: string, startDate: string, brief = '') {
  return {
    _id: id,
    institutionUrl: '',
    timeline: { startDate, endDate: '2030-01' },
    metadata: { ongoing: true, showOnWebsite: true, type: 'degree' },
    degree: { en: name },
    institution: { en: institution },
    country: { en: 'UK' },
    briefDescription: { en: brief },
  };
}

describe('buildProfileReadme', () => {
  it('builds the centered introduction and every section between the markers', () => {
    expect(buildProfileReadme(EXPORT_PROFILE, 'en', ALL)).toBe(
      `${README_MARKER_START}

<div align="center">
  <h1>Hi there, I'm Ada Lovelace 👋</h1>
  <h3>Engineer · Acme</h3>
  <p>Analytical engine programmer</p>
  <p>
    <a href="https://ada.dev">
      <img src="https://img.shields.io/badge/Portfolio-Website-2563eb?style=for-the-badge" alt="Portfolio" />
    </a>
    <a href="https://linkedin.com/in/ada">
      <img src="https://img.shields.io/badge/LinkedIn-Profile-0a66c2?style=for-the-badge" alt="LinkedIn" />
    </a>
    <a href="mailto:ada@example.com">
      <img src="https://img.shields.io/badge/Email-Contact_Me-ea4335?style=for-the-badge&amp;logo=gmail&amp;logoColor=white" alt="Email" />
    </a>
  </p>
</div>

---

## 👨‍💻 About Me

- 🧠 **Core Focus:** Algorithms, Compilers.
- 🏆 **Highlights:** **1st place**, Paris Hackathon; Scholar.
- 🌍 Based in London, UK. Languages: English (Native), French.
- 📫 Reach me at [**ada@example.com**](mailto:ada@example.com)

---

## 🛠️ Technical Arsenal

### Languages
![Python](https://img.shields.io/badge/Python-3776AB?style=flat-square&logo=python&logoColor=white)

---

## 🚀 Featured Projects

| Project | Description | Tech Stack |
| :--- | :--- | :--- |
| [**Engine**](https://github.com/ada/engine) | Computes **Bernoulli** numbers. | \`Python\` |
| **Notes** |  |  |

---

## 💼 Experience

- **Engineer** · [Acme](https://acme.example) (2024–Present)
- **Tutor**

<br/>
<div align="center">
  <p><i>Always happy to take on new challenges. Explore more on my <a href="https://ada.dev">portfolio</a>.</i></p>
</div>

${README_MARKER_END}
`,
    );
  });

  it('leads with a double degree only when the profile says so', () => {
    const degrees = [
      degree('m', 'Master of Engineering', 'Paris School', '2025-09', 'A *double degree* student.'),
      degree('b', 'Bachelor of Computing', 'London College', '2022-09'),
    ];
    const double = buildProfileReadme(withProfile({ education: degrees }), 'en', ALL);
    expect(double).toContain('<h3>Computing &amp; Master of Engineering Double Degree Student</h3>');
    expect(double).toContain(
      '- 🎓 Pursuing a **Double Degree** between **Paris School** (UK) and **London College** (UK).',
    );

    const separate = buildProfileReadme(
      withProfile({ education: [{ ...degrees[0], briefDescription: {}, country: {} }, degrees[1]] }),
      'en',
      ALL,
    );
    expect(separate).toContain('<h3>Bachelor of Computing &amp; Master of Engineering Student</h3>');
    expect(separate).toContain(
      '- 🎓 Currently studying: Bachelor of Computing, **London College** (UK); Master of Engineering, **Paris School**.',
    );

    const about = { tagline: {}, about: { en: '', fr: 'En double diplôme', 'pt-br': 'Duplo diploma' } };
    const both = withProfile({
      i18n_strings: about,
      education: degrees.map((item) => ({ ...item, briefDescription: {} })),
    });
    expect(buildProfileReadme(both, 'fr', ALL)).toContain(
      '<h3>Double diplôme : Bachelor of Computing &amp; Master of Engineering</h3>',
    );
    expect(buildProfileReadme(both, 'fr', ALL)).toContain('En **double diplôme** entre **Paris School**');
    expect(buildProfileReadme(both, 'pt-br', ALL)).toContain('<h3>Duplo diploma: ');
    expect(buildProfileReadme(both, 'pt-br', ALL)).toContain('Cursando um **duplo diploma** entre');

    const single = withProfile({ education: [degrees[1]] });
    expect(buildProfileReadme(single, 'fr', ALL)).toContain('<h3>Bachelor of Computing</h3>');
    expect(buildProfileReadme(single, 'pt-br', ALL)).toContain('<h3>Bachelor of Computing</h3>');
  });

  it('localizes headings and leaves out empty or unselected parts', () => {
    const french = buildProfileReadme(EXPORT_PROFILE, 'fr', new Set(README_STYLE.defaultSections));
    expect(french).toContain("<h1>Bonjour, je suis Ada Lovelace 👋</h1>");
    expect(french).toContain('## 🚀 Projets phares');
    expect(french).toContain('- 🌍 Londres, R.-U. Langues : ');
    expect(french).not.toContain('💼');
    const portuguese = buildProfileReadme(EXPORT_PROFILE, 'pt-br', ALL);
    expect(portuguese).toContain('Olá, eu sou Ada Lovelace 👋');
    expect(portuguese).toContain('## 💼 Experiência');
    expect(portuguese).toContain('Veja mais no meu <a href="https://ada.dev">portfólio</a>.');

    const empty = withProfile({
      name: '',
      contact: undefined,
      location: {},
      i18n_strings: undefined,
      focusAreas: undefined,
      skills: undefined,
      languages: undefined,
      experiences: undefined,
      education: undefined,
      projects: undefined,
      achievements: undefined,
    });
    expect(buildProfileReadme(empty, 'en', ALL)).toBe(
      `${README_MARKER_START}\n\n${README_MARKER_END}\n`,
    );
  });

  it('escapes HTML and table syntax from the profile', () => {
    const readme = buildProfileReadme(
      withProfile({
        name: '<b>"Ada"</b>',
        projects: [
          {
            ...EXPORT_PROFILE.projects[0],
            name: { en: 'A|B' },
            url: 'https://ada.dev/a(b)',
            briefDescription: { en: 'One | two\nthree' },
          },
        ],
      }),
      'en',
      ALL,
    );
    expect(readme).toContain('&lt;b&gt;&quot;Ada&quot;&lt;/b&gt;');
    expect(readme).toContain('| [**A\\|B**](https://ada.dev/a%28b%29) | One \\| two three |');
  });

  it('lists tools before competencies, without soft skills or private LinkedIn links', () => {
    const skill = (id: string, name: string, subCategory: string, category = 'hard_skill') => ({
      _id: id,
      category,
      subCategory,
      name: { en: name },
      metadata: {},
    });
    const readme = buildProfileReadme(
      withProfile({
        skills: [
          skill('1', 'System Design', 'Core Competencies'),
          skill('2', 'React & Next.js', 'Frameworks'),
          skill('3', 'Teamwork', 'Core Competencies', 'soft_skill'),
          skill('4', 'Gazebo', 'Tools'),
          { ...skill('5', '', 'Tools'), name: {} },
        ],
        projects: [
          {
            ...EXPORT_PROFILE.projects[0],
            url: 'https://www.linkedin.com/in/ada/overlay/1',
            techStackRefs: ['1', '2', '3', '4', '5'],
          },
        ],
      }),
      'en',
      ALL,
    );
    expect(readme).toContain('| **Engine** | Computes **Bernoulli** numbers. | `React & Next.js`, `Gazebo`, `System Design` |');
    expect(readme).toContain('![React](');
    expect(readme).toContain('![Next.js](');
    expect(readme).toContain('![Gazebo](');
    expect(readme).not.toContain('![System Design](');
    expect(readme).not.toContain('Teamwork');
  });

  it('features the highest priorities, or the projects the user picked', () => {
    const many = withProfile({
      projects: Array.from({ length: 10 }, (_, i) => ({
        ...EXPORT_PROFILE.projects[0],
        _id: `p${i}`,
        name: { en: `Project ${i}` },
        metadata: { showOnWebsite: false, priorityScore: i },
      })),
    });
    expect(defaultReadmeProjectIds(many)).toEqual(['p9', 'p8', 'p7', 'p6', 'p5', 'p4', 'p3', 'p2']);
    const picked = buildProfileReadme(many, 'en', ALL, new Set(['p0']));
    expect(picked).toContain('**Project 0**');
    expect(picked).not.toContain('**Project 9**');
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
