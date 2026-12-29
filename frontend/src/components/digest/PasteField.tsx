import { type ClipboardEvent, useId, useState } from 'react';
import { useFieldError } from '../../hooks/useFieldError';
import { type PageText, pageIn } from '../../utils/copiedPage';
import { FIELD_INPUT_CLASS, FIELD_LABEL_CLASS, FieldError } from '../ui/CheckedField';

/** Why there is nothing to read. */
function whatIsWrong(pasted: PageText | null, typed: string): string | undefined {
  if (typed.trim()) {
    return 'Paste a page that you copied in your browser, instead of typing.';
  }
  if (!pasted) {
    return 'Paste a page that you copied in your browser.';
  }
  return pasted.html.trim() || pasted.text.trim()
    ? undefined
    : 'There is no text in what you pasted. Copy the page again, and then paste it here.';
}

interface PasteFieldProps {
  pasted: PageText | null;
  onPaste: (page: PageText) => void;
}

/**
 * Takes a copied page and says how long it is. The page is not shown, neither as a page, which
 * would load pictures and scripts, nor as text, which nobody could check.
 */
export function PasteField({ pasted, onPaste }: PasteFieldProps) {
  const id = useId();
  const [typed, setTyped] = useState('');
  const { shownError, errorId, showError, inputProps } = useFieldError<HTMLTextAreaElement>(
    whatIsWrong(pasted, typed),
  );
  const paste = (event: ClipboardEvent) => {
    event.preventDefault();
    setTyped('');
    onPaste(pageIn(event.clipboardData));
    showError();
  };
  const length = (pasted?.text || pasted?.html || '').length;
  return (
    <div className="space-y-1">
      <label htmlFor={id} className={FIELD_LABEL_CLASS}>
        Copied page
      </label>
      <textarea
        id={id}
        rows={3}
        value={typed}
        placeholder={pasted ? 'Paste another page to use that one instead' : 'Paste the page here'}
        onPaste={paste}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={() => typed.trim() && showError()}
        className={`${FIELD_INPUT_CLASS.replace('h-8 ', '')} resize-none py-1.5 leading-relaxed`}
        {...inputProps}
      />
      <FieldError id={errorId} error={shownError} />
      <p role="status" className="cursor-text select-text text-[11px] text-text-muted">
        {length > 0 &&
          `Pasted: ${length.toLocaleString('en-US')} ${length === 1 ? 'character' : 'characters'}.`}
      </p>
    </div>
  );
}
