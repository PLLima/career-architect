import { useEffect, useRef, useState } from 'react';
import type { StudioApiClient } from '../../api/client';
import type { Digest } from '../../api/digestTypes';
import { useKeptDraft } from '../../hooks/useKeptDraft';
import { type Check, checkLink, checkOptional } from '../../utils/contactChecks';
import { errorMessage } from '../../utils/errorMessage';
import { DIGEST_DRAFT_KEY } from '../../utils/unsavedForms';
import { CheckedField } from '../ui/CheckedField';
import { FormDialog } from '../ui/FormDialog';
import { RestoredDraftNote } from '../ui/RestoredDraftNote';

const MAX_NAME_CHARS = 100;
const checkListName = checkOptional(MAX_NAME_CHARS);

/** A complete web address that no list has yet. */
const checkAddress =
  (sources: Digest['sources']): Check =>
  (raw) => {
    const checked = checkLink(raw);
    const twin = sources.find(({ url }) => url === checked.value);
    return checked.value === ''
      ? { error: 'Enter the web address of the list.' }
      : twin
        ? { error: `This list is there already: “${twin.name}”.` }
        : checked;
  };

interface AddSourceDialogProps {
  api: StudioApiClient;
  sources: Digest['sources'];
  onAdded: (digest: Digest) => void;
  onClose: () => void;
}

/** Adds a list of jobs by its address. The service reads it first, to see that it is one. */
export function AddSourceDialog({ api, sources, onAdded, onClose }: AddSourceDialogProps) {
  const { draft, edit, isChanged, isRestored, forget } = useKeptDraft({
    key: DIGEST_DRAFT_KEY,
    kind: 'source',
    id: '',
    usual: { url: '', name: '' },
  });
  const [isReading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reading = useRef<AbortController | null>(null);
  useEffect(() => () => reading.current?.abort(), []);

  const add = async () => {
    const controller = new AbortController();
    reading.current = controller;
    setReading(true);
    setError(null);
    try {
      const url = checkLink(draft.url).value ?? draft.url;
      const digest = await api.addDigestSource(
        { url, name: draft.name.trim() },
        controller.signal,
      );
      forget();
      onAdded(digest);
    } catch (err) {
      if (!controller.signal.aborted) {
        setReading(false);
        setError(errorMessage(err, 'This list could not be read.'));
      }
    }
  };

  return (
    <FormDialog
      title="Add a List"
      description="Paste the address of a page that lists open jobs, such as the career page of an employer or a search on a job site with your filters."
      widthClass="max-w-xl"
      saveLabel="Add List"
      isSaving={false}
      // Closing ends the reading.
      waitsFor={isReading ? 'Reading the list. This can take a minute…' : undefined}
      error={error}
      isChanged={isChanged}
      onSave={() => void add()}
      onClose={() => {
        forget();
        onClose();
      }}
    >
      {isRestored && <RestoredDraftNote />}
      <CheckedField
        label="Web address"
        value={draft.url}
        check={checkAddress(sources)}
        inputMode="url"
        placeholder="https://example.com/careers"
        required
        onChange={(url) => edit({ url })}
      />
      <CheckedField
        label="Name (optional)"
        value={draft.name}
        check={checkListName}
        placeholder="Example Company"
        onChange={(name) => edit({ name })}
      />
      <p className="cursor-text select-text text-[11px] leading-relaxed text-text-muted">
        The app opens this page now, to see whether it can read the list, and then with every look.
      </p>
    </FormDialog>
  );
}
