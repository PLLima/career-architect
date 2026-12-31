import { CheckCircle2, Loader2, Trash2 } from 'lucide-react';
import { type Ref, useImperativeHandle, useRef, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type {
  IntakeCoreDraft,
  ProfessionalProfile,
  ProfessionalProfileResponse,
  ProfileLocale,
} from '../../api/profileTypes';
import { revealFieldErrors } from '../../hooks/useFieldError';
import { buildCoreDraft } from '../../utils/profileCore';
import {
  type BaselineRebuildRecommendation,
  evaluateCoreBaselineImpact,
} from '../database/baselineImpact';
import { LocaleToggleGroup, LocalizedStringInput } from '../database/LocalizedFields';
import { primaryButtonClass, secondaryButtonClass } from '../ui/dialogButtons';
import { TONES } from '../ui/tones';
import { StarGapsPanel } from './StarGapsPanel';
import { DraftBadges } from './DraftBadges';
import type { IntakeCardHandle } from './useCommitAll';
import { errorMessage } from '../../utils/errorMessage';

interface IntakeCoreCardProps {
  ref?: Ref<IntakeCardHandle>;
  api: StudioApiClient;
  /** The stored profile; the rest of Profile Core is saved unchanged. */
  profile: ProfessionalProfile | null;
  draft: IntakeCoreDraft;
  providerUsed: string;
  modelUsed: string;
  /** e.g. "1 of 2" when one request drafted several entries. */
  positionLabel?: string;
  /** The texts as they read after a change, to keep them until they are saved. */
  onEdit?: (item: IntakeCoreDraft['item']) => void;
  onSaved: (
    result: ProfessionalProfileResponse,
    rebuild: BaselineRebuildRecommendation | null,
  ) => void;
  onDiscard: () => void;
  onAnswerStarGaps: (questions: readonly string[]) => void;
}

/**
 * Review the tagline and about/summary seed the Career Intake rewrote, then
 * save them over the profile's current ones (Profile Core).
 */
export function IntakeCoreCard({
  ref,
  api,
  profile,
  draft,
  providerUsed,
  modelUsed,
  positionLabel,
  onEdit,
  onSaved,
  onDiscard,
  onAnswerStarGaps,
}: IntakeCoreCardProps) {
  const cardRef = useRef<HTMLElement | null>(null);
  const [texts, setTexts] = useState(draft.item);
  const { tagline, about } = texts;
  const [activeLocale, setActiveLocale] = useState<ProfileLocale>('en');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changeText = (change: Partial<IntakeCoreDraft['item']>) => {
    const next = { ...texts, ...change };
    setTexts(next);
    onEdit?.(next);
  };

  const handleSave = async (): Promise<boolean> => {
    if (!profile || revealFieldErrors(cardRef.current)) {
      return false;
    }
    const payload = { ...buildCoreDraft(profile), i18n_strings: { tagline, about } };
    setSaving(true);
    setError(null);
    try {
      const res = await api.updateProfileCore(payload);
      onSaved(res, evaluateCoreBaselineImpact(profile, payload));
      return true;
    } catch (err) {
      setError(errorMessage(err, 'Failed to save the tagline and about.'));
      setSaving(false);
      return false;
    }
  };
  useImperativeHandle(ref, () => ({ save: handleSave }));

  return (
    <section
      ref={cardRef}
      data-testid="intake-core-review"
      className={`space-y-4 rounded-xl border border-l-4 border-border-subtle bg-surface-panel p-4 shadow-sm sm:p-5 ${TONES.yours.edge}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-3">
        <div className="space-y-1">
          <DraftBadges
            section="core"
            action="update"
            isSuggested={draft.implied}
            positionLabel={positionLabel}
            writtenBy={{ provider: providerUsed, model: modelUsed }}
          />
          <p className="cursor-text select-text text-xs text-text-secondary">{draft.rationale}</p>
        </div>
        <LocaleToggleGroup
          value={activeLocale}
          onChange={setActiveLocale}
          ariaLabel="Language of the tagline and about"
        />
      </div>

      <StarGapsPanel questions={draft.star_gaps ?? []} onAnswer={onAnswerStarGaps} />

      <LocalizedStringInput
        label="Tagline"
        value={tagline}
        activeLocale={activeLocale}
        onChange={(next) => changeText({ tagline: next })}
      />
      <LocalizedStringInput
        label="About / Summary Seed"
        value={about}
        activeLocale={activeLocale}
        multiline
        richText
        onChange={(next) => changeText({ about: next })}
      />

      {error && (
        <p
          role="alert"
          className="cursor-text select-text rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-danger"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle pt-3">
        <button
          type="button"
          disabled={saving}
          onClick={onDiscard}
          className={secondaryButtonClass}
        >
          <Trash2 className="h-3.5 w-3.5" />
          Discard Draft
        </button>
        <button
          type="button"
          disabled={saving || !profile}
          title={profile ? undefined : 'Load your Career Database profile first'}
          onClick={() => void handleSave()}
          className={primaryButtonClass}
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" />
          )}
          {saving ? 'Saving...' : 'Update Tagline & About'}
        </button>
      </div>
    </section>
  );
}
