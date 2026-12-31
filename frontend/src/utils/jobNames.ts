/**
 * The names of a job as the app shows them. A list writes its employer and its title in many
 * ways; the service works out a tidy form of both, and which company a branch belongs to.
 */
import type { FoundJob } from '../api/digestTypes';

export const titleOf = ({ shown_title: shown, title }: FoundJob): string => shown || title;

/** Nothing for a list that has something else in the place of the name, such as "121 jobs". */
export const companyOf = ({ shown_company: shown, company }: FoundJob): string => shown ?? company;

/** The company that branches, regions and other spellings of the name belong to. */
export const groupOf = (job: FoundJob): string => job.company_group ?? companyOf(job);

/** Every name that somebody may know the employer by. */
export const employerNames = (job: FoundJob): string[] => [
  ...new Set([groupOf(job), companyOf(job), job.company].filter(Boolean)),
];

/** What the list itself says, and the group, where the card says it in other words. */
export function namesBehind(job: FoundJob): { label: string; text: string }[] {
  const company = companyOf(job);
  return [
    { label: 'As published', text: job.title === titleOf(job) ? '' : job.title },
    { label: 'Company as published', text: job.company === company ? '' : job.company },
    { label: 'Group', text: groupOf(job) === company ? '' : groupOf(job) },
  ];
}
