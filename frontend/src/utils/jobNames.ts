/**
 * The names of a job as the app shows them. A list writes its employer and its title in many
 * ways; the service works out a tidy form of both, and which company a branch belongs to.
 */
import type { FoundJob } from '../api/digestTypes';

/** Every name that somebody may know the employer by. */
export const employerNames = ({ company_group, shown_company, company }: FoundJob): string[] => [
  ...new Set([company_group, shown_company, company].filter(Boolean)),
];

/** What the list itself says, and the group, where the card says it in other words. */
export function namesBehind({
  title,
  shown_title,
  company,
  shown_company,
  company_group,
}: FoundJob): { label: string; text: string }[] {
  return [
    { label: 'As published', text: title === shown_title ? '' : title },
    { label: 'Company as published', text: company === shown_company ? '' : company },
    { label: 'Group', text: company_group === shown_company ? '' : company_group },
  ];
}
