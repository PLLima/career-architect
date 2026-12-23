import type { IntakeDraft, IntakeTarget } from '../../api/profileTypes';
import { isRecord, loadStoredObject } from '../../utils/storedRecord';

/** Notes and drafts of an unfinished intake, kept on this computer until they are saved. */
export const UNSAVED_INTAKE_KEY = 'career-architect:unsaved-intake:v1';

/** The entries one draft request produced, each reviewed in its own card. */
export interface DraftRound {
  id: number;
  providerUsed: string;
  modelUsed: string;
  /** The notes it was written from: other ones by now hold something new. */
  notes: string;
  /** One of its drafts was saved already. */
  hasSaved: boolean;
  drafts: { key: number; draft: IntakeDraft }[];
}

/** The drafts as they read in their cards, with what was changed there by hand. */
export const withEdits = (
  round: DraftRound,
  edits: Readonly<Record<number, IntakeDraft['item']>>,
): DraftRound => ({
  ...round,
  drafts: round.drafts.map(({ key, draft }) => ({
    key,
    draft: key in edits ? ({ ...draft, item: edits[key] } as IntakeDraft) : draft,
  })),
});

interface UnsavedIntake {
  notes: string;
  targetSections: IntakeTarget[];
  draftRound: DraftRound | null;
}

/** The intake as it starts: empty, or as it was when the app ended. */
export function loadUnsavedIntake(sections: readonly IntakeTarget[]): UnsavedIntake {
  const isDraft = (value: unknown): value is IntakeDraft =>
    isRecord(value) &&
    sections.includes(value.section as IntakeTarget) &&
    isRecord(value.item) &&
    Array.isArray(value.matched_skill_ids) &&
    Array.isArray(value.suggested_new_skills) &&
    typeof value.rationale === 'string';

  const { notes: stored, targetSections, draftRound } = loadStoredObject(UNSAVED_INTAKE_KEY);
  const notes = typeof stored === 'string' ? stored : '';
  const round = isRecord(draftRound) ? draftRound : {};
  const drafts = (Array.isArray(round.drafts) ? round.drafts : [])
    .map((entry: unknown) => (isRecord(entry) ? entry.draft : null))
    .filter(isDraft)
    .map((draft, key) => ({ key, draft }));
  return {
    notes,
    targetSections: Array.isArray(targetSections)
      ? sections.filter((section) => targetSections.includes(section))
      : [],
    draftRound:
      drafts.length > 0
        ? {
            id: 0,
            providerUsed: String(round.providerUsed ?? ''),
            modelUsed: String(round.modelUsed ?? ''),
            notes: typeof round.notes === 'string' ? round.notes : notes,
            hasSaved: round.hasSaved === true,
            drafts,
          }
        : null,
  };
}
