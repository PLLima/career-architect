import { useId } from 'react';
import { useFieldError } from '../../hooks/useFieldError';
import { useFocusAfterRemoval } from '../../hooks/useFocusAfterRemoval';
import { type OppositeWords, addWords } from '../../utils/wantedWords';
import { FIELD_LABEL_CLASS, FieldError } from '../ui/CheckedField';
import { ChosenPill } from './ChosenPill';
import type { WordList } from './wantedDraft';

interface WordsFieldProps {
  label: string;
  value: WordList;
  /** Words that say the opposite. */
  opposite?: OppositeWords;
  placeholder?: string;
  hint?: string;
  onChange: (change: (now: WordList) => WordList) => void;
}

/**
 * Words or names, each of them entered on its own: Enter, a comma or leaving the field turns it
 * into a pill. What cannot be used stays as it was typed, with a sentence that says why.
 */
export function WordsField({
  label,
  value: { words, typed },
  opposite,
  placeholder,
  hint,
  onChange,
}: WordsFieldProps) {
  const id = useId();
  const hintId = useId();
  const { boxRef, noteRemoval } = useFocusAfterRemoval(words, 'pill');
  const { shownError, errorId, showError, inputProps } = useFieldError(
    addWords(typed, words, opposite).error,
  );

  /** Turns the first `end` characters of a text into pills, and leaves the others typed. */
  const add = (text: string, end = text.length) => {
    showError();
    if (text) {
      onChange((now) => {
        const { words: next, rest } = addWords(text.slice(0, end), now.words, opposite);
        const after = text.slice(end);
        return {
          words: next,
          typed: rest ? [rest, after.trim()].filter(Boolean).join(', ') : after,
        };
      });
    }
  };

  return (
    <div className="space-y-1">
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        {label}
      </label>
      <div
        ref={boxRef}
        // Pressing anywhere in the box is meant for the field in it.
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            inputProps.ref.current?.focus();
          }
        }}
        className={`flex min-h-8 cursor-text flex-wrap items-center gap-1.5 rounded-lg border bg-surface-base px-1.5 py-1 has-[input:focus]:border-accent ${
          shownError ? 'border-red-500' : 'border-border-subtle'
        }`}
      >
        {words.length > 0 && (
          <ul aria-label={`Entered: ${label}`} className="contents">
            {words.map((word, index) => (
              <li key={word} className="max-w-full min-w-0">
                <ChosenPill
                  name={word}
                  onRemove={() => {
                    noteRemoval(index);
                    onChange((now) => ({
                      ...now,
                      words: now.words.filter((other) => other !== word),
                    }));
                  }}
                />
              </li>
            ))}
          </ul>
        )}
        <input
          id={id}
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={typed}
          placeholder={words.length === 0 ? placeholder : undefined}
          onChange={({ target: { value: text } }) => {
            const lastEnd = text.search(/[,;][^,;]*$/);
            if (lastEnd >= 0) {
              add(text, lastEnd + 1);
            } else {
              onChange((now) => ({ ...now, typed: text }));
            }
          }}
          // A field of one line would paste a list as one long word.
          onPaste={(event) => {
            const pasted = event.clipboardData.getData('text').trim();
            if (/[\r\n]/.test(pasted)) {
              event.preventDefault();
              const { selectionStart, selectionEnd } = event.currentTarget;
              add(
                typed.slice(0, selectionStart ?? typed.length) +
                  pasted +
                  typed.slice(selectionEnd ?? typed.length),
              );
            }
          }}
          onKeyDown={(event) => {
            // Enter also ends a word that is composed, such as a Japanese one.
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              add(typed);
            }
          }}
          onBlur={() => add(typed)}
          className="h-5.5 min-w-28 flex-1 bg-transparent px-1 text-xs text-text-primary outline-none"
          {...inputProps}
          aria-describedby={shownError ? errorId : hint && hintId}
        />
      </div>
      {/* One in the place of the other, so that nothing below moves away from the mouse. */}
      <FieldError id={errorId} error={shownError} />
      {hint && !shownError && (
        <p
          id={hintId}
          className="cursor-text select-text text-[11px] leading-relaxed text-text-muted"
        >
          {hint}
        </p>
      )}
    </div>
  );
}
