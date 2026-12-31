import { Briefcase, Check, Loader2, RefreshCcw, Square } from 'lucide-react';
import { useRef } from 'react';
import type { Posting } from '../../api/applicationTypes';
import type { EnglishRun } from '../../hooks/useEnglishTexts';
import { useFocusWhenGone } from '../../hooks/useFocusWhenGone';
import { secondaryButtonClass } from '../ui/dialogButtons';
import { hasBrief } from './applicationMeta';
import { DetailsPart } from './DetailsPart';
import { EnglishResult } from './EnglishResult';
import { OriginalText } from './OriginalText';
import { OutdatedNote } from './OutdatedNote';
import { PostingBriefView } from './PostingBriefView';
import { PostingFormView } from './PostingFormView';

interface PostingPartProps {
  posting: Posting;
  /** Its standard form being written again, or how that went. */
  run: EnglishRun | undefined;
  /** Why it cannot be written again now, such as a check of the match, or nothing. */
  blocked: string | undefined;
  onRenew: () => void;
  /** Says that the form still fits its text, after a typo was corrected for example. */
  onKeep: () => void;
  onStop: () => void;
}

/** What the job posting says, in its standard form, and its own text on request. */
export function PostingPart({ posting, run, blocked, onRenew, onKeep, onStop }: PostingPartProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const hasForm = hasBrief(posting.brief);
  const isOutdated = posting.is_brief_outdated;
  const isRunning = Boolean(run?.isRunning);
  // The button to stop it, and then the one that started it.
  useFocusWhenGone(isRunning, headingRef);
  useFocusWhenGone(isOutdated, headingRef);

  return (
    <DetailsPart title="Job posting" icon={Briefcase} headingRef={headingRef}>
      {isOutdated && (
        <OutdatedNote>
          This standard form is out of date, because the text of the job posting was changed after
          it was written. Have it written again, correct it with Edit Job Posting, or say that it
          still fits.
        </OutdatedNote>
      )}
      {run && <EnglishResult run={run} />}
      {isOutdated && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            // Not `disabled`, which would take the focus away from whoever just pressed it.
            aria-disabled={isRunning || Boolean(blocked)}
            title={blocked}
            onClick={() => {
              if (!isRunning && !blocked) {
                onRenew();
              }
            }}
            className={`${secondaryButtonClass} aria-disabled:cursor-not-allowed aria-disabled:opacity-45`}
          >
            <RefreshCcw aria-hidden="true" className="h-3.5 w-3.5" />
            Write It Again with AI
          </button>
          {!isRunning && (
            <button type="button" onClick={onKeep} className={secondaryButtonClass}>
              <Check aria-hidden="true" className="h-3.5 w-3.5" />
              It Still Fits
            </button>
          )}
          <span role="status" className="text-xs text-text-muted">
            {isRunning && (
              <span className="inline-flex items-center gap-2">
                <Loader2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 animate-spin" />
                Writing the standard form again...
              </span>
            )}
          </span>
          {isRunning && (
            <button type="button" onClick={onStop} className={secondaryButtonClass}>
              <Square aria-hidden="true" className="h-3 w-3" />
              Stop
            </button>
          )}
        </div>
      )}
      {hasForm ? (
        <PostingBriefView brief={posting.brief} />
      ) : (
        posting.form.length > 0 && (
          <>
            <p className="cursor-text select-text text-xs text-text-muted">
              Sorted without AI, in the words of the job posting.
            </p>
            <PostingFormView parts={posting.form} />
          </>
        )
      )}
      <OriginalText text={posting.description} subject="Job posting" />
      {!hasForm && !posting.description && (
        <p className="cursor-text select-text text-xs text-text-muted">
          Its text was not kept. You can add it by editing the job posting.
        </p>
      )}
    </DetailsPart>
  );
}
