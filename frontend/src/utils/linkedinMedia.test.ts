import { describe, expect, it } from 'vitest';
import type { ProfessionalProfile } from '../api/profileTypes';
import { EXPORT_PROFILE } from '../test/exportProfile';
import {
  achievementMedia,
  educationMedia,
  experienceMedia,
  postMedia,
  projectMedia,
  volunteeringMedia,
} from './linkedinMedia';

const [project] = EXPORT_PROFILE.projects;
const [award] = EXPORT_PROFILE.achievements;
const links = (ideas: { text: string; url?: string }[]) =>
  ideas.filter((idea) => idea.url).map((idea) => `${idea.text}: ${idea.url}`);

describe('media ideas', () => {
  it('names the kind of link a project has and skips LinkedIn links', () => {
    const media = (url: string) =>
      links(projectMedia({ ...EXPORT_PROFILE, achievements: [] }, { ...project, url }, 'en'));
    expect(media('https://github.com/ada/engine')).toEqual([
      'Link the source code: https://github.com/ada/engine',
    ]);
    expect(media('https://youtu.be/x')).toEqual(['Link the demo video: https://youtu.be/x']);
    expect(media('ada.dev')).toEqual(['Link the live project: https://ada.dev']);
    expect(media('https://www.linkedin.com/in/ada/overlay/1')).toEqual([]);
    expect(media('')).toEqual([]);
  });

  it('suggests the awards a project mentions or shares a link with', () => {
    const mentioned = {
      ...project,
      briefDescription: { en: 'Won the *Paris Hackathon* with it.' },
    };
    expect(projectMedia(EXPORT_PROFILE, mentioned, 'en')).toEqual(
      expect.arrayContaining([
        { text: 'Link the award: Paris Hackathon', url: 'https://prize.example' },
        { text: 'The certificate or a team photo from “Paris Hackathon”' },
      ]),
    );
    const shared = {
      ...EXPORT_PROFILE,
      achievements: [{ ...award, link: 'https://github.com/ada/engine/' }],
    } as ProfessionalProfile;
    expect(links(projectMedia(shared, project, 'en'))).toEqual([
      'Link the source code: https://github.com/ada/engine',
    ]);
    expect(projectMedia({ ...EXPORT_PROFILE, achievements: undefined } as never, project, 'en')).toHaveLength(2);
  });

  it('links organizations, schools and results pages when they are known', () => {
    expect(links(experienceMedia(EXPORT_PROFILE.experiences[0]))).toHaveLength(1);
    expect(links(educationMedia(EXPORT_PROFILE.education[0]))).toHaveLength(1);
    expect(links(volunteeringMedia(EXPORT_PROFILE.volunteering[0]))).toHaveLength(0);
    expect(links(achievementMedia(award))[0]).toMatch(/^Link the event or results page/);
    expect(links(achievementMedia({ ...award, link: 'https://github.com/a/b' }))[0]).toMatch(
      /^Link the project’s source code/,
    );
  });

  it('suggests what to attach to a post', () => {
    expect(
      links(postMedia(['https://github.com/a/b', 'https://youtu.be/x', 'https://a.dev'])),
    ).toHaveLength(2);
    expect(links(postMedia([]))).toHaveLength(0);
  });
});
