import type {
  Application,
  Match,
  MatchLevel,
  MatchLine,
  MatchLineKind,
  MatchPartName,
  MatchProof,
  MatchVerdict,
} from '../../api/applicationTypes';
import { countOf } from '../../utils/countOf';
import { fitLabel } from '../../utils/fitLabels';
import { getSectionLabel } from '../database/sectionMeta';
import { BRIEF_LABELS, hasBrief } from './applicationMeta';

export const MATCH_LEVEL_LABELS: Record<MatchLevel, string> = {
  strong: 'Strong match',
  good: 'Good match',
  partial: 'Partial match',
  weak: 'Weak match',
};

/** The parts of the number, named like the parts of the posting they are made of. */
export const MATCH_PART_LABELS: Record<MatchPartName, string> = {
  asked: BRIEF_LABELS.requirements,
  work: BRIEF_LABELS.responsibilities,
};

/** What tells a line from the others of its part; empty for the usual ones. */
export const LINE_KIND_LABELS: Record<MatchLineKind, string> = {
  required: 'Required',
  preferred: BRIEF_LABELS.preferred,
  tool: BRIEF_LABELS.tools,
  duty: '',
  team: BRIEF_LABELS.team,
  condition: '',
};

const VERDICT_LABELS: Record<MatchVerdict, string> = {
  met: 'Met',
  partly: 'Partly met',
  missing: 'Missing',
  only_you: 'Only you can tell',
  not_about_the_work: 'Names no field of work',
  not_compared: 'Not compared',
};
const WORK_LABELS: Partial<Record<MatchVerdict, string>> = {
  met: 'In your focus areas',
  partly: 'Close to your focus areas',
  missing: 'Outside your focus areas',
};
const CONDITION_LABELS: Partial<Record<MatchVerdict, string>> = {
  met: 'Fits',
  missing: 'Does not fit',
};

/** How a line compares, in the words of its part. */
export function verdictLabel({ kind, verdict }: Pick<MatchLine, 'kind' | 'verdict'>): string {
  const own =
    kind === 'condition'
      ? CONDITION_LABELS
      : kind === 'duty' || kind === 'team'
        ? WORK_LABELS
        : VERDICT_LABELS;
  return own[verdict] ?? VERDICT_LABELS[verdict];
}

const PLACE_LABELS: Record<string, string> = {
  answers: 'your answer',
  location: 'where you live',
};

/** What proves a line and where it is written. */
export const proofLabel = ({ section, title }: MatchProof): string =>
  `${title} (${PLACE_LABELS[section] ?? getSectionLabel(section)})`;

export const NO_NUMBER_LABEL = 'Match without a number';

/**
 * A match in a few words, such as "Good match · 72%, but 1 condition does not fit". A condition
 * is never hidden in the number, because it can rule a position out.
 */
export function matchLabel({ score, level, conditions }: Match): string {
  const unfit = conditions.filter(({ verdict }) => verdict === 'missing').length;
  const problem = unfit
    ? `${countOf(unfit, 'condition')} ${unfit === 1 ? 'does' : 'do'} not fit`
    : '';
  return score !== null && level
    ? [`${MATCH_LEVEL_LABELS[level]} · ${score}%`, problem].filter(Boolean).join(', but ')
    : [NO_NUMBER_LABEL, problem].filter(Boolean).join(', and ');
}

type Matched = Pick<Application, 'match' | 'first_fit' | 'posting'>;

/** Why an application has no match to show. */
type NoMatchReason = 'no_posting' | 'no_text' | 'older_method' | 'unchecked';

export const NO_MATCH_LABELS: Record<NoMatchReason, string> = {
  no_posting: 'No match score: no job posting',
  no_text: 'No match score: no job description',
  older_method: 'Match needs a new check',
  unchecked: 'Match not checked',
};

/** Whether a posting says something that can be compared. */
export const canCompare = ({ status, brief, description }: Application['posting']): boolean =>
  status !== 'none' && (hasBrief(brief) || Boolean(description));

/** The match to show. What another method has worked out is not: the two would be compared. */
export const shownMatch = ({ match }: Pick<Application, 'match'>): Match | null =>
  match && match.outdated !== 'method' ? match : null;

export function whyNoMatch({ match, posting }: Matched): NoMatchReason {
  if (posting.status === 'none') {
    return 'no_posting';
  }
  if (!canCompare(posting)) {
    return 'no_text';
  }
  return match ? 'older_method' : 'unchecked';
}

/** How an application fits by the app's own count, or why there is no number at all. */
export const firstFitText = (application: Matched): string =>
  application.first_fit
    ? `${fitLabel(application.first_fit)} (without AI)`
    : NO_MATCH_LABELS[whyNoMatch(application)];

/** How an application matches, or why nobody knows: every application has such a text. */
export function matchText(application: Matched): string {
  const match = shownMatch(application);
  if (!match) {
    return firstFitText(application);
  }
  const isOutdated = match.outdated || application.posting.is_brief_outdated;
  return `${matchLabel(match)}${isOutdated ? ' (out of date)' : ''}`;
}

/** What somebody wants to know first: what is missing. */
const FIRST: readonly MatchVerdict[] = ['missing', 'partly', 'not_compared', 'only_you'];
/** With more lines than this, those that raise no question are folded. */
const LONG_LIST = 6;

/** The lines of a part in the order to read them, and those that can wait. */
export function sortedLines(lines: readonly MatchLine[]): {
  shown: MatchLine[];
  folded: MatchLine[];
} {
  const first = FIRST.flatMap((verdict) => lines.filter((line) => line.verdict === verdict));
  const rest = (['met', 'not_about_the_work'] as const).flatMap((verdict) =>
    lines.filter((line) => line.verdict === verdict),
  );
  return lines.length > LONG_LIST
    ? { shown: first, folded: rest }
    : { shown: [...first, ...rest], folded: [] };
}
