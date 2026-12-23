import type { ProfileLocale } from './profileTypes';

/** What a LinkedIn text is written for; `profileCore` is the headline and about. */
export type LinkedInTextSection = 'profileCore' | 'projects' | 'achievements';

/** Sections an announcement post can be about. */
export type PostSection = 'projects' | 'experiences' | 'education' | 'achievements' | 'volunteering';

/** The parts written in one language; those that do not belong to the section are empty. */
export interface LinkedInText {
  headline: string;
  intro: string;
  projects: { title: string; text: string }[];
  experience: { title: string; text: string }[];
  tech_stack: string[];
  availability: string;
  context: string;
  actions: string;
  results: string;
  description: string;
}

/** One text in every language, each version a translation of the others. */
export interface LinkedInTextDraft {
  languages: Record<ProfileLocale, LinkedInText>;
  warnings: string[];
  model_used: string;
}

/** A post in one language; bold is marked `*like this*`. */
export interface PostText {
  hook: string;
  story: string;
  highlights: { emoji: string; text: string }[];
  thanks: string;
}

export interface LinkedInPostDraft {
  languages: Partial<Record<ProfileLocale, PostText>>;
  hashtags: string[];
  warnings: string[];
  model_used: string;
}
