import type { Fit, FitPart, MatchLevel } from '../api/applicationTypes';

/** "Fit" is what the app works out without AI, and "match" what a model has compared. */
export const FIT_LABELS: Record<MatchLevel, string> = {
  strong: 'Strong fit',
  good: 'Good fit',
  partial: 'Partial fit',
  weak: 'Weak fit',
};

/** How well a job fits in a few words, such as "Good fit · 72%". */
export const fitLabel = ({ score, level }: Fit): string => `${FIT_LABELS[level]} · ${score}%`;

export const FIT_PART_LABELS: Record<FitPart['name'], string> = {
  field: 'Field of work',
  skills: 'Tools and skills',
};
