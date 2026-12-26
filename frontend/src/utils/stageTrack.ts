/** The row of stages of an application: what happened, and what is still expected, in order. */
import type { Stage, StatusStep } from '../api/applicationTypes';
import { STAGES } from './applicationStatus';

export type PresetKey =
  | 'usual'
  | 'checks'
  | 'interview_test'
  | 'test_first'
  | 'interview_first'
  | 'no_interview';

export interface StageOrder {
  label: string;
  /** Who works like this. */
  example: string;
  stages: readonly Stage[];
}

/** The orders that are common somewhere; any other one is arranged by hand. */
export const STAGE_ORDERS: Record<PresetKey, StageOrder> = {
  usual: {
    label: 'Usual order',
    example: 'Most companies',
    stages: ['preparation', 'documents', 'assessment', 'interview', 'offer'],
  },
  checks: {
    label: 'Checks before the final offer',
    example: 'Government, police or a job abroad',
    stages: ['preparation', 'documents', 'assessment', 'interview', 'checks', 'offer'],
  },
  interview_test: {
    label: 'Interview before the test',
    example: 'A first call, then a task or a trial day',
    stages: ['preparation', 'documents', 'interview', 'assessment', 'offer'],
  },
  test_first: {
    label: 'Test first, documents later',
    example: 'An exam, a work sample or an audition',
    stages: ['assessment', 'preparation', 'documents', 'interview', 'offer'],
  },
  interview_first: {
    label: 'Interview first, documents later',
    example: 'Somebody recommended or contacted you',
    stages: ['interview', 'preparation', 'documents', 'offer'],
  },
  no_interview: {
    label: 'No interview',
    example: 'App jobs, agencies and seasonal work',
    stages: ['preparation', 'documents', 'assessment', 'checks', 'offer'],
  },
};
export const PRESET_KEYS = Object.keys(STAGE_ORDERS) as PresetKey[];

export const isSameOrder = (one: readonly Stage[], other: readonly Stage[]): boolean =>
  one.join() === other.join();

/** Whether an application can have this order. The service checks the same. */
export const isPossibleOrder = (stages: readonly Stage[]): boolean =>
  new Set(stages).size === stages.length &&
  stages.every((stage) => STAGES.includes(stage)) &&
  stages.includes('preparation') &&
  stages.indexOf('preparation') < stages.indexOf('documents') &&
  stages.at(-1) === 'offer';

type Step = Pick<StatusStep, 'stage'>;

/**
 * The order that is expected of an application: the one somebody chose, or the one that its
 * first step shows. The preparation does not count as one, because it only says when the app
 * heard of the position, which can be before a test that comes first.
 */
export function expectedOrder(
  history: readonly Step[],
  chosen: readonly Stage[] = [],
): readonly Stage[] {
  if (isPossibleOrder(chosen)) {
    return chosen;
  }
  const first = history.find(({ stage }) => stage !== 'preparation')?.stage;
  return STAGE_ORDERS[
    first === 'assessment' ? 'test_first' : first === 'interview' ? 'interview_first' : 'usual'
  ].stages;
}

export interface TrackedStage {
  stage: Stage;
  /**
   * `received` is an offer that something still had to follow. A `skipped` stage was passed
   * over, a `coming` one is still ahead.
   */
  look: 'passed' | 'current' | 'received' | 'skipped' | 'coming';
}

/**
 * Every stage of an application once. Those it went through come in the order of their last
 * visit, with where it stands last, except for an offer, which always ends the row. The others
 * that are expected are where they were skipped, or after where it stands.
 */
export function stageTrack(
  history: readonly Step[],
  chosen: readonly Stage[] = [],
): TrackedStage[] {
  const expected = expectedOrder(history, chosen);
  const visited = [...new Set(history.map(({ stage }) => stage).reverse())].reverse();
  const current = visited.at(-1) ?? 'preparation';
  const place = (stage: Stage) => expected.indexOf(stage);
  // How far it got in that order.
  const [pointer = -1] = visited.map(place).filter((at) => at >= 0).slice(-1);

  const row: TrackedStage[] = visited
    .filter((stage) => stage !== 'offer' || current === 'offer')
    .map((stage) => ({ stage, look: stage === current ? 'current' : 'passed' }));
  const missing = expected.filter((stage) => !visited.includes(stage));
  for (const stage of missing.filter((other) => place(other) < pointer)) {
    // At the latest before where it stands: what follows that is still to come.
    const next = row.findIndex(
      (drawn) => place(drawn.stage) > place(stage) || drawn.look === 'current',
    );
    row.splice(next, 0, { stage, look: 'skipped' });
  }
  const coming = missing.filter((stage) => place(stage) > pointer);
  return [
    ...row,
    ...coming.map((stage) => ({ stage, look: 'coming' as const })),
    ...(visited.includes('offer') && current !== 'offer'
      ? [{ stage: 'offer' as const, look: 'received' as const }]
      : []),
  ];
}
