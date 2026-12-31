import { Save } from 'lucide-react';
import type { RefObject } from 'react';
import { primaryButtonClass, secondaryButtonClass } from '../ui/dialogButtons';

interface SaveBarProps {
  /** The form, which these buttons stand outside of. */
  formId: string;
  saveRef: RefObject<HTMLButtonElement | null>;
  isChanged: boolean;
  isSaving: boolean;
  error: string;
  onDiscard: () => void;
}

/** Whether a long form is saved, with its buttons, always in sight below it. */
export function SaveBar({ formId, saveRef, isChanged, isSaving, error, onDiscard }: SaveBarProps) {
  return (
    <div className="border-t border-border-subtle bg-surface-panel px-4 py-2.5 sm:px-6">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-end gap-2">
        {error ? (
          <p
            role="alert"
            className="mr-auto min-w-0 cursor-text select-text text-xs wrap-anywhere text-danger"
          >
            {error}
          </p>
        ) : (
          <p className="mr-auto cursor-text select-text text-xs text-text-muted">
            {isChanged ? 'Your changes are not saved yet.' : 'Everything is saved.'}
          </p>
        )}
        {isChanged && (
          <button
            type="button"
            disabled={isSaving}
            onClick={onDiscard}
            className={secondaryButtonClass}
          >
            Discard Changes
          </button>
        )}
        <button
          ref={saveRef}
          type="submit"
          form={formId}
          aria-disabled={isSaving}
          className={`${primaryButtonClass} aria-disabled:opacity-45`}
        >
          <Save aria-hidden="true" className="h-3.5 w-3.5" />
          {isSaving ? 'Saving...' : 'Save Choices'}
        </button>
      </div>
    </div>
  );
}
