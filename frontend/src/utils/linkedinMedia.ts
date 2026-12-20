import type {
  AchievementItem,
  EducationItem,
  ExperienceItem,
  ProfessionalProfile,
  ProfileLocale,
  ProjectItem,
  VolunteeringItem,
} from '../api/profileTypes';
import { normalizeDisplayHref } from './displayLinks';
import { localized } from './profileExport';

/** Something worth adding to a LinkedIn entry: a link the profile already has, or an idea. */
export interface MediaIdea {
  text: string;
  url?: string;
}

export const isRepository = (url: string) => /^(?:https?:\/\/)?(?:www\.)?(?:github|gitlab)\.com\//i.test(url);
export const isVideo = (url: string) => /(?:youtube\.com|youtu\.be|vimeo\.com|loom\.com)\//i.test(url);
export const isLinkedIn = (url: string) => /(?:^|\.|\/)linkedin\.com\//i.test(url);

/** "Link" ideas for `url`, or none when it is empty or already on LinkedIn. */
function link(text: string, url: string | undefined): MediaIdea[] {
  const href = normalizeDisplayHref(url ?? '');
  return href && !isLinkedIn(href) ? [{ text, url: href }] : [];
}

function projectLink(url: string | undefined): MediaIdea[] {
  const label = isRepository(url ?? '')
    ? 'Link the source code'
    : isVideo(url ?? '')
      ? 'Link the demo video'
      : 'Link the live project';
  return link(label, url);
}

const sameLink = (a: string | undefined, b: string | undefined) =>
  Boolean(a && b) &&
  normalizeDisplayHref(a ?? '').replace(/\/+$/, '') ===
    normalizeDisplayHref(b ?? '').replace(/\/+$/, '');

/** Awards that name the project's link or whose event its text mentions. */
function relatedAwards(
  profile: ProfessionalProfile,
  project: ProjectItem,
  locale: ProfileLocale,
): AchievementItem[] {
  const text = [
    localized(project.briefDescription, locale),
    ...Object.values(project.detailedDescription ?? {}).flat(),
  ]
    .join(' ')
    .replace(/\*/g, '');
  return (profile.achievements ?? []).filter((award) => {
    const event = localized(award.event, locale);
    return sameLink(award.link, project.url) || (event.length > 5 && text.includes(event));
  });
}

export function experienceMedia(job: ExperienceItem): MediaIdea[] {
  return [
    ...link('Link the organization’s website', job.companyUrl),
    { text: 'A screenshot or short video of a result you are allowed to share' },
    { text: 'A slide or document that shows your part, without confidential data' },
  ];
}

export function educationMedia(school: EducationItem): MediaIdea[] {
  return [
    ...link('Link the program or school page', school.institutionUrl),
    { text: 'Your scholarship, ranking or diploma certificate, with ID numbers hidden' },
    { text: 'The report, poster or slides of a course project' },
  ];
}

export function projectMedia(
  profile: ProfessionalProfile,
  project: ProjectItem,
  locale: ProfileLocale,
): MediaIdea[] {
  const awards = relatedAwards(profile, project, locale).flatMap((award) => {
    const title = localized(award.metadata?.displayTitle, locale) || localized(award.event, locale);
    const ownLink = sameLink(award.link, project.url) ? [] : link(`Link the award: ${title}`, award.link);
    return title ? [...ownLink, { text: `The certificate or a team photo from “${title}”` }] : [];
  });
  return [
    ...projectLink(project.url),
    ...(isVideo(project.url ?? '')
      ? []
      : [{ text: 'A demo video of 30 to 60 seconds, or 2 to 3 screenshots of it in use' }]),
    ...awards,
  ];
}

export function volunteeringMedia(entry: VolunteeringItem): MediaIdea[] {
  return [
    ...link('Link the organization’s website', entry.organizationUrl),
    { text: 'A photo of the activity, with the agreement of the people in it' },
    { text: 'Material you prepared, or a certificate of participation' },
  ];
}

export function achievementMedia(award: AchievementItem): MediaIdea[] {
  return [
    ...link(
      isRepository(award.link ?? '') ? 'Link the project’s source code' : 'Link the event or results page',
      award.link,
    ),
    { text: 'The certificate, or a screenshot of the official results' },
    { text: 'A photo of the team or the ceremony' },
  ];
}

/** What to attach to an announcement post that ends with `links`. */
export function postMedia(links: readonly string[]): MediaIdea[] {
  const demo = links.find(isVideo);
  const code = links.find(isRepository);
  return [
    demo
      ? { text: 'Upload the demo video itself and keep the link at the end: it plays in the feed', url: demo }
      : { text: 'A demo video of 30 to 60 seconds, uploaded directly so that it plays in the feed' },
    { text: 'A team photo from the event, with every collaborator tagged' },
    { text: 'A PDF carousel of 3 to 6 slides: the problem, the product, the result' },
    ...(code ? [{ text: 'A screenshot of the project in use, with the code linked at the end', url: code }] : []),
  ];
}
