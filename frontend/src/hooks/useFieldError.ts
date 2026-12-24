import { type FormEvent, useId, useLayoutEffect, useRef, useState } from 'react';

const CHECKED = 'data-checked';

/**
 * An error of one input, shown under it once somebody leaves the field or tries to save.
 * The browser knows about it too, so a form with an error is not sent, and the first wrong
 * field gets the focus. Its own bubble, which not every system shows, stays away.
 */
export function useFieldError<T extends HTMLInputElement | HTMLTextAreaElement = HTMLInputElement>(
  error: string | undefined,
) {
  const errorId = useId();
  const inputRef = useRef<T | null>(null);
  const [isShown, setShown] = useState(false);
  const shownError = isShown ? error : undefined;

  // Each time, because the field may be a new one with the same error.
  useLayoutEffect(() => {
    inputRef.current?.setCustomValidity(error ?? '');
  });

  const onInvalid = (event: FormEvent<T>) => {
    event.preventDefault();
    setShown(true);
    const input: HTMLInputElement | HTMLTextAreaElement = event.currentTarget;
    const fields = [...(input.form?.elements ?? [])] as HTMLInputElement[];
    if (fields.find((field) => field.validity && !field.validity.valid) === input) {
      input.focus();
    }
  };

  return {
    shownError,
    errorId,
    showError: () => setShown(true),
    inputProps: {
      ref: inputRef,
      onInvalid,
      [CHECKED]: true,
      'aria-invalid': shownError ? true : undefined,
      'aria-describedby': shownError ? errorId : undefined,
    },
  };
}

/** For fields outside a form: shows their errors, goes to the first one, and tells if any. */
export function revealFieldErrors(container: HTMLElement | null, { focus = true } = {}): boolean {
  const inputs = container?.querySelectorAll<HTMLInputElement>(`[${CHECKED}]`) ?? [];
  const wrong = [...inputs].filter((input) => !input.checkValidity());
  if (focus) {
    wrong[0]?.focus();
  }
  return wrong.length > 0;
}
