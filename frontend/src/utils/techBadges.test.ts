import { describe, expect, it } from 'vitest';
import { contactBadgeUrl, techBadges } from './techBadges';

describe('techBadges', () => {
  it('uses brand colors and logos, whatever suffix or language the name has', () => {
    expect(techBadges('Google Cloud Platform (GCP)', null)).toEqual([
      {
        label: 'Google Cloud',
        group: 'systems',
        url: 'https://img.shields.io/badge/Google_Cloud-4285F4?style=flat-square&logo=googlecloud&logoColor=white',
      },
    ]);
    expect(techBadges('C#', null)[0].url).toContain('/badge/C%23-239120?');
    expect(techBadges('Scikit-Learn', null)[0].url).toContain('/badge/Scikit--Learn-F7931E?');
    expect(techBadges('Apprentissage automatique', null, 'Machine Learning')[0].label).toBe(
      'Machine Learning',
    );
  });

  it('splits combined names only when every part is known', () => {
    expect(techBadges('JavaScript/TypeScript', null).map(({ label }) => label)).toEqual([
      'JavaScript',
      'TypeScript',
    ]);
    expect(techBadges('React (v19) & Next.js', null).map(({ label }) => label)).toEqual([
      'React',
      'Next.js',
    ]);
    expect(techBadges('React & Friends', 'systems').map(({ label }) => label)).toEqual([
      'React & Friends',
    ]);
  });

  it('badges the tools named in parentheses, and never drops the skill itself', () => {
    const labels = (name: string, group: 'systems' | null) =>
      techBadges(name, group).map(({ label }) => label);
    expect(labels('Google Cloud (Vertex AI)', 'systems')).toEqual(['Google Cloud', 'Vertex AI']);
    expect(labels('Métodos Ágeis (Jira)', null)).toEqual(['Jira']);
    expect(labels('Build Tooling (Docker)', 'systems')).toEqual(['Build Tooling (Docker)']);
  });

  it('gives each tool of a merged skill its own badge', () => {
    const labels = ['XGBoost/LightGBM', 'CatBoost/AutoGluon', 'ROS/Gazebo/PX4'].flatMap((name) =>
      techBadges(name, 'systems').map(({ label }) => label),
    );
    expect(labels).toEqual([
      'XGBoost',
      'LightGBM',
      'CatBoost',
      'AutoGluon',
      'ROS',
      'Gazebo',
      'PX4',
    ]);
  });

  it('gives unknown skills a neutral badge, or none without a group', () => {
    expect(techBadges('My_Tool', 'systems')[0].url).toBe(
      'https://img.shields.io/badge/My__Tool-475569?style=flat-square',
    );
    expect(techBadges('Public Speaking', null)).toEqual([]);
  });
});

describe('contactBadgeUrl', () => {
  it('builds a large badge with an optional logo', () => {
    expect(contactBadgeUrl('Email', 'Contact Me', 'ea4335', 'gmail')).toBe(
      'https://img.shields.io/badge/Email-Contact_Me-ea4335?style=for-the-badge&logo=gmail&logoColor=white',
    );
    expect(contactBadgeUrl('Portfolio', 'Website', '2563eb')).not.toContain('logo');
  });
});
